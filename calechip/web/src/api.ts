import { appConfig } from "./app.config";
import { supabase } from "./supabase";

/** Envelope returned by the Edge Functions (same as server-a / ricotdin / risk-tracker). */
export type ApiResponse<T> =
  | { success: true; code: string; data: T }
  | { success: false; error: { code: string; message: string; details?: unknown } };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

/** A row of `public.profiles`, in the shape the other mock apps call ServerUser. */
export interface ServerUser {
  id: string;
  email: string;
  displayName?: string;
  isLinkedSSO: boolean;
  roles: string[];
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

// ---------- Edge Functions ----------

export const functionsUrl = `${appConfig.supabase.url}/functions/v1`;

/** Headers for an Edge Function call. `token` is a Supabase or a Keycloak access token. */
export function functionHeaders(token: string): Record<string, string> {
  return { apikey: appConfig.supabase.publishableKey, Authorization: `Bearer ${token}` };
}

/** Calls an Edge Function and returns `data`, or throws ApiError with the function's code/message. */
export async function callFunction<T>(name: string, { token, method }: { token: string; method: "GET" | "POST" }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${functionsUrl}/${name}`, { method, headers: functionHeaders(token) });
  } catch {
    throw new ApiError(`Không kết nối được Supabase (${appConfig.supabase.url})`, "network_error");
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!json || typeof json.success !== "boolean") {
    throw new ApiError(`Phản hồi không hợp lệ (HTTP ${res.status})`, "invalid_response");
  }
  if (!json.success) throw new ApiError(json.error.message, json.error.code);
  return json.data;
}

// ---------- Supabase Auth + table API ----------

const messages: Record<string, string> = {
  invalid_credentials: "Email hoặc mật khẩu không đúng",
  otp_expired: "Mã OTP không hợp lệ hoặc đã hết hạn",
  weak_password: "Mật khẩu quá yếu (tối thiểu 6 ký tự)",
  over_email_send_rate_limit: "Gửi mail quá nhanh, vui lòng thử lại sau ít giây",
};

/** Rethrows a supabase-js error as ApiError so the UI handles both backends' errors the same way. */
function raise(error: { message: string; code?: string }): never {
  const code = error.code ?? "supabase_error";
  throw new ApiError(messages[code] ?? error.message, code);
}

export async function register(email: string, password: string, displayName?: string): Promise<void> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: displayName ? { display_name: displayName } : {} },
  });
  if (error) raise(error);
  // For an email that is already confirmed, Supabase answers with a decoy user that has no identities
  if (data.user?.identities?.length === 0) throw new ApiError("Email này đã được đăng ký", "email_already_exists");
}

export async function verifyEmail(email: string, otp: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({ email, token: otp, type: "email" });
  if (error) raise(error);
}

export async function resendVerification(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({ type: "signup", email });
  if (error) raise(error);
}

export async function login(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) raise(error);
}

export async function logout(): Promise<void> {
  await supabase.auth.signOut();
}

/** Reads the caller's own profile through the auto-generated table API; RLS returns only their row. */
export async function fetchProfile(): Promise<ServerUser | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, roles, linked_sso")
    .maybeSingle();
  if (error) raise(error);
  if (!data) return null;
  return {
    id: data.id,
    email: data.email,
    displayName: data.display_name ?? undefined,
    isLinkedSSO: data.linked_sso,
    roles: data.roles ?? [],
  };
}
