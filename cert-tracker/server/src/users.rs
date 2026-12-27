//! The `users` table: accounts of this app, whichever way they log in.

use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::SqliteConnection;
use uuid::Uuid;

/// The form emails are stored and compared in.
pub fn normalize_email(email: &str) -> String {
    email.trim().to_lowercase()
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct User {
    pub id: String,
    pub email: String,
    pub display_name: Option<String>,
    /// `None`: the account was created by a Keycloak login and can only use SSO.
    pub password_hash: Option<String>,
    pub email_verified: bool,
    /// Comma-separated
    roles: String,
    /// `sub` of the Keycloak user linked to this account
    pub keycloak_user_id: Option<String>,
    pub linked_sso: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// What the API exposes of a [`User`]: everything except the password hash.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserView {
    pub id: String,
    pub email: String,
    pub display_name: Option<String>,
    pub email_verified: bool,
    pub has_password: bool,
    pub linked_sso: bool,
    pub keycloak_user_id: Option<String>,
    pub roles: Vec<String>,
    pub created_at: DateTime<Utc>,
}

impl User {
    pub fn new(email: &str, display_name: Option<String>) -> Self {
        let now = Utc::now();
        Self {
            id: Uuid::new_v4().to_string(),
            email: normalize_email(email),
            display_name,
            password_hash: None,
            email_verified: false,
            roles: "user".to_owned(),
            keycloak_user_id: None,
            linked_sso: false,
            created_at: now,
            updated_at: now,
        }
    }

    pub fn roles(&self) -> Vec<String> {
        self.roles.split(',').map(str::trim).filter(|r| !r.is_empty()).map(str::to_owned).collect()
    }

    pub fn set_roles(&mut self, roles: &[&str]) {
        self.roles = roles.join(",");
    }

    pub fn view(&self) -> UserView {
        UserView {
            id: self.id.clone(),
            email: self.email.clone(),
            display_name: self.display_name.clone(),
            email_verified: self.email_verified,
            has_password: self.password_hash.is_some(),
            linked_sso: self.linked_sso,
            keycloak_user_id: self.keycloak_user_id.clone(),
            roles: self.roles(),
            created_at: self.created_at,
        }
    }
}

pub async fn find_by_id(conn: &mut SqliteConnection, id: &str) -> sqlx::Result<Option<User>> {
    sqlx::query_as("SELECT * FROM users WHERE id = ?").bind(id).fetch_optional(conn).await
}

pub async fn find_by_email(conn: &mut SqliteConnection, email: &str) -> sqlx::Result<Option<User>> {
    sqlx::query_as("SELECT * FROM users WHERE email = ?").bind(normalize_email(email)).fetch_optional(conn).await
}

pub async fn find_by_keycloak_user_id(
    conn: &mut SqliteConnection,
    keycloak_user_id: &str,
) -> sqlx::Result<Option<User>> {
    sqlx::query_as("SELECT * FROM users WHERE keycloak_user_id = ?").bind(keycloak_user_id).fetch_optional(conn).await
}

pub async fn insert(conn: &mut SqliteConnection, user: &User) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO users (id, email, display_name, password_hash, email_verified, roles, keycloak_user_id, \
         linked_sso, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&user.id)
    .bind(&user.email)
    .bind(&user.display_name)
    .bind(&user.password_hash)
    .bind(user.email_verified)
    .bind(&user.roles)
    .bind(&user.keycloak_user_id)
    .bind(user.linked_sso)
    .bind(user.created_at)
    .bind(user.updated_at)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn update(conn: &mut SqliteConnection, user: &mut User) -> sqlx::Result<()> {
    user.updated_at = Utc::now();
    sqlx::query(
        "UPDATE users SET email = ?, display_name = ?, password_hash = ?, email_verified = ?, roles = ?, \
         keycloak_user_id = ?, linked_sso = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&user.email)
    .bind(&user.display_name)
    .bind(&user.password_hash)
    .bind(user.email_verified)
    .bind(&user.roles)
    .bind(&user.keycloak_user_id)
    .bind(user.linked_sso)
    .bind(user.updated_at)
    .bind(&user.id)
    .execute(conn)
    .await?;
    Ok(())
}
