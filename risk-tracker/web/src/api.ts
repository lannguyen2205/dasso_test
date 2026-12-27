import { appConfig } from "./app.config";

// Client for the Risk Tracker backend (risk-tracker/server). Every response is wrapped as
// { success: true, code, data } or { success: false, error: { code, message, details } }.

export interface AppUser {
  id: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  hasPassword: boolean;
  linkedSso: boolean;
  keycloakUserId: string | null;
  roles: string[];
  createdAt: string;
}

export interface AuthResult {
  user: AppUser;
  tokens: { accessToken: string; tokenType: string; expiresIn: number };
}

export interface OtpIssued {
  email: string;
  expiresInMinutes: number;
  /** Only present while the backend runs in mock mode (no mail server). */
  otpCode: string | null;
}

export interface KeycloakLinkResult {
  email: string;
  created: boolean;
  linkedSso: boolean;
  passwordEmailSent: boolean;
  passwordEmailError: string | null;
}

type Envelope<T> =
  | { success: true; code: string; data: T }
  | { success: false; error: { code: string; message: string; details: unknown } };

/** `fetch`, or a wrapper that adds the Authorization header (e.g. `useAuth().fetch`). */
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** A fetcher that authenticates with a token issued by the backend's own login. */
export function bearerFetcher(token: string): Fetcher {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };
}

async function send(fetcher: Fetcher, path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetcher(`${appConfig.serverUrl}${path}`, init);
  } catch {
    throw new Error(`Không kết nối được Backend Server (${appConfig.serverUrl})`);
  }
}

async function post<T>(path: string, payload?: unknown, fetcher: Fetcher = fetch): Promise<T> {
  const res = await send(fetcher, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!body || !body.success) {
    throw new Error(body?.error.message ?? `Backend trả về HTTP ${res.status}`);
  }
  return body.data;
}

export const api = {
  login: (email: string, password: string) => post<AuthResult>("/api/v1/auth/login", { email, password }),

  register: (form: { email: string; password: string; displayName?: string }) =>
    post<OtpIssued>("/api/v1/auth/register", form),

  verifyEmail: (email: string, otp: string) => post<AuthResult>("/api/v1/auth/verify-email", { email, otp }),

  resendOtp: (email: string) => post<OtpIssued>("/api/v1/auth/resend-verification", { email }),

  /** Creates a Keycloak user for the logged-in local account and emails a set-password link. */
  linkKeycloak: (fetcher: Fetcher) => post<KeycloakLinkResult>("/api/v1/auth/keycloak-account", undefined, fetcher),

  /** The raw answer of GET /api/v1/auth/me, pretty-printed: how the backend sees this token. */
  async profileJson(fetcher: Fetcher): Promise<string> {
    const res = await send(fetcher, "/api/v1/auth/me");
    const text = await res.text();
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return `HTTP ${res.status}\n${text}`;
    }
  },
};

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
