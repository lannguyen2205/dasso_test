//! Local accounts: registration with email OTP verification, and email + password login.
//! Port of risk-tracker's AuthService.

use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;

use super::current_user::{CurrentUser, Source, TokenInfo};
use super::local_token::{self, Tokens};
use crate::api::{codes, ApiError, ApiResult};
use crate::keycloak::link;
use crate::passwords;
use crate::users::{self, normalize_email, User, UserView};
use crate::AppState;

const TEST_USER_EMAIL: &str = "testuser@example.com";
const TEST_USER_PASSWORD: &str = "Test@123";

// ---------- Request / response bodies ----------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterRequest {
    pub email: String,
    pub password: String,
    pub display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct VerifyEmailRequest {
    pub email: String,
    pub otp: String,
}

#[derive(Debug, Deserialize)]
pub struct ResendVerificationRequest {
    pub email: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

/// `otp_code` is only filled in when `MOCK_OTP_IN_RESPONSE` is on.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtpIssued {
    pub message: &'static str,
    pub email: String,
    pub expires_in_minutes: u64,
    pub otp_code: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AuthResult {
    pub message: &'static str,
    pub user: UserView,
    pub tokens: Tokens,
}

/// How the backend sees the caller: its account here, and the token it presented.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub user: UserView,
    pub auth_source: Source,
    pub session_roles: Vec<String>,
    pub token: TokenInfo,
}

// ---------- Validation ----------

fn is_email(value: &str) -> bool {
    let value = value.trim();
    let Some((local, domain)) = value.split_once('@') else { return false };
    value.len() <= 320
        && !local.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !value.chars().any(char::is_whitespace)
}

fn check_email(problems: &mut Vec<String>, email: &str) {
    if !is_email(email) {
        problems.push("email: must be a well-formed email address".to_owned());
    }
}

fn validated(problems: Vec<String>) -> ApiResult<()> {
    if problems.is_empty() {
        Ok(())
    } else {
        Err(ApiError::validation(problems))
    }
}

// ---------- Operations ----------

pub async fn register(state: &AppState, req: RegisterRequest) -> ApiResult<OtpIssued> {
    let mut problems = Vec::new();
    check_email(&mut problems, &req.email);
    if !(6..=64).contains(&req.password.chars().count()) {
        problems.push("password: size must be between 6 and 64".to_owned());
    }
    if req.display_name.as_ref().is_some_and(|n| n.chars().count() > 100) {
        problems.push("displayName: size must be at most 100".to_owned());
    }
    validated(problems)?;

    let email = normalize_email(&req.email);
    let mut conn = state.db.acquire().await?;
    let existing = users::find_by_email(&mut conn, &email).await?;
    if existing.as_ref().is_some_and(|u| u.email_verified) {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            codes::EMAIL_ALREADY_EXISTS,
            "An account with this email address already exists",
        ));
    }

    let display_name = req
        .display_name
        .map(|n| n.trim().to_owned())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| email.split('@').next().unwrap_or_default().to_owned());
    let password_hash = passwords::hash(req.password, state.config.auth.bcrypt_cost).await?;

    // Registering again before verifying simply restarts the registration.
    let user = match existing {
        Some(mut user) => {
            user.display_name = Some(display_name);
            user.password_hash = Some(password_hash);
            users::update(&mut conn, &mut user).await?;
            user
        }
        None => {
            let mut user = User::new(&email, Some(display_name));
            user.password_hash = Some(password_hash);
            users::insert(&mut conn, &user).await?;
            user
        }
    };
    issue_otp(
        state,
        &mut conn,
        &user,
        "Verification OTP code sent to your email. Please verify to activate your account.",
    )
    .await
}

pub async fn verify_email(state: &AppState, req: VerifyEmailRequest) -> ApiResult<AuthResult> {
    let mut problems = Vec::new();
    check_email(&mut problems, &req.email);
    if req.otp.len() != 6 || !req.otp.chars().all(|c| c.is_ascii_digit()) {
        problems.push("otp: must be 6 digits".to_owned());
    }
    validated(problems)?;

    let invalid_otp =
        || ApiError::new(StatusCode::BAD_REQUEST, codes::INVALID_OTP, "Invalid or expired verification OTP code");

    let mut conn = state.db.acquire().await?;
    let Some(mut user) = users::find_by_email(&mut conn, &req.email).await? else { return Err(invalid_otp()) };
    if user.email_verified {
        return Err(already_verified());
    }
    let otp: Option<(String, DateTime<Utc>, i64)> =
        sqlx::query_as("SELECT code_hash, expires_at, attempts FROM email_otps WHERE user_id = ?")
            .bind(&user.id)
            .fetch_optional(&mut *conn)
            .await?;
    let Some((code_hash, expires_at, attempts)) = otp else { return Err(invalid_otp()) };
    if expires_at < Utc::now() || attempts >= state.config.auth.max_otp_attempts {
        return Err(invalid_otp());
    }
    if !passwords::verify(req.otp, code_hash).await {
        sqlx::query("UPDATE email_otps SET attempts = attempts + 1 WHERE user_id = ?")
            .bind(&user.id)
            .execute(&mut *conn)
            .await?;
        return Err(invalid_otp());
    }

    sqlx::query("DELETE FROM email_otps WHERE user_id = ?").bind(&user.id).execute(&mut *conn).await?;
    user.email_verified = true;
    users::update(&mut conn, &mut user).await?;
    Ok(AuthResult {
        message: "Email successfully verified. Account is now active.",
        tokens: local_token::issue(&state.config.jwt, &user)?,
        user: user.view(),
    })
}

