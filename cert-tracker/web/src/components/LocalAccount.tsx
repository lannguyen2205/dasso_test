import { useMemo, useState } from "react";
import { api, bearerFetcher, errorMessage, type AuthResult } from "@/api";
import { appConfig } from "@/app.config";
import {
  Card,
  CardHeader,
  Details,
  Greeting,
  Message,
  ProfileApiTest,
  SessionActions,
  StatusPill,
  type Notice,
} from "./ui";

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
    <Card>
      <CardHeader badge={`${appConfig.name} - Tài khoản nội bộ`} right={<StatusPill>Đã xác thực Email</StatusPill>} />

      <Greeting name={user.displayName ?? user.email} email={user.email} />

      <Details
        rows={[
          ["ID", user.id],
          ["Email", user.email],
          ["Roles", user.roles.length > 0 ? user.roles.join(", ") : "none"],
        ]}
      />

      <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">JWT Access Token</span>
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(tokens.accessToken)}
            className={`text-xs hover:underline font-medium ${appConfig.accent.text}`}
          >
            Sao chép Token
          </button>
        </div>
        <p className="font-mono text-xs text-zinc-500 break-all line-clamp-2">{tokens.accessToken}</p>
      </div>

      <ProfileApiTest fetcher={fetcher} />

      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
        {linkedSso ? (
          <p className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2 text-center text-xs font-medium text-emerald-600 dark:text-emerald-400">
            ✓ Tài khoản đã liên kết Keycloak SSO
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void linkKeycloak()}
              disabled={linking}
              className={`w-full flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold transition-all disabled:opacity-50 ${appConfig.accent.outline}`}
            >
              <span className="text-base">🔑</span>
              <span>{linking ? "Đang tạo user Keycloak…" : "Tích hợp đăng nhập Keycloak SSO"}</span>
            </button>
            {linkNotice && <Message notice={linkNotice} />}
          </>
        )}
      </div>

      <SessionActions logoutLabel="Đăng xuất" onLogout={onLogout} />
    </Card>
  );
}
