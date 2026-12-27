"use client";

import { useAuth } from "@dassoauth/auth/react";
import { useState } from "react";
import type { AuthResult } from "@/api";
import LocalAccount from "./LocalAccount";
import LoginPanel from "./LoginPanel";
import SsoAccount from "./SsoAccount";

// Cert Tracker has two ways to log in, like App A / App B:
//  - a local account (email + password) owned by the Rust backend, which answers with its own JWT;
//  - Keycloak SSO through @dassoauth/auth, where the browser holds a Keycloak access token.
// The backend accepts both kinds of token.
export default function AuthPanel() {
  const { status, user: ssoUser } = useAuth();
  // Kept in memory only, like App A / App B: reloading the page ends the local session.
  const [localSession, setLocalSession] = useState<AuthResult | null>(null);

  if (status === "loading") {
    return (
      <div className="flex flex-col items-center gap-3 text-sm text-zinc-500">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-violet-600" />
        Đang khởi tạo Keycloak SSO…
      </div>
    );
  }
  if (ssoUser) return <SsoAccount user={ssoUser} />;
  if (localSession) return <LocalAccount session={localSession} onLogout={() => setLocalSession(null)} />;
  return <LoginPanel onLogin={setLocalSession} />;
}
