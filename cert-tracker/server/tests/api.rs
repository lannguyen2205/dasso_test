//! End-to-end tests of the HTTP API. Keycloak is replaced by a small local server that serves
//! a JWKS and the few Admin REST API calls the backend makes.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, Request, StatusCode};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use cert_tracker_server::config::Config;
use cert_tracker_server::{app, AppState};
use http_body_util::BodyExt;
use jsonwebtoken::{Algorithm, EncodingKey, Header};
use rsa::pkcs1::{EncodeRsaPrivateKey, LineEnding};
use rsa::traits::PublicKeyParts;
use rsa::RsaPrivateKey;
use serde_json::{json, Value};
use tower::ServiceExt;

const KID: &str = "test-key";
const CLIENT_ID: &str = "cert-tracker";
const TEST_EMAIL: &str = "testuser@example.com";

struct Key {
    encoding: EncodingKey,
    jwks: Value,
}

static KEY: LazyLock<Key> = LazyLock::new(|| {
    let private = RsaPrivateKey::new(&mut rand::thread_rng(), 2048).expect("rsa key");
    let pem = private.to_pkcs1_pem(LineEnding::LF).expect("pem");
    let public = private.to_public_key();
    Key {
        encoding: EncodingKey::from_rsa_pem(pem.as_bytes()).expect("encoding key"),
        jwks: json!({ "keys": [{
            "kty": "RSA", "use": "sig", "alg": "RS256", "kid": KID,
            "n": URL_SAFE_NO_PAD.encode(public.n().to_bytes_be()),
            "e": URL_SAFE_NO_PAD.encode(public.e().to_bytes_be()),
        }]}),
    }
});

/// What the fake Keycloak has seen / will answer.
#[derive(Default)]
struct FakeKeycloak {
    has_password: AtomicBool,
    users_created: AtomicUsize,
    emails_sent: AtomicUsize,
}

struct TestApp {
    router: Router,
    issuer: String,
    keycloak: Arc<FakeKeycloak>,
}

