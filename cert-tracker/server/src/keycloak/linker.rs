//! Maps a Keycloak user to an account of this app, creating or linking the account on the first
//! SSO login ("just-in-time provisioning"). Port of risk-tracker's KeycloakUserLinker.

use sqlx::SqlitePool;

use super::claims::KeycloakClaims;
use crate::api::{ApiError, ApiResult};
use crate::users::{self, normalize_email, User};

/// `claims` must come from a token that passed [`super::verifier::KeycloakVerifier::verify`].
pub async fn resolve(db: &SqlitePool, claims: &KeycloakClaims) -> ApiResult<User> {
    let email = claims.email.as_deref().filter(|e| !e.trim().is_empty()).ok_or_else(|| {
        ApiError::invalid_token("The Keycloak token has no \"email\" claim (check the client's default scopes)")
    })?;
    // Accounts are matched by email below, so an email the user merely typed into Keycloak must
    // never be trusted: it would let them into somebody else's account here.
    if claims.email_verified != Some(true) {
        return Err(ApiError::invalid_token("The email of this Keycloak account has not been verified"));
    }

    let mut tx = db.begin().await?;

    if let Some(mut user) = users::find_by_keycloak_user_id(&mut tx, &claims.sub).await? {
        // Linked earlier through the Admin API; this login proves the link works
        if !user.linked_sso {
            user.linked_sso = true;
            users::update(&mut tx, &mut user).await?;
            tx.commit().await?;
        }
        return Ok(user);
    }

    let email = normalize_email(email);
    let user = match users::find_by_email(&mut tx, &email).await? {
        Some(mut user) => {
            if !user.email_verified {
                // Someone registered this email here but never proved they own it. The Keycloak
                // user did, so the account becomes theirs and the unproven password is dropped.
                user.password_hash = None;
            }
            user.email_verified = true;
            user.keycloak_user_id = Some(claims.sub.clone());
            user.linked_sso = true;
            users::update(&mut tx, &mut user).await?;
            tracing::info!("Linked existing account {email} to Keycloak user {}", claims.sub);
            user
        }
        None => {
            let mut user = User::new(&email, claims.display_name());
            user.email_verified = true;
            user.keycloak_user_id = Some(claims.sub.clone());
            user.linked_sso = true;
            users::insert(&mut tx, &user).await?;
            tracing::info!("Created account for Keycloak user {} ({email})", claims.sub);
            user
        }
    };
    tx.commit().await?;
    Ok(user)
}
