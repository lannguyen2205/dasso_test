# Tích hợp Simap — FE + BE trong `simap_test/`

Folder này gồm **web (Next.js)** và **`server/` (NestJS)**.

## Phân tách data

| Luồng | Nơi lưu | Ghi chú |
| :--- | :--- | :--- |
| Đăng ký / đăng nhập thường | `simap_test/server` → schema **`server_simap`** | Không dùng Keycloak DB, không dùng `server_a`/`server_b` |
| SSO Keycloak | Realm `dasso`, client `simap-test` | Data dùng chung với app khác |

## Chạy local

```bash
cd simap_test
npm run dev:server    # Nest :4003
npm run dev           # Next :3011
```

## FE gọi API riêng

`src/app.config.ts`:

```ts
serverUrl:
  process.env.NEXT_PUBLIC_SERVER_SIMAP_URL ??
  process.env.NEXT_PUBLIC_SERVER_URL ??
  'http://localhost:4003',
```

Đăng ký: trang `/register` → `POST {serverUrl}/api/v1/auth/register`.

## Keycloak (chỉ SSO)

Public client `simap-test`, redirect `http://localhost:3010/*` và `http://localhost:3011/*`.

```bash
powershell -File .\scripts\create-keycloak-client.ps1
```

Chi tiết package SSO: `packages/auth/README.md`.
