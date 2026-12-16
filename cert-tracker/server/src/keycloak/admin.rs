//! Keycloak Admin REST API, called with a service-account token (client_credentials grant of a
//! confidential client holding the realm-management roles `manage-users` and `view-users`).
//! These credentials stay on the server and must never reach the browser.

use std::time::{Duration, Instant};

use axum::http::StatusCode;
use reqwest::{RequestBuilder, Response};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::Mutex;

use crate::api::{codes, ApiError, ApiResult};
use crate::config::KeycloakAdminConfig;

pub struct KeycloakAdmin {
    config: KeycloakAdminConfig,
    http: reqwest::Client,
    /// Reused until shortly before it expires
    token: Mutex<Option<(String, Instant)>>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
struct IdOnly {
    id: String,
}

#[derive(Deserialize)]
struct Credential {
    #[serde(rename = "type")]
    kind: String,
}

impl KeycloakAdmin {
    pub fn new(config: KeycloakAdminConfig, http: reqwest::Client) -> Self {
        Self { config, http, token: Mutex::new(None) }
    }

    /// False when no service-account secret is set: every other method would fail.
    pub fn is_configured(&self) -> bool {
        !self.config.client_secret.is_empty()
    }

    /// Creates an enabled user without a password, with the email as username, marked verified.
    /// Returns the new user's id, or `None` when a user with this email or username exists.
    pub async fn create_user(&self, email: &str, first_name: Option<&str>) -> ApiResult<Option<String>> {
        let mut user = json!({ "username": email, "email": email, "emailVerified": true, "enabled": true });
        if let Some(name) = first_name.filter(|n| !n.trim().is_empty()) {
            user["firstName"] = json!(name);
        }
        let res = self.send("user creation", self.http.post(self.users_url()).json(&user)).await?;
        match res.status() {
            reqwest::StatusCode::CONFLICT => Ok(None),
            // Keycloak answers 201 with the new user's URL in the Location header: .../users/{id}
            reqwest::StatusCode::CREATED => {
                let location = res.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok());
                match location.and_then(|l| l.rsplit('/').next()) {
                    Some(id) if !id.is_empty() => Ok(Some(id.to_owned())),
                    _ => Err(self.failed("user creation", res.status())),
                }
            }
            status => Err(self.failed("user creation", status)),
        }
    }

    pub async fn find_user_id_by_email(&self, email: &str) -> ApiResult<Option<String>> {
        let request = self.http.get(self.users_url()).query(&[("email", email), ("exact", "true")]);
        let users: Vec<IdOnly> = self.json("user lookup", request).await?;
        Ok(users.into_iter().next().map(|u| u.id))
    }

    /// True once the user has a password credential, i.e. finished the set-password link.
    pub async fn has_password(&self, user_id: &str) -> ApiResult<bool> {
        let request = self.http.get(format!("{}/{user_id}/credentials", self.users_url()));
        let credentials: Vec<Credential> = self.json("credentials lookup", request).await?;
        Ok(credentials.iter().any(|c| c.kind == "password"))
    }

    /// Asks Keycloak to email the user a link for setting a password. Needs SMTP configured on
    /// the realm. After finishing, the user is sent to `redirect_uri` of client `client_id`.
    pub async fn send_set_password_email(
        &self,
        user_id: &str,
        client_id: &str,
        redirect_uri: &str,
        lifespan: Duration,
    ) -> ApiResult<()> {
        let lifespan = lifespan.as_secs().to_string();
        let request = self
            .http
            .put(format!("{}/{user_id}/execute-actions-email", self.users_url()))
            .query(&[("client_id", client_id), ("redirect_uri", redirect_uri), ("lifespan", &lifespan)])
            .json(&["UPDATE_PASSWORD"]);
        let res = self.send("execute-actions-email", request).await?;
        if res.status().is_success() {
            return Ok(());
        }
        let status = res.status();
        tracing::error!("Keycloak execute-actions-email failed: {status} {}", res.text().await.unwrap_or_default());
        let message = if status.is_server_error() {
            "Keycloak could not send the email (is SMTP configured on the realm?)".to_owned()
        } else {
            format!("Keycloak rejected the email request (HTTP {})", status.as_u16())
        };
        Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, codes::KEYCLOAK_EMAIL_FAILED, message))
    }

    fn users_url(&self) -> String {
        format!("{}/admin/realms/{}/users", self.config.url, self.config.realm)
    }

    async fn json<T: for<'de> Deserialize<'de>>(&self, what: &str, request: RequestBuilder) -> ApiResult<T> {
        let res = self.send(what, request).await?;
        if !res.status().is_success() {
            return Err(self.failed(what, res.status()));
        }
        res.json()
            .await
            .map_err(|e| ApiError::keycloak_unavailable(format!("Keycloak {what}: unexpected answer ({e})")))
    }

    /// Sends with the admin token; transport errors become 503.
    async fn send(&self, what: &str, request: RequestBuilder) -> ApiResult<Response> {
        let token = self.admin_token().await?;
        request.bearer_auth(token).send().await.map_err(|e| self.unreachable(what, e))
    }

    async fn admin_token(&self) -> ApiResult<String> {
        if !self.is_configured() {
            return Err(ApiError::keycloak_unavailable("KEYCLOAK_ADMIN_CLIENT_SECRET is not configured on the server"));
        }
        let mut cached = self.token.lock().await;
        if let Some((token, expires)) = cached.as_ref() {
            if Instant::now() < *expires {
                return Ok(token.clone());
            }
        }

        let what = "admin token request (check client id/secret)";
        let res = self
            .http
            .post(format!("{}/realms/{}/protocol/openid-connect/token", self.config.url, self.config.realm))
            .form(&[
                ("grant_type", "client_credentials"),
                ("client_id", &self.config.client_id),
                ("client_secret", &self.config.client_secret),
            ])
            .send()
            .await
            .map_err(|e| self.unreachable(what, e))?;
        if !res.status().is_success() {
            return Err(self.failed(what, res.status()));
        }
        let body: TokenResponse =
            res.json().await.map_err(|_| ApiError::keycloak_unavailable("Keycloak returned no admin access token"))?;
        // Renew 30 s early so a token never expires between this check and Keycloak's
        let lifetime = Duration::from_secs(body.expires_in.saturating_sub(30));
        *cached = Some((body.access_token.clone(), Instant::now() + lifetime));
        Ok(body.access_token)
    }

    fn failed(&self, what: &str, status: reqwest::StatusCode) -> ApiError {
        tracing::error!("Keycloak {what} failed: HTTP {status}");
        let mut message = format!("Keycloak {what} failed (HTTP {})", status.as_u16());
        if status == reqwest::StatusCode::FORBIDDEN {
            message.push_str(&format!(
                ": service account \"{}\" needs the realm-management roles manage-users and view-users",
                self.config.client_id
            ));
        }
        ApiError::keycloak_unavailable(message)
    }

    fn unreachable(&self, what: &str, err: reqwest::Error) -> ApiError {
        tracing::error!("Keycloak {what} to {} failed: {err}", self.config.url);
        ApiError::keycloak_unavailable("Keycloak server is unreachable")
    }
}
