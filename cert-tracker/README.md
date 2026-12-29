# Cert Tracker — mock app Next.js + Rust

Mock app để test DaSSO (Keycloak SSO) với backend Rust. Chức năng và API giống `risk-tracker/`:

- **Tài khoản nội bộ**: đăng ký email + mật khẩu, kích hoạt bằng OTP 6 số (mock: OTP trả về trong response và in ra log), đăng nhập nhận JWT do server tự ký (HS256).
- **Keycloak SSO** (client `cert-tracker`): FE đăng nhập qua `@dassoauth/auth`, gửi access token Keycloak lên backend; backend tự verify chữ ký bằng JWKS của realm.
- **Liên kết tài khoản**: user nội bộ bấm "Tích hợp đăng nhập Keycloak SSO" → backend tạo user Keycloak qua Admin API và gửi mail đặt mật khẩu.

| Phần | Stack | Port |
|---|---|---|
| `web/` | Next.js 16 (App Router, Turbopack), React 19, Tailwind 4 | 3007 |
| `server/` | Rust: Axum 0.8, SQLx (SQLite), jsonwebtoken, reqwest | 4005 |

## Chạy

Cần Keycloak chạy ở `http://localhost:8080` với realm `dasso` có client `cert-tracker` (đã có trong `keycloak/realm-dasso.json`).

**Docker compose** (từ thư mục gốc repo):

```bash
docker compose up -d --build cert-tracker-server cert-tracker-web
```

**Chạy trực tiếp** (cần Rust ≥ 1.80 và Node 20+):

```bash
cd cert-tracker/server && cp .env.example .env && cargo run
cd cert-tracker/web && cp .env.example .env.local && npm install && npm run dev
```

Mở http://localhost:3007. Tài khoản test: `testuser@example.com` / `Test@123` (roles `user`, `admin`) — cùng email với user test trên Keycloak, nên đăng nhập SSO bằng `testuser` sẽ liên kết vào đúng tài khoản nội bộ này.

## API

Mọi response có dạng `{ success: true, code, data }` hoặc `{ success: false, error: { code, message, details } }`.

| Method | Path | Auth | Mô tả |
|---|---|---|---|
| GET | `/health` | — | Health check |
| POST | `/api/v1/auth/register` | — | Đăng ký, gửi OTP (201) |
| POST | `/api/v1/auth/verify-email` | — | Xác thực OTP, trả về user + token |
| POST | `/api/v1/auth/resend-verification` | — | Gửi lại OTP |
| POST | `/api/v1/auth/login` | — | Đăng nhập nội bộ |
| GET | `/api/v1/auth/me` | Bearer (local **hoặc** Keycloak) | Profile + cách backend nhìn thấy token |
| POST | `/api/v1/auth/keycloak-account` | Bearer local | Tạo user Keycloak + gửi mail đặt mật khẩu |

## Xử lý Keycloak trong backend

| File | Vai trò |
|---|---|
| `server/src/auth/current_user.rs` | Extractor `CurrentUser`: đọc `iss` của token để chọn verify local (HS256) hay Keycloak |
| `server/src/keycloak/verifier.rs` | Verify token Keycloak: JWKS cache theo `kid` (tự tải lại khi gặp key mới), kiểm tra `iss`, `exp`, `typ = Bearer`, `azp = cert-tracker` |
| `server/src/keycloak/claims.rs` | Claims của access token; roles = realm roles + client roles (bỏ `default-roles-*`, `offline_access`, `uma_authorization`) |
| `server/src/keycloak/linker.rs` | JIT: tìm user theo `sub` → theo email (chỉ khi `email_verified`) → tạo mới |
| `server/src/keycloak/admin.rs` | Admin REST API qua service account của client `cert-tracker-backend` (client credentials) |
| `server/src/keycloak/link.rs` | Tạo user Keycloak cho tài khoản nội bộ, kiểm tra lazy khi nào user đặt xong mật khẩu |

Biến môi trường: xem `server/.env.example` và `web/.env.example`. Trong Docker, `KEYCLOAK_ISSUER_URI` vẫn là URL trình duyệt dùng (`http://localhost:8080/...`), còn `KEYCLOAK_JWK_SET_URI` / `KEYCLOAK_ADMIN_URL` trỏ tới hostname nội bộ.

## Test

```bash
cd cert-tracker/server && cargo test     # integration test với Keycloak giả lập (JWKS + Admin API)
cd cert-tracker/web && npm run lint && npm run build
```
