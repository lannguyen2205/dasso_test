# Risk Tracker (mock app)

Mock app để test việc tích hợp Keycloak (DaSSO) vào một app có sẵn hệ thống tài khoản riêng, trên
stack Java. Giao diện và luồng đăng nhập giống App A / App B.

| Thành phần | Công nghệ | Port |
| :-- | :-- | :-- |
| [`server/`](server/) | Java 21, Spring Boot 4 (Web MVC, Security, Data JPA, Flyway) | 4003 |
| Database | PostgreSQL 16 | 5433 (trong Docker: 5432) |
| [`web/`](web/) | React 19 + TypeScript + Vite, package `@dassoauth/auth` | 3005 |

App có hai cách đăng nhập:

- **Tài khoản nội bộ**: đăng ký bằng email + OTP, đăng nhập bằng email + mật khẩu. Backend lưu user
  trong PostgreSQL và tự cấp JWT (HS256).
- **Keycloak SSO**: web đăng nhập qua `@dassoauth/auth` (client `risk-tracker`, PKCE) và gửi access
  token của Keycloak lên backend.

Backend nhận cả hai loại token trên cùng một API.

## Chạy app

Cần Docker. Keycloak local của repo phải đang chạy ở `http://localhost:8080` (xem README gốc).

```bash
docker compose up -d --build risk-tracker-web risk-tracker-server
```

Lệnh này chạy cả `risk-tracker-db`. Mở <http://localhost:3005>.

Chạy không dùng Docker (cần JDK 21 và Node 20+):

```bash
docker compose up -d risk-tracker-db               # chỉ database
cd risk-tracker/server && ./mvnw spring-boot:run   # http://localhost:4003
cd risk-tracker/web && npm install && npm run dev  # http://localhost:3005
```

Tài khoản test có sẵn:

| Loại | Đăng nhập |
| :-- | :-- |
| Nội bộ | `testuser@example.com` / `Test@123` (role `user`, `admin`) |
| Keycloak | `testuser` / `Test@123` (cùng email `testuser@example.com`) |

## Cấu hình Keycloak

Realm cần client `risk-tracker`: public client, Standard flow, PKCE `S256`, redirect URI
`http://localhost:3005/*`, Web origins `+`. Client này đã có trong
[`keycloak/realm-dasso.json`](../keycloak/realm-dasso.json). Với một Keycloak đã import realm từ
trước, tạo client bằng tay trong Admin Console theo đúng các giá trị trên.

Nút **Tích hợp đăng nhập Keycloak SSO** cần thêm:

- Service account của client `risk-tracker-backend` có role `manage-users` và `view-users` của client
  `realm-management` (Clients → `risk-tracker-backend` → Service accounts roles).
- Realm đã cấu hình SMTP để Keycloak gửi mail đặt mật khẩu.

## Kịch bản test

1. **Đăng nhập nội bộ**: đăng nhập `testuser@example.com`, bấm **Test API Protected**. Kết quả có
   `"authSource": "local"`.
2. **Đăng ký**: tab **Đăng ký Email (OTP)**. Backend không gửi mail thật; mã OTP hiện ngay trên màn
   hình và trong log của server.
3. **Đăng nhập SSO**: đăng xuất, bấm **Đăng nhập bằng DaSSO**, đăng nhập `testuser`. Bấm **Test API
   Protected**: backend xác thực token Keycloak và trả `"authSource": "keycloak"` cùng tài khoản nội
   bộ `testuser@example.com` đã được liên kết (`linkedSso: true`, `keycloakUserId` có giá trị).
4. **SSO giữa các app**: đang đăng nhập SSO, bấm **Mở App A**: App A nhận phiên mà không hỏi mật
   khẩu. Đăng xuất SSO ở một app thì app còn lại cũng mất phiên sau khi reload.
5. **Token của app khác bị từ chối**: gọi `GET /api/v1/auth/me` bằng access token lấy từ App A/B/C,
   backend trả 401 `The azp claim is not valid`.

## Keycloak được tích hợp ở đâu

**Web** (giống App C):

- [`web/src/main.tsx`](web/src/main.tsx): bọc app bằng `<AuthProvider>`.
- [`web/src/App.tsx`](web/src/App.tsx): chọn màn hình theo `useAuth()`.
- [`web/src/components/SsoAccount.tsx`](web/src/components/SsoAccount.tsx): gọi backend bằng
  `auth.fetch`, hàm này tự gắn `Authorization: Bearer <token Keycloak>`.
- [`web/public/silent-check-sso.html`](web/public/silent-check-sso.html): trang cho iframe kiểm tra
  phiên SSO.

**Backend**:

- [`SecurityConfig`](server/src/main/java/com/dasso/risktracker/config/SecurityConfig.java): chọn
  cách kiểm tra token theo claim `iss`. Token Keycloak được kiểm tra chữ ký bằng JWKS của realm,
  kiểm tra `iss`, hạn dùng, và `azp` phải là `risk-tracker`.
