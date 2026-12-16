import type { AuthUser } from "@dassoauth/auth";
import { RequireAuth, useAuth } from "@dassoauth/auth/react";
import { appConfig } from "@/app.config";
import { Card, CardHeader, Details, Greeting, ProfileApiTest, SessionActions, StatusPill } from "./ui";

function formatExpiry(exp: unknown): string {
  return typeof exp === "number" ? new Date(exp * 1000).toLocaleTimeString("vi-VN") : "N/A";
}

/** Logged in through Keycloak SSO: the session is a Keycloak access token held by @dassoauth/auth. */
export default function SsoAccount({ user }: { user: AuthUser }) {
  const auth = useAuth();

  return (
    <Card>
      <CardHeader badge={`${appConfig.name} - Keycloak SSO`} right={<StatusPill pulse>Đã đăng nhập qua SSO</StatusPill>} />

      <Greeting
        name={user.displayName ?? user.username ?? user.id}
        email={user.email ?? "(token không có claim email)"}
      />

      <Details
        rows={[
          ["Session ID", user.sid ?? "N/A"],
          ["Realm roles", user.roles.length > 0 ? user.roles.join(", ") : "none"],
          [`Client roles (${appConfig.keycloak.clientId})`, user.clientRoles.length > 0 ? user.clientRoles.join(", ") : "none"],
          ["Realm", appConfig.keycloak.realm],
          ["Token hết hạn lúc", formatExpiry(user.claims.exp)],
        ]}
      />

      {/* auth.fetch sends the Keycloak access token (refreshed when about to expire). The Rust
          backend verifies it against the realm's keys and answers with the local account it
          created or linked for this Keycloak user. */}
      <ProfileApiTest fetcher={auth.fetch} />

      <RequireAuth
        roles={["admin"]}
        forbidden={<p className="text-xs text-zinc-500">Khu vực admin: tài khoản này không có role admin.</p>}
      >
        <p className={`rounded-lg border p-3 text-xs ${appConfig.accent.soft}`}>Khu vực admin: chỉ hiển thị với role admin.</p>
      </RequireAuth>

      <SessionActions logoutLabel="Đăng xuất SSO" onLogout={() => void auth.logout()} />
    </Card>
  );
}
