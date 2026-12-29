# DaSSO Test — Context cho agent / session sau

Repo monorepo demo **SSO + auth độc lập**: Keycloak (OIDC/PKCE) dùng chung giữa các app, đồng thời mỗi app có backend NestJS riêng (Email OTP + JWT). Triển khai: Keycloak/NestJS → Railway, Next.js → Vercel, DB → Supabase PostgreSQL.

Chi tiết deploy / CI xem `README.md`. Tài liệu package auth xem `packages/auth/README.md`.

---

## Cấu trúc thư mục

| Path | Vai trò | Port mặc định |
| :--- | :--- | :--- |
| `keycloak/` | Keycloak 26 + `realm-dasso.json` | 8080 |
| `server/` | NestJS gateway (health, mock admin sync) | 4000 |
| `server-a/` | NestJS auth API cho App A (schema `server_a`) | 4001 |
| `server-b/` | NestJS auth API cho App B (schema `server_b`) | 4002 |
| `web-a/` | Next.js App Router — client Keycloak `app-a` | 3001 |
| `web-b/` | Next.js App Router — client Keycloak `app-b` | 3002 |
| `web-c/` | React 19 + Vite (local only) — client `app-c` | 3003 |
| `simap_test/` | Simap full stack: Next.js (`:3011`) + Nest `server/` (`:4003`, schema `server_simap`) | 3011 / 4003 |
| `packages/auth/` | npm `@dassoauth/auth` — Keycloak OIDC dùng chung | — |
| `.github/workflows/` | Multi-pipeline: `deploy-web.yml`, `deploy-server.yml`, `deploy-keycloak.yml` | — |

`server-a` và `server-b` gần như mirror nhau (schema, port, accent/client khác nhau). `web-a` / `web-b` cũng mirror; khác chủ yếu ở `src/app.config.ts`.

---

## Hai lớp đăng nhập (quan trọng)

Mỗi web app (A/B) hỗ trợ **hai session độc lập** trên cùng UI:

1. **Keycloak SSO** — qua `@dassoauth/auth` (`AuthProvider` / `useAuth`). Phiên dùng chung realm `dasso`; login một app → app kia SSO (check-sso + silent iframe). Logout = single logout toàn SSO.
2. **Server Auth** — Email + password + OTP verify, JWT do backend từng app cấp (`server-a` / `server-b` / `simap_test/server`). Mỗi app một schema Supabase riêng — **không** dùng data Keycloak. Có thể gọi `POST /api/v1/auth/keycloak-account` để tạo/link user Keycloak từ tài khoản server (bước tùy chọn).

UI chính: `web-a|web-b|simap_test/src/components/AuthPanel.tsx`. Simap đăng ký riêng: `simap_test/src/app/register`.

---

## Keycloak

- Realm: **`dasso`** (`keycloak/realm-dasso.json`)
- Public clients (PKCE S256): `app-a` → `:3001`, `app-b` → `:3002`, `app-c` → `:3003`, `ricotdin` → `:3004`, `risk-tracker` → `:3005`, `calechip` → `:3006`, `cert-tracker` → `:3007`, `simap` → `:3010` + `:3011`
- Mẫu gắn SSO vào app mới (Next.js 16): `simap_test/` + `simap_test/INTEGRATION.md` (port **3011**)
- Backend clients (service account, `manage-users` + `view-users`): mỗi app có backend có một client riêng `<app>-backend` (`app-a-backend`, `app-b-backend`, `ricotdin-backend`, `simap-backend`, `risk-tracker-backend`, `calechip-backend`, `cert-tracker-backend`), server dùng để tạo user / gửi link set password. Secret local: `<app>-backend-secret-local`
- User test SSO: `testuser` / `Test@123`
- Local quick start: xem `README.md` mục “Test SSO Local”

Khi deploy khác domain, nhớ thêm redirect URI trên từng client Keycloak.

---

## Package `@dassoauth/auth`

- Core: `createAuthClient` (`packages/auth/src/client.ts`) — browser-only, lazy-import `keycloak-js`
- React: `AuthProvider`, `useAuth()`, `RequireAuth` (`packages/auth/src/react/`)
- Init mode: `check-sso` + `silent-check-sso.html` (CLI: `npx dasso-auth init`)
- App chỉ cần `{ url, realm, clientId }` — khai báo trong `src/app.config.ts`
- Next.js: bọc `AuthProvider` trong `layout.tsx`; component dùng hook phải `"use client"`
- Không dùng được session này trong Server Component / middleware Next.js

---

## Backend `server-a` / `server-b`

### Stack

NestJS 10 + TypeORM + PostgreSQL (Supabase) + JWT (passport) + Nodemailer (OTP) + Swagger (`/api/docs`).

### Envelope response

`TransformInterceptor` + `AllExceptionsFilter`:

```json
{ "success": true, "code": "<response_code>", "data": { } }
```

Controller trả `{ _code, data }` → interceptor map thành envelope. Mã chuẩn: `src/common/constants/response-codes.ts`.

