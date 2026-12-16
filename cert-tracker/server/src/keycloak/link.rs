//! Gives an existing local account a Keycloak user, so its owner can also log in through SSO.
//! Port of risk-tracker's KeycloakLinkService.

use axum::http::StatusCode;
use serde::Serialize;

use crate::api::{codes, ApiError, ApiResult};
use crate::users::{self, User};
use crate::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkResult {
    pub keycloak_user_id: String,
    pub email: String,
    pub created: bool,
    pub linked_sso: bool,
    pub password_email_sent: bool,
    pub password_email_error: Option<String>,
}

/// Creates a Keycloak user from the account's email (or reuses the one that already has this
/// email) and emails a set-password link. The email always comes from the database, never from
/// the client.
pub async fn create_keycloak_account(state: &AppState, user_id: &str) -> ApiResult<LinkResult> {
    let mut conn = state.db.acquire().await?;
    let mut user = users::find_by_id(&mut conn, user_id)
        .await?
        .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, codes::USER_NOT_FOUND, "User not found"))?;
    // The Keycloak user is created with emailVerified=true, so the email must be proven here first.
    if !user.email_verified {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            codes::EMAIL_NOT_VERIFIED,
            "Email must be verified before creating a Keycloak account",
        ));
    }

    let admin = &state.keycloak_admin;
    let created_id = admin.create_user(&user.email, user.display_name.as_deref()).await?;
    let created = created_id.is_some();
    let keycloak_user_id = match created_id {
        Some(id) => {
            tracing::info!("Keycloak user created for {} (id: {id})", user.email);
            id
        }
        None => admin.find_user_id_by_email(&user.email).await?.ok_or_else(|| {
            ApiError::new(StatusCode::NOT_FOUND, codes::USER_NOT_FOUND, "Keycloak user could not be resolved")
        })?,
    };

    if user.keycloak_user_id.as_deref() != Some(keycloak_user_id.as_str()) {
        user.keycloak_user_id = Some(keycloak_user_id.clone());
        users::update(&mut conn, &mut user).await?;
    }
    drop(conn);

    let email = user.email.clone();
    let result = |linked_sso, password_email_sent, password_email_error| LinkResult {
        keycloak_user_id: keycloak_user_id.clone(),
        email: email.clone(),
        created,
        linked_sso,
        password_email_sent,
        password_email_error,
    };

    // Password already set on Keycloak (e.g. link finished in another tab): nothing to email.
    if refresh_link(state, &mut user).await {
        return Ok(result(true, false, None));
    }

    // A failed email must not hide the fact that the Keycloak user now exists.
    let redirect_uri = format!("{}/", state.config.client_origin);
    let lifespan = state.config.keycloak.admin.set_password_link_lifespan;
    match admin
        .send_set_password_email(&keycloak_user_id, &state.config.keycloak.client_id, &redirect_uri, lifespan)
        .await
    {
        Ok(()) => {
            tracing::info!("Keycloak set-password email sent to {email}");
            Ok(result(false, true, None))
        }
        Err(err) => Ok(result(false, false, Some(err.message))),
    }
}

/// Marks the account as linked once its Keycloak user has a password. Keycloak does not tell us
/// when the set-password link is completed, so this is checked lazily (login, /me, link
/// button). Never fails: a Keycloak outage must not break local login. Returns the flag.
pub async fn refresh_link(state: &AppState, user: &mut User) -> bool {
    let Some(keycloak_user_id) = user.keycloak_user_id.clone() else { return user.linked_sso };
    if user.linked_sso || !state.keycloak_admin.is_configured() {
        return user.linked_sso;
    }
    match state.keycloak_admin.has_password(&keycloak_user_id).await {
        Ok(true) => {
            user.linked_sso = true;
            let saved = match state.db.acquire().await {
                Ok(mut conn) => users::update(&mut conn, user).await,
                Err(e) => Err(e),
            };
            match saved {
                Ok(()) => tracing::info!("{} is now linked to Keycloak SSO", user.email),
                Err(e) => tracing::warn!("Could not save the Keycloak link of {}: {e}", user.email),
            }
        }
        Ok(false) => {}
        Err(e) => tracing::warn!("Could not check the Keycloak link of {}: {}", user.email, e.message),
    }
    user.linked_sso
}
