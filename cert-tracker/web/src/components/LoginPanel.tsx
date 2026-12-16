import { useAuth } from "@dassoauth/auth/react";
import { useState, type SubmitEvent } from "react";
import { api, ApiError, errorMessage, type AuthResult, type OtpIssued } from "@/api";
import { appConfig } from "@/app.config";
import { Card, CardHeader, Message, inputClass, labelClass, primaryButton, type Notice } from "./ui";

/** Not logged in: local login / register (+ email OTP), with the SSO button below. */
export default function LoginPanel({ onLogin }: { onLogin: (session: AuthResult) => void }) {
  const [verifying, setVerifying] = useState<{ email: string; otpCode: string | null; notice: Notice } | null>(null);

  function startVerification(issued: Pick<OtpIssued, "email" | "otpCode">, notice: Notice) {
    setVerifying({ email: issued.email, otpCode: issued.otpCode, notice });
  }

  return (
    <Card>
      <CardHeader badge={appConfig.name} right={<span className="text-xs font-mono text-zinc-400">API: {appConfig.serverUrl}</span>} />
      {verifying ? (
        <OtpForm
          key={verifying.email}
          email={verifying.email}
          initialOtp={verifying.otpCode}
          initialNotice={verifying.notice}
          onLogin={onLogin}
          onBack={() => setVerifying(null)}
        />
      ) : (
        <>
          <CredentialsForms onLogin={onLogin} onNeedsVerification={startVerification} />
          <SsoButton />
        </>
      )}
    </Card>
  );
}

function CredentialsForms({
  onLogin,
  onNeedsVerification,
}: {
  onLogin: (session: AuthResult) => void;
  onNeedsVerification: (issued: Pick<OtpIssued, "email" | "otpCode">, notice: Notice) => void;
}) {
  const [tab, setTab] = useState<"login" | "register">("login");
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [regForm, setRegForm] = useState({ email: "", password: "", displayName: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const email = loginForm.email.trim();
    try {
      onLogin(await api.login(email, loginForm.password));
    } catch (err) {
      if (err instanceof ApiError && err.code === "email_not_verified") {
        onNeedsVerification(
          { email, otpCode: null },
          { type: "error", text: "Email này chưa được xác thực. Bấm “Gửi lại mã OTP” nếu mã cũ đã hết hạn." },
        );
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const issued = await api.register({
        email: regForm.email.trim(),
        password: regForm.password,
        displayName: regForm.displayName.trim() || undefined,
      });
      onNeedsVerification(issued, {
        type: "success",
        text: `Mã xác thực OTP đã được gửi (hiệu lực ${issued.expiresInMinutes} phút). Nhập mã 6 số bên dưới để kích hoạt tài khoản.`,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function switchTab(next: "login" | "register") {
    setTab(next);
    setError(null);
  }

  const tabClass = (active: boolean) =>
    `pb-3 px-4 text-sm font-medium border-b-2 transition-colors ${
      active
        ? `${appConfig.accent.border} ${appConfig.accent.text}`
        : "border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400"
    }`;

  return (
    <div>
      <div className="flex border-b border-zinc-200 dark:border-zinc-800 mb-6">
        <button type="button" onClick={() => switchTab("login")} className={tabClass(tab === "login")}>
          Đăng nhập
        </button>
        <button type="button" onClick={() => switchTab("register")} className={tabClass(tab === "register")}>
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
              Nhập tài khoản email nội bộ của {appConfig.name} (Rust backend) để tiếp tục.
            </p>
          </div>
          {error && <Message notice={{ type: "error", text: error }} />}
          <div>
            <label className={labelClass} htmlFor="login-email">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              placeholder="name@example.com"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="login-password">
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
              className={inputClass}
            />
          </div>
          <button type="submit" disabled={loading} className={primaryButton}>
            {loading ? "Đang xử lý…" : "Đăng nhập nội bộ"}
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
          {error && <Message notice={{ type: "error", text: error }} />}
          <div>
            <label className={labelClass} htmlFor="reg-name">
              Tên hiển thị
            </label>
            <input
              id="reg-name"
              type="text"
              maxLength={100}
              value={regForm.displayName}
              onChange={(e) => setRegForm({ ...regForm, displayName: e.target.value })}
              placeholder="Nguyễn Văn A"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="reg-email">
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
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="reg-password">
              Mật khẩu
            </label>
            <input
              id="reg-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              maxLength={64}
              value={regForm.password}
              onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
              placeholder="Tối thiểu 6 ký tự"
              className={inputClass}
            />
          </div>
          <button type="submit" disabled={loading} className={primaryButton}>
            {loading ? "Đang gửi OTP…" : "Gửi mã OTP kích hoạt"}
          </button>
        </form>
      )}
    </div>
  );
}

function OtpForm({
  email,
  initialOtp,
  initialNotice,
  onLogin,
  onBack,
}: {
  email: string;
  initialOtp: string | null;
  initialNotice: Notice;
  onLogin: (session: AuthResult) => void;
  onBack: () => void;
}) {
  const [otp, setOtp] = useState("");
  // Mock mode only: the backend returns the code because there is no mail server
  const [hintOtp, setHintOtp] = useState(initialOtp);
  const [notice, setNotice] = useState<Notice | null>(initialNotice);
  const [loading, setLoading] = useState(false);

  async function handleVerify(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      onLogin(await api.verifyEmail(email, otp.trim()));
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setLoading(true);
    setNotice(null);
    try {
      const issued = await api.resendOtp(email);
      setHintOtp(issued.otpCode);
      setNotice({ type: "success", text: "Mã OTP mới đã được gửi lại vào email của bạn!" });
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className={`rounded-xl border p-4 ${appConfig.accent.soft}`}>
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Xác thực Email</h2>
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          Mã OTP 6 số đã được gửi tới: <strong className={`font-mono ${appConfig.accent.text}`}>{email}</strong>
        </p>
        {hintOtp && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-1.5 border border-emerald-200 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300">
            <span>Mã OTP test:</span>
            <strong className="font-mono text-sm tracking-wider">{hintOtp}</strong>
          </div>
        )}
      </div>

      {notice && <Message notice={notice} />}

      <form onSubmit={(e) => void handleVerify(e)} className="space-y-4">
        <div>
          <label className={labelClass} htmlFor="otp">
            Nhập mã 6 chữ số
          </label>
          <input
            id="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
            placeholder="123456"
            className={`${inputClass} text-center tracking-widest text-lg font-mono`}
          />
        </div>
        <button type="submit" disabled={loading || otp.length !== 6} className={primaryButton}>
          {loading ? "Đang xác thực…" : "Kích hoạt & Đăng nhập"}
        </button>
      </form>

      <div className="flex items-center justify-between pt-2 text-xs">
        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={loading}
          className={`hover:underline font-medium ${appConfig.accent.text}`}
        >
          Gửi lại mã OTP
        </button>
        <button type="button" onClick={onBack} className="text-zinc-500 hover:text-zinc-700 dark:text-zinc-400">
          Quay lại form
        </button>
      </div>
    </div>
  );
}

function SsoButton() {
  const auth = useAuth();
  return (
    <>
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
          <span>Đăng nhập bằng DaSSO (Keycloak SSO)</span>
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
    </>
  );
}
