//! Response envelope shared with the other mock backends (server-a, risk-tracker, ...):
//!
//! ```text
//! success: { "success": true,  "code": "<code>", "data": ... }
//! error:   { "success": false, "error": { "code": "<code>", "message": "...", "details": ... } }
//! ```

use axum::extract::{FromRequest, Request};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Value};

/// Same code values as server-a / risk-tracker, so the web apps handle every backend alike.
pub mod codes {
    pub const SUCCESS: &str = "success";
    pub const SERVER_ERROR: &str = "server_error";
    pub const VALIDATION_ERROR: &str = "validation_error";
    pub const NOT_FOUND: &str = "not_found";
    pub const CONFLICT: &str = "conflict";
    pub const UNAUTHORIZED: &str = "unauthorized";
    pub const FORBIDDEN: &str = "forbidden";

    pub const REGISTER_SUCCESSFUL: &str = "register_successful";
    pub const LOGIN_SUCCESSFUL: &str = "login_successful";
    pub const INVALID_CREDENTIALS: &str = "invalid_credentials";
    pub const EMAIL_ALREADY_EXISTS: &str = "email_already_exists";
    pub const USER_NOT_FOUND: &str = "user_not_found";
    pub const INVALID_TOKEN: &str = "invalid_token";

    pub const VERIFICATION_EMAIL_SENT: &str = "verification_email_sent";
    pub const EMAIL_VERIFIED_SUCCESSFUL: &str = "email_verified_successful";
    pub const EMAIL_ALREADY_VERIFIED: &str = "email_already_verified";
    pub const EMAIL_NOT_VERIFIED: &str = "email_not_verified";
    pub const INVALID_OTP: &str = "invalid_otp";

    pub const PROFILE_FETCHED: &str = "profile_fetched";

    pub const KEYCLOAK_USER_CREATED: &str = "keycloak_user_created";
    pub const KEYCLOAK_UNAVAILABLE: &str = "keycloak_unavailable";
    pub const KEYCLOAK_PASSWORD_EMAIL_SENT: &str = "keycloak_password_email_sent";
    pub const KEYCLOAK_ALREADY_LINKED: &str = "keycloak_already_linked";
    pub const KEYCLOAK_EMAIL_FAILED: &str = "keycloak_email_failed";
}

pub type ApiResult<T> = Result<T, ApiError>;

/// Any failure of a request; rendered as the error envelope.
#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub details: Option<Value>,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self { status, code, message: message.into(), details: None }
    }

    /// 400 with one "field: problem" line per invalid field.
    pub fn validation(mut problems: Vec<String>) -> Self {
        problems.sort();
        Self {
            details: Some(json!(problems)),
            ..Self::new(StatusCode::BAD_REQUEST, codes::VALIDATION_ERROR, "Request validation failed")
        }
    }

    pub fn invalid_token(message: impl Into<String>) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, codes::INVALID_TOKEN, message)
    }

    pub fn keycloak_unavailable(message: impl Into<String>) -> Self {
        Self::new(StatusCode::SERVICE_UNAVAILABLE, codes::KEYCLOAK_UNAVAILABLE, message)
    }

    /// Logs the real cause and hides it from the client.
    pub fn internal(cause: impl std::fmt::Display) -> Self {
        tracing::error!("Unhandled error: {cause}");
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            codes::SERVER_ERROR,
            "An unexpected internal server error occurred",
        )
    }

    pub fn is_conflict(&self) -> bool {
        self.code == codes::CONFLICT
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = json!({
            "success": false,
            "error": { "code": self.code, "message": self.message, "details": self.details },
        });
        (self.status, Json(body)).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        match &err {
            // Two requests created the same unique row at once (e.g. registering one email twice)
            sqlx::Error::Database(db) if db.is_unique_violation() => {
                Self::new(StatusCode::CONFLICT, codes::CONFLICT, "The request conflicts with existing data")
            }
            _ => Self::internal(err),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Success<T> {
    success: bool,
    code: &'static str,
    data: T,
}

pub fn ok<T: Serialize>(code: &'static str, data: T) -> Json<Success<T>> {
    Json(Success { success: true, code, data })
}

/// `Json<T>` whose rejection (malformed JSON, missing field, wrong type) uses the error envelope.
pub struct ApiJson<T>(pub T);

impl<S, T> FromRequest<S> for ApiJson<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        match Json::<T>::from_request(req, state).await {
            Ok(Json(value)) => Ok(Self(value)),
            Err(rejection) => Err(ApiError::new(rejection.status(), codes::VALIDATION_ERROR, rejection.body_text())),
        }
    }
}
