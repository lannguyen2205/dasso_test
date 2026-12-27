# @dassoauth/auth

Tích hợp Keycloak (OIDC, Authorization Code + PKCE) dùng chung cho các front-end React và Next.js.
App chỉ cần khai báo 3 giá trị `url`, `realm`, `clientId`; việc khởi tạo, SSO, refresh token và map
thông tin user do package xử lý.

- `@dassoauth/auth`: core không phụ thuộc framework.
- `@dassoauth/auth/react`: `AuthProvider`, `useAuth()`, `RequireAuth`.

Package chạy phía trình duyệt. Trong Next.js, Server Component và middleware không đọc được phiên
đăng nhập này.

## Điều kiện phía Keycloak

Mỗi app cần một client riêng trong realm:

| Setting | Giá trị |
| :-- | :-- |
| Client authentication | Off (public client) |
| Standard flow | On |
| Direct access grants | Off |
| PKCE method | `S256` |
| Valid redirect URIs | Origin của app ở từng môi trường, ví dụ `http://localhost:3001/*` |
| Web origins | `+` |
| Valid post logout redirect URIs | `+` |

Mẫu có sẵn: client `app-a`, `app-b`, `app-c` trong [`keycloak/realm-dasso.json`](../../keycloak/realm-dasso.json).

## Cài đặt

```bash
npm install @dassoauth/auth
npx dasso-auth init        # copy silent-check-sso.html vào public/
```

`silent-check-sso.html` phải được phục vụ từ chính origin của app. Keycloak tải trang này trong
iframe ẩn để nhận biết phiên SSO đã có sẵn.

## Sử dụng

Bọc app bằng `AuthProvider`.

Next.js (App Router), trong `app/layout.tsx`:

```tsx
import { AuthProvider } from "@dassoauth/auth/react";

const keycloak = {
  url: process.env.NEXT_PUBLIC_KEYCLOAK_URL!,
  realm: process.env.NEXT_PUBLIC_KEYCLOAK_REALM!,
  clientId: process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID!,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <body>
        <AuthProvider config={keycloak}>{children}</AuthProvider>
      </body>
    </html>
  );
}
```

React + Vite, trong `src/main.tsx`:

```tsx
import { AuthProvider } from "@dassoauth/auth/react";

const keycloak = {
  url: import.meta.env.VITE_KEYCLOAK_URL,
  realm: import.meta.env.VITE_KEYCLOAK_REALM,
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID,
};

createRoot(document.getElementById("root")!).render(
  <AuthProvider config={keycloak}>
    <App />
  </AuthProvider>,
);
```

Trong component (với Next.js cần `"use client"`):

```tsx
import { RequireAuth, useAuth } from "@dassoauth/auth/react";

function Profile() {
  const { status, user, login, logout, fetch } = useAuth();

  if (status === "loading") return <p>Đang tải…</p>;
  if (!user) return <button onClick={() => void login()}>Đăng nhập</button>;

  // fetch() tự gắn Authorization: Bearer <token> và refresh token khi sắp hết hạn
  const loadOrders = () => fetch("https://api.example.com/orders");

  return (
    <>
      <p>Xin chào {user.displayName}</p>
      <RequireAuth roles={["admin"]} forbidden={<p>Không có quyền</p>}>
        <AdminPanel />
      </RequireAuth>
      <button onClick={() => void logout()}>Đăng xuất</button>
    </>
  );
}
```

## API

### `useAuth()`

| Trường | Mô tả |
| :-- | :-- |
| `status` | `"loading"`, `"anonymous"`, `"authenticated"` hoặc `"error"` |
| `user` | `AuthUser` hoặc `null` |
| `error` | Lỗi khi không khởi tạo được Keycloak (`status === "error"`) |
| `login(options?)` | Chuyển sang trang đăng nhập Keycloak; mặc định quay lại đúng URL hiện tại |
| `logout(options?)` | Kết thúc phiên SSO (đăng xuất khỏi mọi app) |
| `getToken()` | Access token còn hạn, tự refresh khi cần; `null` nếu phiên đã hết |
| `fetch(input, init?)` | `fetch` có gắn sẵn Bearer token |
| `hasRole(role)` | Kiểm tra realm role hoặc role trên client của app |
| `retry()` | Khởi tạo lại sau khi lỗi |
| `token` | Token tại lần render gần nhất; khi gọi API hãy dùng `getToken()` hoặc `fetch()` |

### `AuthUser`

| Trường | Claim nguồn |
| :-- | :-- |
| `id` | `sub` |
| `email`, `emailVerified` | `email`, `email_verified` |
| `username` | `preferred_username` |
| `displayName` | `name`, nếu thiếu thì `preferred_username`, rồi `email` |
| `roles` | `realm_access.roles`, đã bỏ role mặc định của Keycloak |
| `clientRoles` | `resource_access[clientId].roles` |
| `sid` | `sid` |
| `claims` | Toàn bộ claim của access token |

Claim nào token không có thì trường tương ứng là `undefined`.

### `<RequireAuth>`

| Prop | Mô tả |
| :-- | :-- |
| `roles` | Yêu cầu có ít nhất một trong các role |
| `loading` | Hiển thị khi đang khởi tạo |
| `fallback` | Hiển thị khi chưa đăng nhập |
| `forbidden` | Hiển thị khi đã đăng nhập nhưng thiếu role |
| `redirectToLogin` | Tự chuyển sang trang đăng nhập thay vì hiển thị `fallback` |

### `AuthConfig`

| Trường | Mặc định | Mô tả |
| :-- | :-- | :-- |
| `url`, `realm`, `clientId` | bắt buộc | Thông tin Keycloak client |
| `silentCheckSsoPath` | `"/silent-check-sso.html"` | Đặt `false` để tắt kiểm tra SSO ngầm |
| `minTokenValidity` | `30` | Refresh token khi còn hạn dưới số giây này |

### Core (không dùng React)

```ts
import { createAuthClient } from "@dassoauth/auth";

const auth = createAuthClient({ url, realm, clientId });
auth.subscribe(() => console.log(auth.getState()));
await auth.init();
```

## Phát triển

```bash
npm install
npm test            # unit test (vitest)
npm run typecheck
```

Phát hành bản mới:

```bash
npm version patch   # hoặc minor, major
npm publish         # tự build dist/ trước khi đóng gói
```

Nếu npm đưa bản mới vào trạng thái chờ duyệt, duyệt nó ở mục Staged Packages trên npmjs.com.
Sau đó cập nhật từng app bằng `npm install @dassoauth/auth@latest`.
