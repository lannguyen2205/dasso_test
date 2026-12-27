create table users (
    id               uuid primary key,
    email            varchar(320) not null unique, -- stored lower-case
    display_name     varchar(255),
    password_hash    varchar(100),                 -- null: account can only log in through Keycloak
    email_verified   boolean      not null default false,
    roles            varchar(255) not null default 'user', -- comma-separated
    keycloak_user_id varchar(64) unique,           -- "sub" of the Keycloak user linked to this account
    linked_sso       boolean      not null default false,
    created_at       timestamptz  not null,
    updated_at       timestamptz  not null
);

-- The pending email-verification code of an account (at most one per account)
create table email_otps (
    user_id    uuid primary key references users (id) on delete cascade,
    code_hash  varchar(100) not null,
    expires_at timestamptz  not null,
    attempts   integer      not null default 0
);
