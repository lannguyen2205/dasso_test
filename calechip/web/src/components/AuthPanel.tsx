import { RequireAuth, useAuth } from "@dassoauth/auth/react";
import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState, type SubmitEvent, type ReactNode } from "react";
import {
  ApiError,
  callFunction,
  errorMessage,
  fetchProfile,
  functionHeaders,
  functionsUrl,
  login,
  logout,
  register,
  resendVerification,
  verifyEmail,
  type ServerUser,
} from "../api";
import { appConfig } from "../app.config";
import { supabase } from "../supabase";

type Message = { type: "success" | "error"; text: string };

const input = `w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 focus:outline-none focus:ring-2 ${appConfig.accent.ring}`;
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1";
const primaryButton = `w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${appConfig.accent.button} disabled:opacity-50`;
const secondaryButton =
  "w-full rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700/60 transition-colors disabled:opacity-50";
const linkButton =
  "flex-1 text-center rounded-lg border border-zinc-300 px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 transition-colors";
const dangerButton =
  "flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors";

function formatExpiry(exp: unknown): string {
  return typeof exp === "number" ? new Date(exp * 1000).toLocaleTimeString("vi-VN") : "N/A";
}

// ---------- Small building blocks ----------

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 space-y-6">
      {children}
    </div>
  );
}

function CardHeader({ badge, right }: { badge: string; right: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
      <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${appConfig.accent.badge}`}>
        {badge}
      </span>
      {right}
    </div>
  );
}

function StatusPill({ children, pulse }: { children: ReactNode; pulse?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
      <span className={`h-1.5 w-1.5 rounded-full bg-emerald-500 ${pulse ? "animate-pulse" : ""}`} />
      {children}
    </span>
  );
}

/** Key/value box. Rows whose value is empty are skipped. */
function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 space-y-2 text-xs font-mono dark:border-zinc-800 dark:bg-zinc-950/40">
      {rows.filter(([, value]) => value != null && value !== "").map(([key, value]) => (
        <div key={key} className="flex justify-between gap-4">
          <span className="text-zinc-500">{key}:</span>
          <span className="text-right text-zinc-800 dark:text-zinc-200 break-all">{value}</span>
        </div>
      ))}
    </div>
  );
}

function Alert({ message }: { message: Message }) {
  return (
    <div
      className={`rounded-lg p-3 text-xs ${
        message.type === "success"
          ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300"
          : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
      }`}
    >
      {message.text}
    </div>
  );
}

function OtherAppLinks() {
  return (
    <>
      {appConfig.otherApps.map((app) => (
        <a key={app.url} href={app.url} target="_blank" rel="noreferrer" className={linkButton}>
          Mở {app.name} ↗
        </a>
      ))}
    </>
  );
}

/** Calls the `me` Edge Function and prints the raw JSON response. */
function ApiTester({
  label: buttonLabel,
  getToken,
  onDone,
}: {
  label: string;
  getToken: () => Promise<string | null>;
  onDone?: () => void;
}) {
  const [output, setOutput] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    setOutput(null);
    try {
      const token = await getToken();
      if (!token) {
        setOutput("Error: phiên đăng nhập đã hết hạn");
        return;
      }
      // Raw fetch (not callFunction) so that error envelopes are printed too
      const res = await fetch(`${functionsUrl}/me`, { headers: functionHeaders(token) });
      setOutput(JSON.stringify(await res.json(), null, 2));
      onDone?.();
    } catch (err) {
      setOutput(`Error: ${errorMessage(err, "Lỗi gọi API")}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={() => void run()} disabled={loading} className={secondaryButton}>
        {loading ? "Đang gọi…" : buttonLabel}
      </button>
      {output && (
        <pre className="max-h-56 overflow-auto rounded-lg bg-zinc-900 p-3 font-mono text-[11px] text-emerald-400">
          {output}
        </pre>
      )}
    </div>
  );
}

// ---------- Main panel ----------

