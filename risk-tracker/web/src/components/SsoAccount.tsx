import type { AuthUser } from "@dassoauth/auth";
import { useAuth } from "@dassoauth/auth/react";
import { appConfig } from "../app.config";
import { CardHeader, Details, ProfileApiTest, SessionActions } from "./ui";

/** Logged in through Keycloak SSO: the session is a Keycloak access token held by @dassoauth/auth. */
export default function SsoAccount({ user }: { user: AuthUser }) {
  const auth = useAuth();

  return (
    <main className="card">
      <CardHeader badge={`${appConfig.name} - Keycloak SSO`} status="Đã đăng nhập qua SSO" />

      <div>
        <h1>Xin chào, {user.displayName ?? user.username ?? user.id}!</h1>
        <p className="muted mono">{user.email ?? "(token không có claim email)"}</p>
      </div>

      <Details
        rows={[
          ["Session ID", user.sid ?? "N/A"],
          ["Realm roles", user.roles.length > 0 ? user.roles.join(", ") : "none"],
          [`Client roles (${appConfig.keycloak.clientId})`, user.clientRoles.length > 0 ? user.clientRoles.join(", ") : "none"],
          ["Realm", appConfig.keycloak.realm],
        ]}
      />

      {/* auth.fetch sends the Keycloak access token (refreshed when about to expire). The
          backend verifies it against the realm's keys and answers with the local account it
          created or linked for this Keycloak user. */}
      <ProfileApiTest fetcher={auth.fetch} />

      <SessionActions logoutLabel="Đăng xuất SSO" onLogout={() => void auth.logout()} />
    </main>
  );
}
