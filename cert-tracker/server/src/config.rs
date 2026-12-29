//! Settings read from environment variables (and `.env`), with defaults for a local run.
//! The variable names are the same as risk-tracker's.

use std::time::Duration;

const MIN_HS256_KEY_BYTES: usize = 32;

#[derive(Debug, Clone)]
pub struct Config {
    pub port: u16,
    /// SQLite database, e.g. `sqlite://cert-tracker.db` (created when missing)
    pub database_url: String,
    /// Origin of the web app: allowed by CORS, and where Keycloak sends the user back to after
    /// the set-password email link.
    pub client_origin: String,
    pub auth: AuthConfig,
    pub jwt: JwtConfig,
    pub keycloak: KeycloakConfig,
}

#[derive(Debug, Clone)]
pub struct AuthConfig {
    /// This mock has no mail server: the OTP is logged and returned in the API response so the
    /// web app can show it. Turn off anywhere that is not a local test.
    pub expose_otp: bool,
    pub otp_ttl: Duration,
    pub max_otp_attempts: i64,
    /// Seeds testuser@example.com / Test@123, the same email as the Keycloak test user.
    pub seed_test_user: bool,
    /// bcrypt cost for passwords and OTP codes
    pub bcrypt_cost: u32,
}

/// Tokens this server issues for local (email + password) accounts.
#[derive(Debug, Clone)]
pub struct JwtConfig {
    pub issuer: String,
    pub secret: String,
    pub ttl: Duration,
}

#[derive(Debug, Clone)]
pub struct KeycloakConfig {
    /// Must equal the `iss` claim of the access tokens, i.e. the Keycloak URL the browser uses.
    pub issuer_uri: String,
    /// Where this server downloads the realm's signing keys. Differs from the issuer only when
    /// the server reaches Keycloak under another hostname (e.g. inside Docker).
    pub jwk_set_uri: String,
    /// Only tokens issued to this client (`azp` claim) are accepted.
    pub client_id: String,
    /// Service account used to create Keycloak users (POST /api/v1/auth/keycloak-account)
    pub admin: KeycloakAdminConfig,
}

#[derive(Debug, Clone)]
pub struct KeycloakAdminConfig {
    pub url: String,
    pub realm: String,
    pub client_id: String,
    pub client_secret: String,
    pub set_password_link_lifespan: Duration,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|name| std::env::var(name).ok())
    }

    /// Builds the config from any variable source (tests pass a map).
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, String> {
        let var = |name: &str, default: &str| {
            lookup(name).map(|v| v.trim().to_owned()).filter(|v| !v.is_empty()).unwrap_or_else(|| default.to_owned())
        };
        let flag = |name: &str, default: bool| match lookup(name) {
            Some(v) => matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "on"),
            None => default,
        };

        let issuer_uri = var("KEYCLOAK_ISSUER_URI", "http://localhost:8080/realms/dasso");
        let issuer_uri = issuer_uri.trim_end_matches('/').to_owned();
        let config = Self {
            port: var("PORT", "4005").parse().map_err(|_| "PORT must be a number".to_owned())?,
            database_url: var("DATABASE_URL", "sqlite://cert-tracker.db"),
            client_origin: var("CLIENT_ORIGIN", "http://localhost:3007").trim_end_matches('/').to_owned(),
            auth: AuthConfig {
                expose_otp: flag("MOCK_OTP_IN_RESPONSE", true),
                otp_ttl: Duration::from_secs(5 * 60),
                max_otp_attempts: 5,
                seed_test_user: flag("SEED_TEST_USER", true),
                bcrypt_cost: var("BCRYPT_COST", "10").parse().map_err(|_| "BCRYPT_COST must be a number".to_owned())?,
            },
            jwt: JwtConfig {
                issuer: "cert-tracker-server".to_owned(),
                secret: var("JWT_SECRET", "cert-tracker-local-dev-secret-change-me-0123456789"),
                ttl: Duration::from_secs(3600),
            },
            keycloak: KeycloakConfig {
                jwk_set_uri: var("KEYCLOAK_JWK_SET_URI", &format!("{issuer_uri}/protocol/openid-connect/certs")),
                issuer_uri,
                client_id: var("KEYCLOAK_CLIENT_ID", "cert-tracker"),
                admin: KeycloakAdminConfig {
                    url: var("KEYCLOAK_ADMIN_URL", "http://localhost:8080").trim_end_matches('/').to_owned(),
                    realm: var("KEYCLOAK_REALM", "dasso"),
                    client_id: var("KEYCLOAK_ADMIN_CLIENT_ID", "cert-tracker-backend"),
                    client_secret: var("KEYCLOAK_ADMIN_CLIENT_SECRET", ""),
                    set_password_link_lifespan: Duration::from_secs(12 * 3600),
                },
            },
        };

        if config.jwt.secret.len() < MIN_HS256_KEY_BYTES {
            return Err(format!("JWT_SECRET must be at least {MIN_HS256_KEY_BYTES} bytes long"));
        }
        Ok(config)
    }
}