export default function AuthPanel() {
  // Keycloak SSO session, shared through <AuthProvider> in main.tsx
  const auth = useAuth();

  // Local account session: Supabase Auth, stored and refreshed by supabase-js (survives a reload)
  const [session, setSession] = useState<Session | null>(null);
  // The caller's row of public.profiles, read through the table API (RLS)
  const [profile, setProfile] = useState<ServerUser | null>(null);

  useEffect(() => {
    // Fires once with the stored session, then on every login / logout / token refresh
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  const reloadProfile = useCallback(async () => {
    setProfile(await fetchProfile().catch(() => null));
  }, []);
  useEffect(() => {
    if (userId) void reloadProfile();
    else setProfile(null);
  }, [userId, reloadProfile]);

  if (auth.user) return <SsoAccountView />;
  if (session) {
    return (
      <LocalAccountView
        session={session}
        profile={profile}
        onProfileChanged={() => void reloadProfile()}
        onLogout={() => void logout()}
      />
    );
  }
  return <SignInView />;
}

// VIEW 1: logged in through Keycloak SSO
function SsoAccountView() {
  const { user, logout, getToken } = useAuth();
  if (!user) return null;

  return (
    <Card>
      <CardHeader badge={`${appConfig.name} - Keycloak SSO`} right={<StatusPill pulse>Đã đăng nhập qua SSO</StatusPill>} />

      <div>
        <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
          Xin chào, {user.displayName ?? user.username ?? user.id}!
        </h2>
        <p className="text-xs text-zinc-500 font-mono mt-1">{user.email ?? "(token không có claim email)"}</p>
      </div>

      <Details
        rows={[
          ["Session ID", user.sid ?? "N/A"],
          ["Realm Roles", user.roles.length ? user.roles.join(", ") : "none"],
          [`Client Roles (${appConfig.keycloak.clientId})`, user.clientRoles.length ? user.clientRoles.join(", ") : "none"],
          ["Realm", appConfig.keycloak.realm],
          ["Token hết hạn lúc", formatExpiry(user.claims.exp)],
        ]}
      />

      {/* The point of this app: a Supabase Edge Function verifies the Keycloak access token itself */}
      <ApiTester label="🔍 Gọi Edge Function bằng Keycloak token: GET /functions/v1/me" getToken={getToken} />

      <RequireAuth
        roles={["admin"]}
        forbidden={<p className="text-xs text-zinc-500">Khu vực admin: tài khoản này không có role admin.</p>}
      >
        <p className={`rounded-lg border p-3 text-xs ${appConfig.accent.soft}`}>Khu vực admin: chỉ hiển thị với role admin.</p>
      </RequireAuth>

      <div className="flex flex-wrap gap-3">
        <OtherAppLinks />
        <button type="button" onClick={() => void logout()} className={dangerButton}>
          Đăng xuất SSO
        </button>
      </div>
    </Card>
  );
}

// VIEW 2: logged in with a local account (Supabase Auth)
function LocalAccountView({
  session,
  profile,
  onProfileChanged,
  onLogout,
}: {
  session: Session;
  /** null while loading */
  profile: ServerUser | null;
  onProfileChanged: () => void;
  onLogout: () => void;
}) {
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkMessage, setLinkMessage] = useState<Message | null>(null);

  const token = session.access_token;
  const email = profile?.email ?? session.user.email ?? "";
  const displayName = profile?.displayName ?? (session.user.user_metadata.display_name as string | undefined);

  // Create a Keycloak user from the logged-in email (the Edge Function uses the Keycloak Admin API)
  async function linkKeycloak() {
    setLinkLoading(true);
    setLinkMessage(null);
    try {
      const data = await callFunction<{
        email: string;
        created: boolean;
        isLinkedSSO: boolean;
        passwordEmailSent: boolean;
        passwordEmailError: string | null;
      }>("keycloak-account", { method: "POST", token });

      onProfileChanged(); // the function stored keycloak_user_id / linked_sso on the profile row
      if (data.isLinkedSSO) return; // password already set on Keycloak -> the button is replaced
      const prefix = data.created ? `Đã tạo user Keycloak cho ${data.email}` : `User Keycloak ${data.email} đã tồn tại`;
      setLinkMessage(
        data.passwordEmailSent
          ? { type: "success", text: `✓ ${prefix}. Đã gửi mail đặt mật khẩu, vui lòng kiểm tra hộp thư.` }
          : { type: "error", text: `${prefix}, nhưng chưa gửi được mail đặt mật khẩu: ${data.passwordEmailError}` },
      );
    } catch (err) {
      setLinkMessage({ type: "error", text: errorMessage(err, "Không tạo được user trên Keycloak") });
    } finally {
      setLinkLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader badge={`${appConfig.name} - Tài khoản nội bộ`} right={<StatusPill>Đã xác thực Email</StatusPill>} />

      <div>
        <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
          Xin chào, {displayName || email}!
        </h2>
        <p className="text-xs text-zinc-500 font-mono mt-1">{email}</p>
      </div>

      <Details
        rows={[
          ["Auth User ID", session.user.id],
          ["Profile ID", profile?.id],
          ["Email", email],
          ["Display Name", displayName],
          ["Roles", profile?.roles.join(", ")],
        ]}
      />

      <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">JWT Access Token</span>
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(token)}
            className={`text-xs hover:underline font-medium ${appConfig.accent.text}`}
          >
            Sao chép Token
          </button>
        </div>
        <p className="font-mono text-xs text-zinc-500 break-all line-clamp-2">{token}</p>
      </div>

      <ApiTester
        label="🔍 Test Edge Function: GET /functions/v1/me"
        getToken={async () => (await supabase.auth.getSession()).data.session?.access_token ?? null}
        onDone={onProfileChanged}
      />

      {profile?.isLinkedSSO ? (
        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <p className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2 text-center text-xs font-medium text-emerald-600 dark:text-emerald-400">
            ✓ Tài khoản đã liên kết Keycloak SSO
          </p>
        </div>
      ) : (
        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
          <button
            type="button"
            onClick={() => void linkKeycloak()}
            disabled={linkLoading}
            className={`w-full flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold transition-all disabled:opacity-50 ${appConfig.accent.outline}`}
          >
            <span className="text-base">🔑</span>
            <span>{linkLoading ? "Đang tạo user Keycloak…" : "Tích hợp đăng nhập Keycloak SSO"}</span>
          </button>
          {linkMessage && <Alert message={linkMessage} />}
        </div>
      )}

      <div className="flex flex-wrap gap-3 pt-1">
        <OtherAppLinks />
        <button type="button" onClick={onLogout} className={dangerButton}>
          Đăng xuất
        </button>
      </div>
    </Card>
  );
}

// VIEW 3: not logged in. Local login / register (+ OTP), with the SSO button below
// A successful login / OTP check needs no callback: supabase-js emits the new session to AuthPanel.
function SignInView() {
  const auth = useAuth();
  const [tab, setTab] = useState<"login" | "register">("login");

  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [regForm, setRegForm] = useState({ email: "", password: "", displayName: "" });
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  const [verifyingEmail, setVerifyingEmail] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<Message | null>(null);

  function startVerification(email: string, message: Message) {
    setVerifyingEmail(email);
    setOtpInput("");
    setVerifyMessage(message);
  }

  async function handleLogin(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      await login(loginForm.email.trim(), loginForm.password);
    } catch (err) {
      if (err instanceof ApiError && err.code === "email_not_confirmed") {
        startVerification(loginForm.email.trim(), {
          type: "error",
          text: "Email này chưa được xác thực. Bấm “Gửi lại mã OTP” nếu mã cũ đã hết hạn.",
        });
      } else {
        setLoginError(errorMessage(err, "Đăng nhập không thành công"));
      }
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleRegister(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setRegLoading(true);
    setRegError(null);
    try {
      const email = regForm.email.trim();
      await register(email, regForm.password, regForm.displayName.trim() || undefined);
      startVerification(email, {
        type: "success",
        text: "Mã xác thực OTP đã được gửi! Vui lòng nhập mã 6 số bên dưới để kích hoạt tài khoản.",
      });
    } catch (err) {
      setRegError(errorMessage(err, "Đăng ký không thành công"));
    } finally {
      setRegLoading(false);
    }
  }

  async function handleVerify(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!verifyingEmail) return;
    setVerifyLoading(true);
    setVerifyMessage(null);
    try {
      await verifyEmail(verifyingEmail, otpInput.trim());
    } catch (err) {
      setVerifyMessage({ type: "error", text: errorMessage(err, "Mã OTP không hợp lệ hoặc đã hết hạn") });
    } finally {
      setVerifyLoading(false);
    }
  }

  async function handleResend() {
    if (!verifyingEmail) return;
    setVerifyLoading(true);
    setVerifyMessage(null);
    try {
      await resendVerification(verifyingEmail);
      setVerifyMessage({ type: "success", text: "Mã OTP mới đã được gửi lại vào email của bạn!" });
    } catch (err) {
      setVerifyMessage({ type: "error", text: errorMessage(err, "Không thể gửi lại mã OTP") });
    } finally {
      setVerifyLoading(false);
    }
  }

  const tabClass = (active: boolean) =>
    `pb-3 px-4 text-sm font-medium border-b-2 transition-colors ${
      active
        ? `${appConfig.accent.border} ${appConfig.accent.text}`
        : "border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400"
    }`;

  return (
    <Card>
      <CardHeader
        badge={appConfig.name}
        right={<span className="text-xs font-mono text-zinc-400">Supabase: {appConfig.supabase.url}</span>}
      />

      {verifyingEmail ? (
        /* OTP SCREEN */
        <div className="space-y-4">
          <div className={`rounded-xl border p-4 ${appConfig.accent.soft}`}>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Xác thực Email</h2>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              Mã OTP 6 số đã được gửi tới:{" "}
              <strong className={`font-mono ${appConfig.accent.text}`}>{verifyingEmail}</strong>
            </p>
            {/* Supabase Auth never returns the OTP; locally the mail lands in the CLI's test inbox */}
            <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
              Supabase local không gửi mail thật. Lấy mã tại hộp thư test:{" "}
              <a
                href={appConfig.supabase.mailUrl}
                target="_blank"
                rel="noreferrer"
                className={`font-mono hover:underline ${appConfig.accent.text}`}
              >
                {appConfig.supabase.mailUrl}
              </a>
            </p>
          </div>

          {verifyMessage && <Alert message={verifyMessage} />}

          <form onSubmit={(e) => void handleVerify(e)} className="space-y-4">
            <div>
              <label className={label} htmlFor="otp">
                Nhập mã 6 chữ số
              </label>
              <input
                id="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                placeholder="123456"
                className={`${input} text-center tracking-widest text-lg font-mono`}
              />
            </div>
            <button type="submit" disabled={verifyLoading || otpInput.length !== 6} className={primaryButton}>
              {verifyLoading ? "Đang xác thực…" : "Kích hoạt & Đăng nhập"}
            </button>
          </form>

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={verifyLoading}
              className={`hover:underline font-medium ${appConfig.accent.text}`}
            >
              Gửi lại mã OTP
            </button>
            <button
              type="button"
              onClick={() => setVerifyingEmail(null)}
              className="text-zinc-500 hover:text-zinc-700 dark:text-zinc-400"
            >
              Quay lại form
            </button>
          </div>
        </div>
      ) : (
        <div>
          <div className="flex border-b border-zinc-200 dark:border-zinc-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setTab("login");
                setLoginError(null);
              }}
              className={tabClass(tab === "login")}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("register");
                setRegError(null);
              }}
              className={tabClass(tab === "register")}
            >
              Đăng ký Email (OTP)
            </button>
          </div>

          {tab === "login" ? (
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Đăng nhập {appConfig.name}
                </h1>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Nhập tài khoản email nội bộ của {appConfig.name} (Supabase Auth) để tiếp tục.
                </p>
              </div>
              {loginError && <Alert message={{ type: "error", text: loginError }} />}
              <div>
                <label className={label} htmlFor="login-email">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                  placeholder="name@example.com"
                  className={input}
                />
              </div>
              <div>
                <label className={label} htmlFor="login-password">
                  Mật khẩu
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  placeholder="••••••••"
                  className={input}
                />
              </div>
              <button type="submit" disabled={loginLoading} className={primaryButton}>
                {loginLoading ? "Đang xử lý…" : "Đăng nhập nội bộ"}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Đăng ký tài khoản {appConfig.name}
                </h1>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Hệ thống sẽ gửi mã OTP 6 chữ số về email để kích hoạt.
                </p>
              </div>
              {regError && <Alert message={{ type: "error", text: regError }} />}
              <div>
                <label className={label} htmlFor="reg-name">
                  Tên hiển thị
                </label>
                <input
                  id="reg-name"
                  type="text"
                  value={regForm.displayName}
                  onChange={(e) => setRegForm({ ...regForm, displayName: e.target.value })}
                  placeholder="Nguyễn Văn A"
                  className={input}
                />
              </div>
              <div>
                <label className={label} htmlFor="reg-email">
                  Email
                </label>
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={regForm.email}
                  onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                  placeholder="name@example.com"
                  className={input}
                />
              </div>
              <div>
                <label className={label} htmlFor="reg-password">
                  Mật khẩu
                </label>
                <input
                  id="reg-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={regForm.password}
                  onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                  placeholder="Tối thiểu 6 ký tự"
                  className={input}
                />
              </div>
              <button type="submit" disabled={regLoading} className={primaryButton}>
                {regLoading ? "Đang gửi OTP…" : "Gửi mã OTP kích hoạt"}
              </button>
            </form>
          )}

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-3 font-medium text-zinc-400 dark:bg-zinc-900 dark:text-zinc-500">
                Hoặc phương thức khác
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => void auth.login()}
              disabled={auth.status !== "anonymous"}
              className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-800 shadow-sm transition-all hover:bg-zinc-50 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-800/90 dark:text-zinc-100 dark:hover:bg-zinc-700/80 disabled:opacity-50"
            >
              <span className="text-base">🔑</span>
              <span>{auth.status === "loading" ? "Đang kiểm tra phiên SSO…" : "Đăng nhập bằng DaSSO (Keycloak SSO)"}</span>
            </button>
            {auth.status === "error" && (
              <div className="text-center space-y-1">
                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-mono">
                  Keycloak Server chưa sẵn sàng: {auth.error?.message}
                </p>
                <button type="button" onClick={auth.retry} className={`text-[11px] hover:underline ${appConfig.accent.text}`}>
                  Thử lại
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