async fn start_fake_keycloak() -> (String, Arc<FakeKeycloak>) {
    let fake = Arc::new(FakeKeycloak::default());
    let router = Router::new()
        .route("/realms/dasso/protocol/openid-connect/certs", get(|| async { Json(KEY.jwks.clone()) }))
        .route(
            "/realms/dasso/protocol/openid-connect/token",
            post(|| async { Json(json!({ "access_token": "admin-token", "expires_in": 300 })) }),
        )
        .route(
            "/admin/realms/dasso/users",
            post(|State(fake): State<Arc<FakeKeycloak>>| async move {
                fake.users_created.fetch_add(1, Ordering::SeqCst);
                (StatusCode::CREATED, [(header::LOCATION, "http://kc/admin/realms/dasso/users/kc-user-1")])
            })
            .get(|| async { Json(json!([{ "id": "kc-user-1" }])) }),
        )
        .route(
            "/admin/realms/dasso/users/{id}/credentials",
            get(|State(fake): State<Arc<FakeKeycloak>>, Path(_id): Path<String>| async move {
                if fake.has_password.load(Ordering::SeqCst) {
                    Json(json!([{ "type": "password" }]))
                } else {
                    Json(json!([]))
                }
            }),
        )
        .route(
            "/admin/realms/dasso/users/{id}/execute-actions-email",
            put(|State(fake): State<Arc<FakeKeycloak>>, Path(_id): Path<String>| async move {
                fake.emails_sent.fetch_add(1, Ordering::SeqCst);
                StatusCode::NO_CONTENT
            }),
        )
        .with_state(fake.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (base, fake)
}

async fn test_app() -> TestApp {
    let (base, keycloak) = start_fake_keycloak().await;
    let db = std::env::temp_dir().join(format!("cert-tracker-test-{}.db", uuid::Uuid::new_v4()));
    let issuer = format!("{base}/realms/dasso");
    let vars = [
        ("DATABASE_URL", format!("sqlite://{}", db.display())),
        ("BCRYPT_COST", "4".to_owned()),
        ("KEYCLOAK_ISSUER_URI", issuer.clone()),
        ("KEYCLOAK_ADMIN_URL", base),
        ("KEYCLOAK_ADMIN_CLIENT_SECRET", "test-secret".to_owned()),
    ];
    let config = Config::from_lookup(|name| vars.iter().find(|(k, _)| *k == name).map(|(_, v)| v.clone())).unwrap();
    let state = AppState::new(config).await.unwrap();
    TestApp { router: app(state), issuer, keycloak }
}

impl TestApp {
    async fn call(&self, method: &str, path: &str, token: Option<&str>, body: Option<Value>) -> (StatusCode, Value) {
        let mut request = Request::builder().method(method).uri(path);
        if let Some(token) = token {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        let request = match body {
            Some(body) => request.header(header::CONTENT_TYPE, "application/json").body(Body::from(body.to_string())),
            None => request.body(Body::empty()),
        }
        .unwrap();
        let response = self.router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn post(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.call("POST", path, None, Some(body)).await
    }

    async fn login(&self, email: &str, password: &str) -> String {
        let (status, body) = self.post("/api/v1/auth/login", json!({ "email": email, "password": password })).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body["data"]["tokens"]["accessToken"].as_str().unwrap().to_owned()
    }

    /// An access token as Keycloak would issue it to the cert-tracker client.
    fn keycloak_token(&self, overrides: Value) -> String {
        let now = chrono::Utc::now().timestamp();
        let mut claims = json!({
            "iss": self.issuer, "sub": "kc-sub-1", "iat": now, "exp": now + 300,
            "azp": CLIENT_ID, "typ": "Bearer", "sid": "session-1",
            "email": TEST_EMAIL, "email_verified": true, "name": "Test User", "preferred_username": "testuser",
            "realm_access": { "roles": ["default-roles-dasso", "offline_access", "auditor"] },
            "resource_access": { CLIENT_ID: { "roles": ["cert-admin"] }, "account": { "roles": ["view-profile"] } },
        });
        for (k, v) in overrides.as_object().unwrap() {
            claims[k] = v.clone();
        }
        let mut header = Header::new(Algorithm::RS256);
        header.kid = Some(KID.to_owned());
        jsonwebtoken::encode(&header, &claims, &KEY.encoding).unwrap()
    }
}

#[tokio::test]
async fn health_and_unknown_route() {
    let app = test_app().await;
    let (status, body) = app.call("GET", "/health", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["status"], "ok");

    let (status, body) = app.call("GET", "/nope", None, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["success"], false);
    assert_eq!(body["error"]["code"], "not_found");
}

#[tokio::test]
async fn register_verify_login_and_profile() {
    let app = test_app().await;

    let (status, body) = app.post("/api/v1/auth/register", json!({ "email": "bad", "password": "1" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"]["code"], "validation_error");
    assert_eq!(body["error"]["details"].as_array().unwrap().len(), 2);

    let (status, body) = app
        .post(
            "/api/v1/auth/register",
            json!({ "email": "New@Example.com", "password": "secret1", "displayName": "Newbie" }),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    assert_eq!(body["code"], "register_successful");
    assert_eq!(body["data"]["email"], "new@example.com");
    let otp = body["data"]["otpCode"].as_str().unwrap().to_owned();

    let (status, body) =
        app.post("/api/v1/auth/login", json!({ "email": "new@example.com", "password": "secret1" })).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"]["code"], "email_not_verified");

    let wrong = if otp == "000000" { "111111" } else { "000000" };
    let (status, body) =
        app.post("/api/v1/auth/verify-email", json!({ "email": "new@example.com", "otp": wrong })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"]["code"], "invalid_otp");

    let (status, body) = app.post("/api/v1/auth/verify-email", json!({ "email": "new@example.com", "otp": otp })).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["user"]["emailVerified"], true);
    assert_eq!(body["data"]["tokens"]["tokenType"], "Bearer");

    let (status, body) = app.post("/api/v1/auth/resend-verification", json!({ "email": "new@example.com" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"]["code"], "email_already_verified");

    let (status, body) =
        app.post("/api/v1/auth/login", json!({ "email": "new@example.com", "password": "wrong!" })).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"]["code"], "invalid_credentials");

    let token = app.login("new@example.com", "secret1").await;
    let (status, body) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["authSource"], "local");
    assert_eq!(body["data"]["user"]["displayName"], "Newbie");
    assert_eq!(body["data"]["user"]["hasPassword"], true);
    assert_eq!(body["data"]["sessionRoles"], json!(["user"]));
}

#[tokio::test]
async fn otp_locks_after_max_attempts() {
    let app = test_app().await;
    let (_, body) =
        app.post("/api/v1/auth/register", json!({ "email": "lock@example.com", "password": "secret1" })).await;
    let otp = body["data"]["otpCode"].as_str().unwrap().to_owned();
    let wrong = if otp == "000000" { "111111" } else { "000000" };
    for _ in 0..5 {
        app.post("/api/v1/auth/verify-email", json!({ "email": "lock@example.com", "otp": wrong })).await;
    }
    let (status, _) = app.post("/api/v1/auth/verify-email", json!({ "email": "lock@example.com", "otp": otp })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // A new code resets the attempts
    let (_, body) = app.post("/api/v1/auth/resend-verification", json!({ "email": "lock@example.com" })).await;
    let otp = body["data"]["otpCode"].as_str().unwrap().to_owned();
    let (status, _) = app.post("/api/v1/auth/verify-email", json!({ "email": "lock@example.com", "otp": otp })).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn rejects_missing_and_bad_tokens() {
    let app = test_app().await;
    let (status, body) = app.call("GET", "/api/v1/auth/me", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"]["code"], "unauthorized");

    let (status, body) = app.call("GET", "/api/v1/auth/me", Some("garbage"), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"]["code"], "invalid_token");

    // Issued to another client
    let token = app.keycloak_token(json!({ "azp": "risk-tracker" }));
    let (status, _) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Expired
    let token = app.keycloak_token(json!({ "exp": chrono::Utc::now().timestamp() - 3600 }));
    let (status, _) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Unverified email cannot be linked by email
    let token = app.keycloak_token(json!({ "email_verified": false }));
    let (status, _) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn keycloak_login_links_existing_local_account() {
    let app = test_app().await;
    let local = app.login(TEST_EMAIL, "Test@123").await;
    let (_, local_me) = app.call("GET", "/api/v1/auth/me", Some(&local), None).await;
    assert_eq!(local_me["data"]["sessionRoles"], json!(["user", "admin"]));

    let token = app.keycloak_token(json!({}));
    let (status, body) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let data = &body["data"];
    assert_eq!(data["authSource"], "keycloak");
    assert_eq!(data["user"]["id"], local_me["data"]["user"]["id"]);
    assert_eq!(data["user"]["keycloakUserId"], "kc-sub-1");
    assert_eq!(data["user"]["linkedSso"], true);
    assert_eq!(data["sessionRoles"], json!(["auditor", "cert-admin"]));
    assert_eq!(data["token"]["sessionId"], "session-1");

    // Only a local session may create a Keycloak user
    let (status, body) = app.call("POST", "/api/v1/auth/keycloak-account", Some(&token), None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["error"]["code"], "forbidden");
}

#[tokio::test]
async fn keycloak_login_creates_account_without_password() {
    let app = test_app().await;
    let token = app.keycloak_token(json!({ "sub": "kc-sub-2", "email": "Fresh@Example.com", "name": "Fresh" }));
    let (status, body) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["user"]["email"], "fresh@example.com");
    assert_eq!(body["data"]["user"]["hasPassword"], false);

    // Second request finds the same account by its Keycloak id
    let (_, again) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(again["data"]["user"]["id"], body["data"]["user"]["id"]);

    // SSO-only accounts cannot use the local login
    let (status, _) =
        app.post("/api/v1/auth/login", json!({ "email": "fresh@example.com", "password": "anything" })).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn local_account_creates_keycloak_user_then_links() {
    let app = test_app().await;
    let token = app.login(TEST_EMAIL, "Test@123").await;

    let (status, body) = app.call("POST", "/api/v1/auth/keycloak-account", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["code"], "keycloak_user_created");
    assert_eq!(body["data"]["created"], true);
    assert_eq!(body["data"]["passwordEmailSent"], true);
    assert_eq!(body["data"]["linkedSso"], false);
    assert_eq!(app.keycloak.users_created.load(Ordering::SeqCst), 1);
    assert_eq!(app.keycloak.emails_sent.load(Ordering::SeqCst), 1);

    let (_, me) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(me["data"]["user"]["keycloakUserId"], "kc-user-1");
    assert_eq!(me["data"]["user"]["linkedSso"], false);

    // The user finishes the set-password link: the next check marks the account linked
    app.keycloak.has_password.store(true, Ordering::SeqCst);
    let (_, me) = app.call("GET", "/api/v1/auth/me", Some(&token), None).await;
    assert_eq!(me["data"]["user"]["linkedSso"], true);

    let (_, body) = app.call("POST", "/api/v1/auth/keycloak-account", Some(&token), None).await;
    assert_eq!(body["code"], "keycloak_already_linked");
}
