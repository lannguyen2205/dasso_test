CREATE TABLE users (
    id               TEXT PRIMARY KEY,               -- UUID
    email            TEXT NOT NULL UNIQUE,           -- stored lower-case
    display_name     TEXT,
    password_hash    TEXT,                           -- NULL: account can only log in through Keycloak
    email_verified   INTEGER NOT NULL DEFAULT 0,
    roles            TEXT NOT NULL DEFAULT 'user',   -- comma-separated
    keycloak_user_id TEXT UNIQUE,                    -- "sub" of the Keycloak user linked to this account
    linked_sso       INTEGER NOT NULL DEFAULT 0,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);

-- The pending email-verification code of an account (at most one per account)
CREATE TABLE email_otps (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    code_hash  TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0
);