- [`KeycloakUserLinker`](server/src/main/java/com/dasso/risktracker/keycloak/KeycloakUserLinker.java):
  ánh xạ user Keycloak sang bảng `users`. Lần đăng nhập SSO đầu tiên, backend tìm theo
  `keycloak_user_id`, rồi theo email, không có thì tạo tài khoản mới (không có mật khẩu nội bộ).
  Token phải có `email_verified: true`.
- [`KeycloakAdminClient`](server/src/main/java/com/dasso/risktracker/keycloak/KeycloakAdminClient.java)
  và [`KeycloakLinkService`](server/src/main/java/com/dasso/risktracker/keycloak/KeycloakLinkService.java):
  tạo user Keycloak từ tài khoản nội bộ qua Admin REST API và gửi mail đặt mật khẩu.

Role của một phiên SSO lấy từ token Keycloak (realm role và role trên client `risk-tracker`), không
lấy từ cột `roles` của tài khoản nội bộ.

## API

Mọi response có dạng `{ success, code, data }` hoặc `{ success: false, error: { code, message, details } }`.

| Method | Path | Token | Mô tả |
| :-- | :-- | :-- | :-- |
| GET | `/health` | không | Kiểm tra server |
| POST | `/api/v1/auth/register` | không | Đăng ký, tạo OTP |
| POST | `/api/v1/auth/verify-email` | không | Xác thực OTP, trả token |
| POST | `/api/v1/auth/resend-verification` | không | Tạo OTP mới |
| POST | `/api/v1/auth/login` | không | Đăng nhập nội bộ, trả token |
| GET | `/api/v1/auth/me` | nội bộ hoặc Keycloak | Tài khoản và thông tin token |
| POST | `/api/v1/auth/keycloak-account` | nội bộ | Tạo user Keycloak, gửi mail đặt mật khẩu |

## Biến môi trường

Backend (giá trị mặc định dùng cho chạy local, xem
[`application.yml`](server/src/main/resources/application.yml)):

| Biến | Mặc định | Ý nghĩa |
| :-- | :-- | :-- |
| `PORT` | `4003` | Port của server |
| `DATABASE_URL`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` | `jdbc:postgresql://localhost:5433/risk_tracker`, `risk_tracker`, `risk_tracker` | Kết nối PostgreSQL |
| `CLIENT_ORIGIN` | `http://localhost:3005` | Origin của web (CORS, redirect sau khi đặt mật khẩu) |
| `JWT_SECRET` | giá trị dev | Khóa ký token nội bộ, tối thiểu 32 byte |
| `KEYCLOAK_ISSUER_URI` | `http://localhost:8080/realms/dasso` | Phải trùng claim `iss` của token |
| `KEYCLOAK_JWK_SET_URI` | `<issuer>/protocol/openid-connect/certs` | Nơi server tải public key của realm |
| `KEYCLOAK_CLIENT_ID` | `risk-tracker` | Giá trị `azp` được chấp nhận |
| `KEYCLOAK_ADMIN_URL` | `http://localhost:8080` | Keycloak cho Admin API |
| `KEYCLOAK_ADMIN_CLIENT_ID`, `KEYCLOAK_ADMIN_CLIENT_SECRET` | `risk-tracker-backend`, rỗng | Client riêng của backend (service account) gọi Admin API |
| `MOCK_OTP_IN_RESPONSE` | `true` | Trả OTP trong response và ghi ra log |
| `SEED_TEST_USER` | `true` | Tạo tài khoản `testuser@example.com` khi khởi động |

Web: xem [`web/.env.example`](web/.env.example).

## Giới hạn của bản mock

- Không gửi mail OTP. Khi tắt `MOCK_OTP_IN_RESPONSE` thì không có cách nào nhận mã.
- Token nội bộ hết hạn sau 1 giờ, không có refresh token. Web chỉ giữ token trong bộ nhớ nên reload
  trang là mất phiên nội bộ (phiên SSO vẫn còn).
- User Keycloak được tạo chỉ có email và first name. Sau khi đặt mật khẩu qua link trong mail,
  Keycloak hỏi thêm last name rồi mới đưa về app.

## Link trong mail đặt mật khẩu

Server chạy trong Docker gọi Keycloak qua `http://keycloak:8080`. Keycloak dựng link trong mail
theo URL public của nó, khai báo bằng `KC_HOSTNAME` trong [`docker-compose.yml`](../docker-compose.yml)
(mặc định `http://localhost:8080`). Thiếu biến này, Keycloak lấy host của request đến và mail sẽ
chứa link `http://keycloak:8080/...` không mở được từ trình duyệt.

## Test

```bash
cd risk-tracker/server && ./mvnw test
```
