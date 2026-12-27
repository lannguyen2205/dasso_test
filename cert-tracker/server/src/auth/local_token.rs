//! This app's own access tokens (HS256), for accounts that log in with email + password.

use chrono::Utc;
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};

use crate::api::{ApiError, ApiResult};
use crate::config::JwtConfig;
use crate::users::User;

#[derive(Debug, Serialize, Deserialize)]
pub struct LocalClaims {
    pub iss: String,
    /// Account id
    pub sub: String,
    pub iat: i64,
    pub exp: i64,
    pub email: String,
    pub roles: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub access_token: String,
    pub token_type: &'static str,
    pub expires_in: u64,
}

pub fn issue(config: &JwtConfig, user: &User) -> ApiResult<Tokens> {
    let now = Utc::now().timestamp();
    let claims = LocalClaims {
        iss: config.issuer.clone(),
        sub: user.id.clone(),
        iat: now,
        exp: now + config.ttl.as_secs() as i64,
        email: user.email.clone(),
        roles: user.roles(),
    };
    let token = encode(&Header::new(Algorithm::HS256), &claims, &EncodingKey::from_secret(config.secret.as_bytes()))
        .map_err(ApiError::internal)?;
    Ok(Tokens { access_token: token, token_type: "Bearer", expires_in: config.ttl.as_secs() })
}

/// Checks signature (HS256 only), expiry and issuer.
pub fn verify(config: &JwtConfig, token: &str) -> ApiResult<LocalClaims> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_issuer(&[&config.issuer]);
    validation.set_required_spec_claims(&["exp", "iss", "sub"]);
    decode::<LocalClaims>(token, &DecodingKey::from_secret(config.secret.as_bytes()), &validation)
        .map(|data| data.claims)
        .map_err(|e| ApiError::invalid_token(format!("Invalid token: {e}")))
}
