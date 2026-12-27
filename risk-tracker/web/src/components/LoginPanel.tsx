import { useAuth } from "@dassoauth/auth/react";
import { useState, type FormEvent } from "react";
import { api, errorMessage, type AuthResult } from "../api";
import { appConfig } from "../app.config";
import { CardHeader, Message, type Notice } from "./ui";

/** Not logged in: local login / registration forms, with Keycloak SSO as the alternative below. */
export default function LoginPanel({ onLogin }: { onLogin: (session: AuthResult) => void }) {
  const auth = useAuth();
  const [tab, setTab] = useState<"login" | "register">("login");
  // Email of a registration that still has to be confirmed with the OTP
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [otpHint, setOtpHint] = useState<string | null>(null);

  return (
    <main className="card">
      <CardHeader badge={appConfig.name} note={`API: ${appConfig.serverUrl}`} />

      {pendingEmail ? (
        <VerifyEmailForm
          email={pendingEmail}
          initialOtpHint={otpHint}
          onVerified={onLogin}
          onBack={() => setPendingEmail(null)}
        />
      ) : (
        <>
          <div className="tabs">
            <button type="button" className={tab === "login" ? "tab active" : "tab"} onClick={() => setTab("login")}>
              Đăng nhập
            </button>
            <button
              type="button"
              className={tab === "register" ? "tab active" : "tab"}
              onClick={() => setTab("register")}
            >
              Đăng ký Email (OTP)
            </button>
          </div>

          {tab === "login" ? (
            <LoginForm onLogin={onLogin} />
          ) : (
            <RegisterForm
              onOtpSent={(email, otpCode) => {
                setOtpHint(otpCode);
                setPendingEmail(email);
              }}
            />
          )}

          <div className="divider">
            <span>Hoặc phương thức khác</span>
          </div>

          <div className="stack-sm">
            <button
              type="button"
              className="secondary sso"
              disabled={auth.status !== "anonymous"}
              onClick={() => void auth.login()}
            >
              🔑 Đăng nhập bằng DaSSO (Keycloak SSO)
            </button>
            {auth.error && (
              <p className="warning">
                Keycloak Server chưa sẵn sàng: {auth.error.message}{" "}
                <button type="button" className="link" onClick={auth.retry}>
                  Thử lại
                </button>
              </p>
            )}
          </div>
        </>
      )}
    </main>
  );
}

function LoginForm({ onLogin }: { onLogin: (session: AuthResult) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      onLogin(await api.login(email.trim(), password));
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      <div>
        <h1>Đăng nhập {appConfig.name}</h1>
        <p className="muted">Nhập tài khoản email nội bộ của {appConfig.name} để tiếp tục.</p>
      </div>
      {error && <Message notice={{ type: "error", text: error }} />}
      <label>
        Email
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
        />
      </label>
      <label>
        Mật khẩu
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
        />
      </label>
      <button type="submit" className="primary" disabled={loading}>
        {loading ? "Đang xử lý…" : "Đăng nhập nội bộ"}
      </button>
    </form>
  );
}

function RegisterForm({ onOtpSent }: { onOtpSent: (email: string, otpCode: string | null) => void }) {
  const [form, setForm] = useState({ displayName: "", email: "", password: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const issued = await api.register({
        email: form.email.trim(),
        password: form.password,
        displayName: form.displayName.trim() || undefined,
      });
      onOtpSent(issued.email, issued.otpCode);
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      <div>
        <h1>Đăng ký tài khoản {appConfig.name}</h1>
        <p className="muted">Hệ thống sẽ tạo mã OTP 6 chữ số để kích hoạt tài khoản.</p>
      </div>
      {error && <Message notice={{ type: "error", text: error }} />}
      <label>
        Tên hiển thị
        <input
          type="text"
          maxLength={100}
          autoComplete="name"
          value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          placeholder="Nguyễn Văn A"
        />
      </label>
      <label>
        Email
        <input
          type="email"
          required
          autoComplete="username"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder="name@example.com"
        />
      </label>
      <label>
        Mật khẩu
        <input
          type="password"
          required
          minLength={6}
          maxLength={64}
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          placeholder="Tối thiểu 6 ký tự"
        />
      </label>
      <button type="submit" className="primary" disabled={loading}>
        {loading ? "Đang tạo OTP…" : "Gửi mã OTP kích hoạt"}
      </button>
    </form>
  );
}

function VerifyEmailForm({
  email,
  initialOtpHint,
  onVerified,
  onBack,
}: {
  email: string;
  initialOtpHint: string | null;
  onVerified: (session: AuthResult) => void;
  onBack: () => void;
}) {
  const [otp, setOtp] = useState("");
  const [otpHint, setOtpHint] = useState(initialOtpHint);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function verify(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      onVerified(await api.verifyEmail(email, otp));
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
      setLoading(false);
    }
  }

  async function resend() {
    setLoading(true);
    setNotice(null);
    try {
      const issued = await api.resendOtp(email);
      setOtpHint(issued.otpCode);
      setNotice({ type: "success", text: "Đã tạo mã OTP mới." });
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack">
      <div className="callout">
        <h1>Xác thực Email</h1>
        <p className="muted">
          Mã OTP 6 số đã được tạo cho <strong className="mono">{email}</strong>
        </p>
        {otpHint && (
          <p className="otp-hint">
            Mã OTP test: <strong>{otpHint}</strong>
          </p>
        )}
      </div>

      {notice && <Message notice={notice} />}

      <form onSubmit={(e) => void verify(e)}>
        <label>
          Nhập mã 6 chữ số
          <input
            className="otp"
            type="text"
            inputMode="numeric"
            required
            maxLength={6}
            autoComplete="one-time-code"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
            placeholder="123456"
          />
        </label>
        <button type="submit" className="primary" disabled={loading || otp.length !== 6}>
          {loading ? "Đang xử lý…" : "Kích hoạt & Đăng nhập"}
        </button>
      </form>

      <div className="row-between">
        <button type="button" className="link" disabled={loading} onClick={() => void resend()}>
          Gửi lại mã OTP
        </button>
        <button type="button" className="link subtle" onClick={onBack}>
          Quay lại form
        </button>
      </div>
    </div>
  );
}
