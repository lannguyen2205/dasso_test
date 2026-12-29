# simap_test — FE + BE trong một folder

Stack đầy đủ cho Simap (Next.js 16 + NestJS), tách biệt data thường / SSO.

| Phần | Path | Port |
| :--- | :--- | :--- |
| **Web** (Next.js App Router) | `simap_test/` (root) | **3011** |
| **API** (NestJS) | `simap_test/server/` | **4003** |
| Schema DB riêng | `server_simap` | — |
| Keycloak client (SSO chung) | `simap` (frontend), `simap-backend` (server) | realm `dasso` |

- **Đăng nhập / đăng ký thường** → chỉ `server/` (schema `server_simap`)
- **SSO Keycloak** → data dùng chung realm `dasso`

Hướng dẫn tích hợp: **[INTEGRATION.md](./INTEGRATION.md)**.

## Cấu trúc

```
simap_test/
├── server/                 # NestJS API (ex server-simap)
│   ├── src/
│   ├── .env.example
│   └── package.json
├── src/                    # Next.js App Router
│   ├── app/
│   │   ├── page.tsx        # login
│   │   └── register/       # đăng ký riêng Simap
│   ├── components/
│   └── lib/
├── public/silent-check-sso.html
├── package.json            # scripts web + dev:server
└── README.md
```

## Chạy

```bash
# 1) API (schema server_simap)
cd dasso_test/simap_test
cp server/.env.example server/.env   # hoặc dùng .env đã có
npm run dev:server                   # http://localhost:4003

# 2) Web (terminal khác)
npm install
npm run dev                          # http://localhost:3011
```

Mở:

- http://localhost:3011 — đăng nhập Simap + SSO
- http://localhost:3011/register — đăng ký riêng (không ghi Keycloak)

Tài khoản seed API: `testuser@example.com` / `Test@123` (trong `server_simap`).

| App | Path | Port |
| :--- | :--- | :--- |
| Simap ngoài monorepo | `D:\demo\simap_test` | **3010** |
| Mẫu trong monorepo | `D:\demo\dasso_test\simap_test` | **3011** |
