# Ricotdin: mock app React 19 + FastAPI

Mock app có cả FE và BE, dùng để chuẩn bị package DaSSO cho backend Python. Chức năng và UI giống
`web-a` / `server-a`:

- Đăng ký email + OTP 6 số, đăng nhập email/username + mật khẩu (JWT HS256 do server cấp).
- Đăng nhập Keycloak SSO qua `@dassoauth/auth` (client `ricotdin`), SSO chéo với App A/B/C.
- "Tích hợp đăng nhập Keycloak SSO": tạo user Keycloak từ tài khoản nội bộ qua Admin API và gửi mail đặt mật khẩu.
- **Khác với server-a:** API protected nhận **cả token Keycloak** và **xác thực chữ ký qua JWKS** của realm
  (server-a chỉ decode payload). Ở màn hình SSO có nút gọi `GET /api/v1/auth/me` bằng token Keycloak.

| Thư mục | Công nghệ | Port |
| :-- | :-- | :-- |
| `web/` | React 19 + Vite + Tailwind 4 + `@dassoauth/auth` | 3004 |
| `server/` | FastAPI + SQLAlchemy 2 + PyJWT (SQLite mặc định, hoặc PostgreSQL/Supabase) | 4004 |

## Chạy local

Cần Keycloak với realm `dasso` đã có client `ricotdin` và `ricotdin-backend` (xem [README gốc](../README.md#-test-sso-local-với-web-a-và-web-b),
file [`keycloak/realm-dasso.json`](../keycloak/realm-dasso.json)).

```bash
# Backend (Python 3.12+)
cd ricotdin/server
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                             # điền KEYCLOAK_ADMIN_CLIENT_SECRET (secret của client ricotdin-backend) nếu cần nút "Tích hợp SSO"
uvicorn app.main:app --reload --port 4004        # Swagger: http://localhost:4004/api/docs

# Frontend
cd ricotdin/web
npm install
npm run dev                                      # http://localhost:3004
```

Hoặc bằng Docker: `docker compose up -d --build ricotdin-server ricotdin-web`.

> Khi server chạy trong Docker, nó gọi Keycloak qua `host.docker.internal`. Nếu Keycloak không cố định
> hostname, link trong mail đặt mật khẩu sẽ trỏ tới `host.docker.internal` và trình duyệt không mở được.
> Chạy Keycloak local kèm `--hostname=http://localhost:8080` (thêm vào sau `start-dev`), hoặc đặt
> **Realm settings → General → Frontend URL** = `http://localhost:8080`.

Tài khoản có sẵn của server: `testuser@example.com` (hoặc `testuser`) / `Test@123`, role `user, admin`.
Không cấu hình SMTP thì mã OTP được in ra log server (và trả về trong response vì `EXPOSE_OTP_IN_RESPONSE=true`).

## Test

```bash
cd ricotdin/server && pytest        # 19 test: luồng OTP, JWT, CRUD, role, token Keycloak giả lập (RSA), liên kết SSO
cd ricotdin/server && ruff check . && ruff format --check .   # lint (pip install ruff)
cd ricotdin/web && npm run build    # type-check + build
```

## API

Cùng envelope với server-a: `{"success": true, "code", "data"}` / `{"success": false, "error": {"code", "message", "details"}}`.

| Method | Path | Auth |
| :-- | :-- | :-- |
| GET | `/health`, `/api/v1/auth/status` | |
| POST | `/api/v1/auth/register`, `/verify-email`, `/resend-verification`, `/login`, `/logout`, `/refresh` | |
| GET | `/api/v1/auth/me` | token nội bộ hoặc token Keycloak |
| POST | `/api/v1/auth/keycloak-account` | chỉ token nội bộ |
| GET/POST/PATCH/DELETE | `/api/v1/users[/{id}]`, `GET /api/v1/users/me` | token nội bộ hoặc token Keycloak |

## Cấu trúc server

```
server/app/
  keycloak/token_verifier.py  # xác thực access token Keycloak (JWKS, exp, iss, azp) -> ứng viên tách thành package BE
  keycloak/admin.py           # Keycloak Admin REST API (tạo user, gửi mail đặt mật khẩu, kiểm tra password)
  deps.py                     # Depends(): get_current_principal, require_roles(...), require_local_principal
  services/                   # logic auth / users / email (port từ server-a)
  routers/                    # system, auth, users
```

Biến môi trường: xem [`server/.env.example`](server/.env.example) và [`web/.env.example`](web/.env.example).
`KEYCLOAK_PUBLIC_URL` chỉ cần khi server gọi Keycloak qua địa chỉ khác với trình duyệt (ví dụ trong Docker):
issuer của token là URL mà trình duyệt dùng.
