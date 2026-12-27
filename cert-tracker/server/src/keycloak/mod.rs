//! Keycloak (DaSSO) integration.
//!
//! - [`verifier`]: checks Keycloak access tokens (JWKS signature, `exp`, `iss`, `azp`).
//! - [`claims`]: the claims this app reads, and the roles in them.
//! - [`admin`]: Keycloak Admin REST API (create user, set-password email).
//! - [`linker`]: maps a Keycloak user to a local account on SSO login.
//! - [`link`]: gives a local account a Keycloak user ("Tích hợp đăng nhập Keycloak SSO").
//!
//! `verifier`, `claims` and `admin` depend on nothing app-specific except the error type, and
//! are the candidates for the shared backend package.

pub mod admin;
pub mod claims;
pub mod link;
pub mod linker;
pub mod verifier;