### Auth API (`/api/v1/auth`)

| Method | Path | Mô tả |
| :--- | :--- | :--- |
| POST | `/register` | Đăng ký + gửi OTP email |
| POST | `/verify-email` | Xác minh OTP → cấp token |
| POST | `/resend-verification` | Gửi lại OTP |
| POST | `/login` | Email/password (đã verify) → JWT; set cookie `refresh_token` |
| POST | `/logout` | Hủy session + clear cookie |
| POST | `/refresh` | Refresh access token |
| GET | `/me` | Profile (Bearer JWT) |
| POST | `/keycloak-account` | Tạo/link Keycloak user từ account hiện tại (Bearer) |

### Data

- Schema PG: `DB_SCHEMA` (`server_a` / `server_b`); `main.ts` tạo schema nếu chưa có
- Entities: `User`, `EmailOtp`
- `User` có `keycloakUserId`, `isLinkedSSO` khi đã link SSO
- Seed startup: `testuser@example.com` / `Test@123` (roles `user`, `admin`) nếu chưa tồn tại
- OTP TTL mặc định 5 phút (`AppDefaults.AUTH`)

### Env chính (không commit secret)

- `DATABASE_URL` (hoặc tương đương Supabase URI), `DB_SCHEMA`
- `JWT_SECRET`, `PORT`, `CLIENT_ORIGIN`
- `GMAIL_USER` / `GMAIL_APP_PASSWORD` (gửi OTP)
- Keycloak admin: URL/realm/client từ `AppDefaults.KEYCLOAK` + env tương ứng trong service

`server/` (gateway) chỉ health + mock `POST /api/v1/admin/sync-user` — không phải auth API đầy đủ.

---

## Frontend config

Mỗi app: `src/app.config.ts`

| App | clientId | serverUrl mặc định | otherApp |
| :--- | :--- | :--- | :--- |
| web-a | `app-a` | `:4001` (`NEXT_PUBLIC_SERVER_A_URL` hoặc `NEXT_PUBLIC_SERVER_URL`) | web-b `:3002` |
| web-b | `app-b` | `:4002` | web-a `:3001` |
| web-c | `app-c` | — (chỉ SSO mock) | links tới A/B |

Env public: `NEXT_PUBLIC_KEYCLOAK_*` (Next) / `VITE_KEYCLOAK_*` (Vite).

---

## CI/CD (nhánh `deploy`)

- Đổi `web-a/**` hoặc `web-b/**` → `deploy-web.yml` (Vercel, chỉ app đổi; `workflow_dispatch` = cả 2)
- Đổi `server/**`, `server-a/**`, `server-b/**` → `deploy-server.yml` (Railway)
- Đổi `keycloak/**` → `deploy-keycloak.yml`
- Secret: `VERCEL_TOKEN`; Railway auto-deploy khi repo đã gắn

`web-c` và `packages/auth` không nằm trong pipeline web production (package publish npm thủ công).

---

## Chạy local nhanh

```bash
# Keycloak (realm dasso)
# xem README.md — docker run quay.io/keycloak/keycloak:26.0 start-dev --import-realm

cd web-a && npm i && npm run dev   # :3001
cd web-b && npm i && npm run dev   # :3002
cd web-c && npm i && npm run dev   # :3003

cd server-a && npm i && npm run start:dev   # :4001 + Supabase
cd server-b && npm i && npm run start:dev   # :4002
```

Hoặc `docker compose up -d --build` (xem `docker-compose.yml`; profile `local-db` cho Postgres local).

**Kịch bản SSO:** login Keycloak ở A → mở B → đã login, cùng Session ID → logout một bên → bên kia cũng out. Cross-domain (Vercel↔Railway) có thể bị chặn third-party cookie; bấm login vẫn SSO không nhập lại mật khẩu.

---

## Quy ước khi sửa code

- Giữ mirror A/B: sửa `server-a` thì cân nhắc áp tương tự `server-b` (và ngược lại với web).
- Không hard-code URL/path trong service — dùng `AppDefaults` / env / `appConfig`.
- Auth Keycloak FE: ưu tiên mở rộng `packages/auth`, không copy logic vào từng web app.
- Response API: luôn qua envelope `success` / `code` / `data`.
- Không commit `.env`, credentials, hoặc secret thật vào repo / tài liệu.
- Next.js trong `web-a`/`web-b`: đọc `AGENTS.md` và docs trong `node_modules/next` trước khi đổi API framework.

---

## File nên đọc trước khi làm việc sâu

1. `README.md` — deploy + test SSO
2. `packages/auth/README.md` + `packages/auth/src/client.ts`
3. `web-a/src/app.config.ts` + `web-a/src/components/AuthPanel.tsx`
4. `server-a/src/modules/auth/auth.controller.ts` + `auth.service.ts`
5. `keycloak/realm-dasso.json`
6. `docker-compose.yml` + `.github/workflows/*`
)
