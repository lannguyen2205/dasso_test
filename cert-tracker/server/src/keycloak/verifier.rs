//! Verifies Keycloak access tokens against the realm's public keys (JWKS).

use std::collections::HashMap;
use std::time::{Duration, Instant};

use jsonwebtoken::jwk::{JwkSet, PublicKeyUse};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use tokio::sync::{Mutex, RwLock};

use super::claims::KeycloakClaims;
use crate::api::{ApiError, ApiResult};

/// Keycloak signs with asymmetric keys only. HS* is never accepted here: with HS256 the
/// "public" key from the JWKS would become a shared secret anyone could sign with.
const ALLOWED_ALGORITHMS: [Algorithm; 8] = [
    Algorithm::RS256,
    Algorithm::RS384,
    Algorithm::RS512,
    Algorithm::PS256,
    Algorithm::PS384,
    Algorithm::PS512,
    Algorithm::ES256,
    Algorithm::ES384,
];

/// A token with an unknown key id makes us download the JWKS again (Keycloak rotated its keys),
/// but at most this often, so forged `kid`s cannot make us hammer Keycloak.
const MIN_REFRESH_INTERVAL: Duration = Duration::from_secs(30);

pub struct KeycloakVerifier {
    issuer: String,
    client_id: String,
    jwks_uri: String,
    http: reqwest::Client,
    keys: RwLock<HashMap<String, DecodingKey>>,
    last_fetch: Mutex<Option<Instant>>,
}

impl KeycloakVerifier {
    /// * `issuer`: expected `iss`, i.e. `<Keycloak URL the browser uses>/realms/<realm>`
    /// * `jwks_uri`: where to download the realm keys (may use an internal hostname)
    /// * `client_id`: the only accepted `azp`. Every client of the realm gets tokens signed
    ///   with the same keys; without this check a token issued to App A would be accepted here.
    pub fn new(issuer: &str, jwks_uri: &str, client_id: &str, http: reqwest::Client) -> Self {
        Self {
            issuer: issuer.to_owned(),
            client_id: client_id.to_owned(),
            jwks_uri: jwks_uri.to_owned(),
            http,
            keys: RwLock::new(HashMap::new()),
            last_fetch: Mutex::new(None),
        }
    }

    pub fn issuer(&self) -> &str {
        &self.issuer
    }

    /// Checks signature, expiry, issuer, token type and client. Errors are 401 `invalid_token`,
    /// or 503 `keycloak_unavailable` when the keys cannot be downloaded.
    pub async fn verify(&self, token: &str) -> ApiResult<KeycloakClaims> {
        let header = decode_header(token).map_err(|e| ApiError::invalid_token(format!("Malformed token: {e}")))?;
        if !ALLOWED_ALGORITHMS.contains(&header.alg) {
            return Err(ApiError::invalid_token(format!("Algorithm {:?} is not accepted", header.alg)));
        }
        let kid = header.kid.ok_or_else(|| ApiError::invalid_token("The token has no \"kid\" header"))?;
        let key = self.key(&kid).await?;

        let mut validation = Validation::new(header.alg);
        validation.set_issuer(&[&self.issuer]);
        validation.set_required_spec_claims(&["exp", "iss", "sub"]);
        // Keycloak access tokens carry aud="account" or nothing; the client is checked via azp.
        validation.validate_aud = false;
        validation.leeway = 30;

        let claims = decode::<KeycloakClaims>(token, &key, &validation)
            .map_err(|e| ApiError::invalid_token(format!("Invalid Keycloak token: {e}")))?
            .claims;

        if claims.typ.as_deref().is_some_and(|t| !t.eq_ignore_ascii_case("Bearer")) {
            return Err(ApiError::invalid_token("Not an access token"));
        }
        if claims.azp.as_deref() != Some(self.client_id.as_str()) {
            return Err(ApiError::invalid_token("The azp claim is not valid"));
        }
        Ok(claims)
    }

    async fn key(&self, kid: &str) -> ApiResult<DecodingKey> {
        if let Some(key) = self.keys.read().await.get(kid) {
            return Ok(key.clone());
        }

        // One download at a time; whoever waited finds the keys the first one fetched.
        let mut last_fetch = self.last_fetch.lock().await;
        if let Some(key) = self.keys.read().await.get(kid) {
            return Ok(key.clone());
        }
        if last_fetch.is_some_and(|at| at.elapsed() < MIN_REFRESH_INTERVAL) {
            return Err(ApiError::invalid_token("Token was not signed by a key of this realm"));
        }
        *last_fetch = Some(Instant::now());

        let fetched = self.fetch_keys().await?;
        tracing::info!("Loaded {} signing key(s) from {}", fetched.len(), self.jwks_uri);
        let mut keys = self.keys.write().await;
        *keys = fetched;
        keys.get(kid).cloned().ok_or_else(|| ApiError::invalid_token("Token was not signed by a key of this realm"))
    }

    async fn fetch_keys(&self) -> ApiResult<HashMap<String, DecodingKey>> {
        let unreachable = |e: reqwest::Error| {
            tracing::error!("Could not load Keycloak keys from {}: {e}", self.jwks_uri);
            ApiError::keycloak_unavailable("Keycloak server is unreachable (JWKS)")
        };
        let jwks: JwkSet = self
            .http
            .get(&self.jwks_uri)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(unreachable)?
            .json()
            .await
            .map_err(unreachable)?;

        Ok(jwks
            .keys
            .iter()
            // The realm also publishes encryption keys; only signing keys verify tokens.
            .filter(|jwk| jwk.common.public_key_use != Some(PublicKeyUse::Encryption))
            .filter_map(|jwk| Some((jwk.common.key_id.clone()?, DecodingKey::from_jwk(jwk).ok()?)))
            .collect())
    }
}
