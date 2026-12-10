import { useAuth } from "@dassoauth/auth/react";
import { useState } from "react";
import type { AuthResult } from "./api";
import LocalAccount from "./components/LocalAccount";
import LoginPanel from "./components/LoginPanel";
import SsoAccount from "./components/SsoAccount";

// Risk Tracker has two ways to log in, like App A / App B:
//  - a local account (email + password) owned by the backend, which answers with its own JWT;
//  - Keycloak SSO through @dassoauth/auth, where the browser holds a Keycloak access token.
// The backend accepts both kinds of token.
export default function App() {
  const { status, user: ssoUser } = useAuth();
  // Kept in memory only, like App A / App B: reloading the page ends the local session.
  const [localSession, setLocalSession] = useState<AuthResult | null>(null);

  if (status === "loading") {
    return (
      <main className="card center">
        <div className="spinner" />
        <p className="muted">Đang khởi tạo Keycloak SSO…</p>
      </main>
    );
  }
  if (ssoUser) return <SsoAccount user={ssoUser} />;
  if (localSession) return <LocalAccount session={localSession} onLogout={() => setLocalSession(null)} />;
  return <LoginPanel onLogin={setLocalSession} />;
}
