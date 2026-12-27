//! HTTP routes: same paths and bodies as risk-tracker's API.

use axum::extract::State;
use axum::http::header::{AUTHORIZATION, CONTENT_TYPE};
use axum::http::{HeaderValue, Method, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use serde_json::{json, Value};
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

use crate::api::{codes, ok, ApiError, ApiJson, ApiResult, Success};
use crate::auth::current_user::{CurrentUser, Source};
use crate::auth::service::{
    self, AuthResult, LoginRequest, OtpIssued, Profile, RegisterRequest, ResendVerificationRequest, VerifyEmailRequest,
};
use crate::keycloak::link::{self, LinkResult};
use crate::AppState;

type Reply<T> = ApiResult<Json<Success<T>>>;

pub fn router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(HeaderValue::from_str(&state.config.client_origin).expect("CLIENT_ORIGIN is not a valid header"))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE]);

    Router::new()
        .route("/health", get(health))
        .route("/api/v1/auth/register", post(register))
        .route("/api/v1/auth/verify-email", post(verify_email))
        .route("/api/v1/auth/resend-verification", post(resend_verification))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/me", get(me))
        .route("/api/v1/auth/keycloak-account", post(create_keycloak_account))
        .fallback(not_found)
        .method_not_allowed_fallback(method_not_allowed)
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn health() -> Json<Success<Value>> {
    ok(codes::SUCCESS, json!({ "status": "ok", "service": "cert-tracker-server", "timestamp": Utc::now() }))
}

async fn register(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<RegisterRequest>,
) -> ApiResult<(StatusCode, Json<Success<OtpIssued>>)> {
    Ok((StatusCode::CREATED, ok(codes::REGISTER_SUCCESSFUL, service::register(&state, req).await?)))
}

async fn verify_email(State(state): State<AppState>, ApiJson(req): ApiJson<VerifyEmailRequest>) -> Reply<AuthResult> {
    Ok(ok(codes::EMAIL_VERIFIED_SUCCESSFUL, service::verify_email(&state, req).await?))
}

async fn resend_verification(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<ResendVerificationRequest>,
) -> Reply<OtpIssued> {
    Ok(ok(codes::VERIFICATION_EMAIL_SENT, service::resend_verification(&state, req).await?))
}

async fn login(State(state): State<AppState>, ApiJson(req): ApiJson<LoginRequest>) -> Reply<AuthResult> {
    Ok(ok(codes::LOGIN_SUCCESSFUL, service::login(&state, req).await?))
}

/// Works with either kind of bearer token: this server's own, or a Keycloak access token.
async fn me(State(state): State<AppState>, current: CurrentUser) -> Reply<Profile> {
    Ok(ok(codes::PROFILE_FETCHED, service::profile(&state, current).await))
}

/// Creates a Keycloak user for the logged-in local account and emails a set-password link.
async fn create_keycloak_account(State(state): State<AppState>, current: CurrentUser) -> Reply<LinkResult> {
    if current.source != Source::Local {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            codes::FORBIDDEN,
            "Only a session of a local account can create its Keycloak user",
        ));
    }
    let result = link::create_keycloak_account(&state, &current.user.id).await?;
    let code = if result.linked_sso {
        codes::KEYCLOAK_ALREADY_LINKED
    } else if result.created {
        codes::KEYCLOAK_USER_CREATED
    } else {
        codes::KEYCLOAK_PASSWORD_EMAIL_SENT
    };
    Ok(ok(code, result))
}

async fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, codes::NOT_FOUND, "No route for this path")
}

async fn method_not_allowed() -> ApiError {
    ApiError::new(StatusCode::METHOD_NOT_ALLOWED, codes::VALIDATION_ERROR, "Method not allowed for this path")
}