pub async fn resend_verification(state: &AppState, req: ResendVerificationRequest) -> ApiResult<OtpIssued> {
    let mut problems = Vec::new();
    check_email(&mut problems, &req.email);
    validated(problems)?;

    let mut conn = state.db.acquire().await?;
    let user = users::find_by_email(&mut conn, &req.email).await?.ok_or_else(|| {
        ApiError::new(StatusCode::NOT_FOUND, codes::USER_NOT_FOUND, "No account found with this email")
    })?;
    if user.email_verified {
        return Err(already_verified());
    }
    issue_otp(state, &mut conn, &user, "A new verification OTP code has been sent to your email").await
}

pub async fn login(state: &AppState, req: LoginRequest) -> ApiResult<AuthResult> {
    let invalid_credentials =
        || ApiError::new(StatusCode::UNAUTHORIZED, codes::INVALID_CREDENTIALS, "Invalid email or password");

    let mut conn = state.db.acquire().await?;
    let user = users::find_by_email(&mut conn, &req.email).await?;
    drop(conn);
    // Accounts created by a Keycloak login have no password and can only use SSO.
    let Some(mut user) = user else { return Err(invalid_credentials()) };
    let Some(hash) = user.password_hash.clone() else { return Err(invalid_credentials()) };
    if !passwords::verify(req.password, hash).await {
        return Err(invalid_credentials());
    }
    if !user.email_verified {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            codes::EMAIL_NOT_VERIFIED,
            "Email has not been verified yet. Please verify your email before logging in.",
        ));
    }
    link::refresh_link(state, &mut user).await;
    Ok(AuthResult {
        message: "Login successful",
        tokens: local_token::issue(&state.config.jwt, &user)?,
        user: user.view(),
    })
}

pub async fn profile(state: &AppState, current: CurrentUser) -> Profile {
    let mut user = current.user;
    link::refresh_link(state, &mut user).await;
    Profile { user: user.view(), auth_source: current.source, session_roles: current.roles, token: current.token }
}

/// Same local test account as server-a / risk-tracker. Its email equals the one of the Keycloak
/// test user in keycloak/realm-dasso.json, so logging in through SSO as "testuser" shows an SSO
/// identity being linked to an existing local account.
pub async fn seed_test_user(state: &AppState) -> ApiResult<()> {
    let mut conn = state.db.acquire().await?;
    if users::find_by_email(&mut conn, TEST_USER_EMAIL).await?.is_some() {
        return Ok(());
    }
    let mut user = User::new(TEST_USER_EMAIL, Some("Test User".to_owned()));
    user.password_hash = Some(passwords::hash(TEST_USER_PASSWORD.to_owned(), state.config.auth.bcrypt_cost).await?);
    user.email_verified = true;
    user.set_roles(&["user", "admin"]);
    users::insert(&mut conn, &user).await?;
    tracing::info!("Seeded local test account {TEST_USER_EMAIL}");
    Ok(())
}

async fn issue_otp(
    state: &AppState,
    conn: &mut SqliteConnection,
    user: &User,
    message: &'static str,
) -> ApiResult<OtpIssued> {
    let settings = &state.config.auth;
    let code = format!("{:06}", rand::thread_rng().gen_range(0..1_000_000));
    let code_hash = passwords::hash(code.clone(), settings.bcrypt_cost).await?;
    let expires_at = Utc::now() + chrono::TimeDelta::seconds(settings.otp_ttl.as_secs() as i64);
    sqlx::query(
        "INSERT INTO email_otps (user_id, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) \
         ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0",
    )
    .bind(&user.id)
    .bind(code_hash)
    .bind(expires_at)
    .execute(&mut *conn)
    .await?;

    // A real app emails the code here. This mock has no mail server, so in mock mode the code
    // goes to the log and into the response instead.
    if settings.expose_otp {
        tracing::info!("[mock] Email verification OTP for {}: {code}", user.email);
    }
    Ok(OtpIssued {
        message,
        email: user.email.clone(),
        expires_in_minutes: settings.otp_ttl.as_secs() / 60,
        otp_code: settings.expose_otp.then_some(code),
    })
}

fn already_verified() -> ApiError {
    ApiError::new(
        StatusCode::BAD_REQUEST,
        codes::EMAIL_ALREADY_VERIFIED,
        "This email address is already verified. You can log in directly.",
    )
}
