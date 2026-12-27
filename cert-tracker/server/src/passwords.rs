//! bcrypt for passwords and OTP codes. Hashing is CPU-heavy, so it runs off the async workers.

use crate::api::{ApiError, ApiResult};

pub async fn hash(secret: String, cost: u32) -> ApiResult<String> {
    tokio::task::spawn_blocking(move || bcrypt::hash(secret, cost))
        .await
        .map_err(ApiError::internal)?
        .map_err(ApiError::internal)
}

/// False for a wrong secret and for a malformed hash.
pub async fn verify(secret: String, hash: String) -> bool {
    tokio::task::spawn_blocking(move || bcrypt::verify(secret, &hash).unwrap_or(false)).await.unwrap_or(false)
}
