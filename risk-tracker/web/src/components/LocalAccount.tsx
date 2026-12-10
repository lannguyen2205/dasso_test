import { useMemo, useState } from "react";
import { api, bearerFetcher, errorMessage, type AuthResult } from "../api";
import { appConfig } from "../app.config";
import { CardHeader, Details, Message, ProfileApiTest, SessionActions, type Notice } from "./ui";

/** Logged in with a local account (email + password): the session is the backend's own JWT. */
export default function LocalAccount({ session, onLogout }: { session: AuthResult; onLogout: () => void }) {
  const { user, tokens } = session;
  const fetcher = useMemo(() => bearerFetcher(tokens.accessToken), [tokens.accessToken]);

  const [linkedSso, setLinkedSso] = useState(user.linkedSso);
  const [linking, setLinking] = useState(false);
  const [linkNotice, setLinkNotice] = useState<Notice | null>(null);

  // Asks the backend to create a Keycloak user for this account (Keycloak Admin API) and to
  // email a set-password link. Once the password is set, the same person can log in through SSO.
  async function linkKeycloak() {
    setLinking(true);
    setLinkNotice(null);
    try {
      const result = await api.linkKeycloak(fetcher);
      if (result.linkedSso) {
        setLinkedSso(true);
        return;
      }
      const subject = result.created
        ? `Đã tạo user Keycloak cho ${result.email}`
        : `User Keycloak ${result.email} đã tồn tại`;
      setLinkNotice(
        result.passwordEmailSent
          ? { type: "success", text: `✓ ${subject}. Đã gửi mail đặt mật khẩu, vui lòng kiểm tra hộp thư.` }
          : { type: "error", text: `${subject}, nhưng chưa gửi được mail đặt mật khẩu: ${result.passwordEmailError}` },
      );
    } catch (err) {
      setLinkNotice({ type: "error", text: errorMessage(err) });
    } finally {
      setLinking(false);
    }
  }

  return (
    <main className="card">
      <CardHeader badge={`${appConfig.name} - Tài khoản nội bộ`} status="Đã xác thực Email" />

      <div>
        <h1>Xin chào, {user.displayName ?? user.email}!</h1>
        <p className="muted mono">{user.email}</p>
      </div>

      <Details
        rows={[
          ["ID", user.id],
          ["Email", user.email],
          ["Roles", user.roles.length > 0 ? user.roles.join(", ") : "none"],
        ]}
      />

      <div className="token-box">
        <div className="row-between">
          <strong>JWT Access Token</strong>
          <button type="button" className="link" onClick={() => void navigator.clipboard.writeText(tokens.accessToken)}>
            Sao chép Token
          </button>
        </div>
        <code>{tokens.accessToken}</code>
      </div>

      <ProfileApiTest fetcher={fetcher} />

      <div className="section stack-sm">
        {linkedSso ? (
          <Message notice={{ type: "success", text: "✓ Tài khoản đã liên kết Keycloak SSO" }} />
        ) : (
          <>
            <button type="button" className="accent-soft" disabled={linking} onClick={() => void linkKeycloak()}>
              🔑 {linking ? "Đang tạo user Keycloak…" : "Tích hợp đăng nhập Keycloak SSO"}
            </button>
            {linkNotice && <Message notice={linkNotice} />}
          </>
        )}
      </div>

      <SessionActions logoutLabel="Đăng xuất" onLogout={onLogout} />
    </main>
  );
}
