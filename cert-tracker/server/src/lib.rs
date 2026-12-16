//! Cert Tracker backend: local accounts (email + OTP + password) and Keycloak SSO (DaSSO) on one
//! API. Rust port of risk-tracker/server.

pub mod api;
pub mod auth;
pub mod config;
pub mod db;
pub mod keycloak;
pub mod passwords;
pub mod routes;
pub mod users;

use std::sync::Arc;
use std::time::Duration;

use sqlx::SqlitePool;

use crate::config::Config;
use crate::keycloak::admin::KeycloakAdmin;
use crate::keycloak::verifier::KeycloakVerifier;

/// Shared by every request.
#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub config: Arc<Config>,
    pub keycloak_verifier: Arc<KeycloakVerifier>,
    pub keycloak_admin: Arc<KeycloakAdmin>,
}

impl AppState {
    /// Opens the database (applying migrations) and seeds the test user when enabled.
    /// Keycloak is not contacted here: its keys load on the first SSO token, so the server
    /// starts without Keycloak.
    pub async fn new(config: Config) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let db = db::connect(&config.database_url).await?;
        let http = reqwest::Client::builder().timeout(Duration::from_secs(10)).build()?;
        let keycloak = &config.keycloak;
        let state = Self {
            keycloak_verifier: Arc::new(KeycloakVerifier::new(
                &keycloak.issuer_uri,
                &keycloak.jwk_set_uri,
                &keycloak.client_id,
                http.clone(),
            )),
            keycloak_admin: Arc::new(KeycloakAdmin::new(keycloak.admin.clone(), http)),
            config: Arc::new(config),
            db,
        };
        if state.config.auth.seed_test_user {
            auth::service::seed_test_user(&state).await.map_err(|e| e.message)?;
        }
        Ok(state)
    }
}

pub fn app(state: AppState) -> axum::Router {
    routes::router(state)
}
