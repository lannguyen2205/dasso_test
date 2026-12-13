# Calechip

Mock app để test tích hợp Keycloak (DaSSO) với một app **không có server tự viết**: toàn bộ backend là Supabase chạy local.

| Thành phần | Công nghệ | Port |
| :--- | :--- | :--- |
| `web/` | React 19 + Vite 8 + Tailwind 4, `@dassoauth/auth`, `@supabase/supabase-js` | 3006 |
| `supabase/` | Supabase CLI (Docker): Auth, Postgres + RLS, Edge Functions | 54321 (API), 54323 (Studio), 54324 (hộp thư test) |
| Keycloak | Realm `dasso`, client `calechip` | 8080 |

## Supabase thay server như thế nào

```
Trình duyệt (web, :3006)
  ├─ @dassoauth/auth ──────────────► Keycloak (:8080)
  ├─ supabase-js auth.* ───────────► Supabase Auth       đăng ký / OTP / đăng nhập
  ├─ supabase-js from('profiles') ─► API tự sinh + RLS   đọc profile của chính mình
  └─ fetch /functions/v1/* ────────► Edge Function       me, keycloak-account
                                        └─► Keycloak JWKS + Admin API
```

Các app khác trong repo gọi 7 endpoint `/api/v1/auth/*` của server riêng. Ở đây:

| Endpoint ở các app khác | Calechip |
| :--- | :--- |
| `register`, `verify-email`, `resend-verification`, `login`, `logout` | Supabase Auth, gọi thẳng từ trình duyệt ([web/src/api.ts](web/src/api.ts)) |
| `GET /me` | Edge Function [`me`](supabase/functions/me/index.ts): nhận token Supabase **hoặc** token Keycloak |
| `POST /keycloak-account` | Edge Function [`keycloak-account`](supabase/functions/keycloak-account/index.ts) |

Phần còn lại của backend:

- **Bảng `profiles` và RLS** ([migration](supabase/migrations/20261213000000_profiles.sql)): mỗi người một dòng, dù đăng nhập bằng tài khoản nội bộ, SSO hay cả hai. Trình duyệt chỉ đọc được dòng của chính mình và không ghi được; chỉ Edge Function ghi.
- **Trigger trên `auth.users`**: tạo profile khi email đã xác thực OTP. Nếu email đó đã có profile từ lần đăng nhập SSO thì gắn vào profile cũ.
- **Verify token Keycloak** ([\_shared/keycloak.ts](supabase/functions/_shared/keycloak.ts)): kiểm tra chữ ký qua JWKS, `iss`, `typ = Bearer`, `azp = calechip`, và yêu cầu `email_verified`.

## Chạy local

Cần Docker, Node 20.19+ và Keycloak của repo đang chạy ở `http://localhost:8080`.

1. **Tạo client `calechip` trên Keycloak** (một lần). Client đã có trong `keycloak/realm-dasso.json`, nhưng Keycloak đã import realm từ trước sẽ không tự nhận. Vào Admin Console → realm `dasso` → Clients → Import client, dán:

   ```json
   {
     "clientId": "calechip",
     "name": "Calechip",
     "enabled": true,
     "publicClient": true,
     "protocol": "openid-connect",
     "standardFlowEnabled": true,
     "implicitFlowEnabled": false,
     "directAccessGrantsEnabled": false,
     "rootUrl": "http://localhost:3006",
     "baseUrl": "/",
     "redirectUris": ["http://localhost:3006/*"],
     "webOrigins": ["+"],
     "attributes": { "pkce.code.challenge.method": "S256", "post.logout.redirect.uris": "+" }
   }
   ```

2. **Chạy Supabase** (từ thư mục `calechip/`, nơi chứa `supabase/`):

   ```bash
   cd calechip
   npx supabase start     # lần đầu tải image, mất vài phút; tự chạy migration và 2 Edge Function
   npx supabase status    # in ra các URL và key
   ```

3. **Chạy web**:

   ```bash
   cd calechip/web
   npm install
   npm run dev            # http://localhost:3006
   ```

   Không cần `.env`: giá trị mặc định trong [web/src/app.config.ts](web/src/app.config.ts) đã khớp với Keycloak và Supabase local (Publishable key của stack local là cố định). Chỉ tạo `.env` từ `.env.example` khi muốn đổi.

Dừng Supabase: `npx supabase stop` (thêm `--no-backup` để xóa dữ liệu). Sau khi sửa migration: `npx supabase db reset`. Sau khi sửa `config.toml` hoặc template mail: `stop` rồi `start` lại.

Edge Function có sẵn giá trị mặc định khớp với Keycloak local của repo. Chỉ cần tạo `supabase/functions/.env` (theo [.env.example](supabase/functions/.env.example)) khi muốn đổi.

## Kịch bản test

1. **SSO**: bấm "Đăng nhập bằng DaSSO", đăng nhập `testuser` / `Test@123`. Bấm "Gọi Edge Function bằng Keycloak token": kết quả có `authSource: "keycloak"`, và bảng `profiles` (Studio `:54323`) có dòng mới với `auth_user_id` rỗng.
2. **SSO chéo**: bấm "Mở App A": đã đăng nhập sẵn. Đăng xuất ở một app thì app kia mất phiên sau khi reload.
3. **Tài khoản nội bộ**: tab "Đăng ký Email (OTP)" → lấy mã 6 số ở `http://127.0.0.1:54324` → vào màn tài khoản nội bộ. "Test Edge Function" trả `authSource: "local"`.
4. **Liên kết Keycloak**: bấm "Tích hợp đăng nhập Keycloak SSO": user xuất hiện trong Keycloak. Realm chưa cấu hình SMTP thì mail đặt mật khẩu không gửi được; khi đó đặt mật khẩu trong Admin Console (Users → Credentials), rồi bấm lại hoặc bấm "Test Edge Function" để thấy "đã liên kết". Đăng nhập SSO bằng email đó dùng lại đúng dòng profile.
5. **RLS** (thay `$PK` bằng Publishable key, `$T` bằng JWT ở ô "JWT Access Token"):

   ```bash
   curl "http://127.0.0.1:54321/rest/v1/profiles?select=*" -H "apikey: $PK"                                # không có dòng nào / bị từ chối
   curl "http://127.0.0.1:54321/rest/v1/profiles?select=*" -H "apikey: $PK" -H "Authorization: Bearer $T"  # đúng một dòng
   ```

6. **Token sai phải bị từ chối** (`$KC` là access token Keycloak, lấy ở tab Network của DevTools):

   ```bash
   curl http://127.0.0.1:54321/functions/v1/me                                    # 401 unauthorized
   curl http://127.0.0.1:54321/functions/v1/me -H "Authorization: Bearer ${KC}x"  # 401 invalid_token
   ```

   Token lấy từ app khác (ví dụ App A, `azp = app-a`) và `id_token` cũng phải trả 401 `invalid_token`. Token Keycloak gửi vào `keycloak-account` trả 403.

## Khác với app A / B

- Phiên tài khoản nội bộ còn sau khi reload trang (supabase-js lưu session trong `localStorage`).
- Không có ô "Mã OTP test": Supabase Auth không trả OTP về trình duyệt, mã nằm trong hộp thư test.
- Chỉ đăng nhập nội bộ bằng email, không có username.
