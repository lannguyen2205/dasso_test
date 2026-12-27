//! Request authentication: the `CurrentUser` extractor.
//!
//! The API accepts bearer tokens from two issuers and picks the check by the token's `iss`:
//! - this server (local email + password login): HS256 signed with `JWT_SECRET`;
//! - Keycloak (SSO login in the web app): verified with the realm's public keys.
//!
//! A token from any other issuer is rejected.

use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum::http::StatusCode;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Utc};
use serde::Serialize;

use super::local_token;
use crate::api::{codes, ApiError, ApiResult};
use crate::keycloak::linker;
use crate::users::{self, User};
use crate::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Local,
    Keycloak,
}

/// The account behind the current request, whichever way it logged in.
#[derive(Debug)]
pub struct CurrentUser {
    pub user: User,
    /// Roles of this session: the account's own roles for a local login, the roles in the
    /// Keycloak token for an SSO login.
    pub roles: Vec<String>,
    pub source: Source,
    pub token: TokenInfo,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenInfo {
    pub issuer: String,
    pub subject: String,
    pub session_id: Option<String>,
    pub expires_at: Option<DateTime<Utc>>,
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer ").or_else(|| v.strip_prefix("bearer ")))
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or_else(|| {
                ApiError::new(
                    StatusCode::UNAUTHORIZED,
                    codes::UNAUTHORIZED,
                    "Authentication is required: send an Authorization: Bearer <token> header",
                )
            })?;
        authenticate(state, token).await
    }
}

pub async fn authenticate(state: &AppState, token: &str) -> ApiResult<CurrentUser> {
    let issuer = peek_issuer(token).ok_or_else(|| ApiError::invalid_token("Malformed bearer token"))?;

    if issuer == state.config.jwt.issuer {
        let claims = local_token::verify(&state.config.jwt, token)?;
        let mut conn = state.db.acquire().await?;
        let user = users::find_by_id(&mut conn, &claims.sub)
            .await?
            .ok_or_else(|| ApiError::invalid_token("The account of this token no longer exists"))?;
        return Ok(CurrentUser {
            roles: user.roles(),
            user,
            source: Source::Local,
            token: TokenInfo {
                issuer: claims.iss,
                subject: claims.sub,
                session_id: None,
                expires_at: DateTime::from_timestamp(claims.exp, 0),
            },
        });
    }

    if issuer == state.keycloak_verifier.issuer() {
        let claims = state.keycloak_verifier.verify(token).await?;
        let user = match linker::resolve(&state.db, &claims).await {
            // Right after the first SSO login the web app may send several requests at once and
            // each tries to create the account. The loser of that race finds it on a second look.
            Err(e) if e.is_conflict() => linker::resolve(&state.db, &claims).await?,
            other => other?,
        };
        return Ok(CurrentUser {
            roles: claims.roles(&state.config.keycloak.client_id),
            user,
            source: Source::Keycloak,
            token: TokenInfo {
                issuer: claims.iss,
                subject: claims.sub,
                session_id: claims.sid,
                expires_at: DateTime::from_timestamp(claims.exp, 0),
            },
        });
    }

    Err(ApiError::invalid_token(format!("Tokens issued by \"{issuer}\" are not accepted")))
}

/// The `iss` claim, read without verifying anything: it only picks which verification runs.
fn peek_issuer(token: &str) -> Option<String> {
    let payload = token.split('.').nth(1)?;
    let bytes = URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    let claims: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    claims.get("iss")?.as_str().map(str::to_owned)
}
