import { RequireAuth, useAuth } from "@dassoauth/auth/react";
import { useState } from "react";
import { appConfig } from "./app.config";

function formatExpiry(exp: unknown): string {
  return typeof exp === "number" ? new Date(exp * 1000).toLocaleTimeString("vi-VN") : "N/A";
}

function Header({ note }: { note: string }) {
  return (
    <header className="card-header">
      <span className="badge">{appConfig.name} - Keycloak SSO</span>
      <span className="note">{note}</span>
    </header>
  );
}

function TokenCheck() {
  const { getToken } = useAuth();
  const [result, setResult] = useState<string | null>(null);

  // getToken() refreshes the access token first when it is about to expire, so this is
  // what an API call would send.
  async function check() {
    const token = await getToken();
    setResult(token ? `${token.slice(0, 16)}…${token.slice(-8)}` : "Phiên đăng nhập đã hết hạn");
  }

  return (
    <div className="token-check">
      <button type="button" className="secondary" onClick={() => void check()}>
        Lấy access token (getToken)
      </button>
      {result && <code>{result}</code>}
    </div>
  );
}

export default function App() {
  const { status, user, error, login, logout, retry } = useAuth();

  if (status === "loading") {
    return (
      <main className="card center">
        <div className="spinner" />
        <p className="muted">Đang khởi tạo Keycloak SSO…</p>
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="card">
        <Header note={`Server: ${appConfig.keycloak.url}`} />
        <div className="alert">
          <strong>Chưa kết nối được Keycloak Server</strong>
          <code>{error?.message}</code>
        </div>
        <button type="button" className="secondary" onClick={retry}>
          Thử lại
        </button>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="card">
        <Header note={`Realm: ${appConfig.keycloak.realm}`} />
        <div className="center">
          <h1>Đăng nhập bằng Keycloak SSO</h1>
          <p className="muted">
            App C (React + Vite) dùng chung package <code>@dassoauth/auth</code> với App A và App B (Next.js).
          </p>
          <button type="button" className="primary" onClick={() => void login()}>
            Đăng nhập với Keycloak
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="card">
      <Header note="Đã đăng nhập qua SSO" />

      <div>
        <h1>Xin chào, {user.displayName ?? user.username ?? user.id}!</h1>
        <p className="muted mono">{user.email ?? "(token không có claim email)"}</p>
      </div>

      <dl className="details">
        <div>
          <dt>Session ID</dt>
          <dd>{user.sid ?? "N/A"}</dd>
        </div>
        <div>
          <dt>Realm roles</dt>
          <dd>{user.roles.length > 0 ? user.roles.join(", ") : "none"}</dd>
        </div>
        <div>
          <dt>Client roles ({appConfig.keycloak.clientId})</dt>
          <dd>{user.clientRoles.length > 0 ? user.clientRoles.join(", ") : "none"}</dd>
        </div>
        <div>
          <dt>Token hết hạn lúc</dt>
          <dd>{formatExpiry(user.claims.exp)}</dd>
        </div>
      </dl>

      <TokenCheck />

      <RequireAuth roles={["admin"]} forbidden={<p className="muted">Khu vực admin: tài khoản này không có role admin.</p>}>
        <p className="admin">Khu vực admin: chỉ hiển thị với role admin.</p>
      </RequireAuth>

      <div className="actions">
        {appConfig.otherApps.map((app) => (
          <a key={app.url} className="secondary" href={app.url} target="_blank" rel="noreferrer">
            Mở {app.name} ↗
          </a>
        ))}
        <button type="button" className="danger" onClick={() => void logout()}>
          Đăng xuất SSO
        </button>
      </div>
    </main>
  );
}
