import { createRemoteJWKSet, decodeJwt, errors, jwtVerify, type JWTPayload } from "npm:jose@6";
import { HttpError } from "./http.ts";

const env = (name: string, fallback: string) => Deno.env.get(name) ?? fallback;

// Keycloak is reached under two names. The browser uses localhost, so that is the `iss` of every
// token; the function runs inside Docker and must go through host.docker.internal for JWKS and the
// Admin API. (Same split as KEYCLOAK_URL / KEYCLOAK_PUBLIC_URL in ricotdin/server.)
const internalUrl = env("KEYCLOAK_URL", "http://host.docker.internal:8080");
const publicUrl = env("KEYCLOAK_PUBLIC_URL", "http://localhost:8080");
const realm = env("KEYCLOAK_REALM", "dasso");
const clientId = env("KEYCLOAK_CLIENT_ID", "calechip");
const adminClientId = env("KEYCLOAK_ADMIN_CLIENT_ID", "calechip-backend");
const adminClientSecret = env("KEYCLOAK_ADMIN_CLIENT_SECRET", "calechip-backend-secret-local");
const clientOrigin = env("CLIENT_ORIGIN", "http://localhost:3006");

const issuer = `${publicUrl}/realms/${realm}`;
// Fetched on first use and cached by jose; refetched when a token names an unknown key id
const jwks = createRemoteJWKSet(new URL(`${internalUrl}/realms/${realm}/protocol/openid-connect/certs`));

// ---------- Access token verification ----------

const invalid = (message: string) => new HttpError(401, "invalid_token", message);
const unavailable = (message: string) => new HttpError(503, "keycloak_unavailable", message);

/** Looks at the unverified `iss` only to pick the verifier; the token is still fully verified after. */
export function isKeycloakToken(token: string): boolean {
  try {
    return decodeJwt(token).iss === issuer;
  } catch {
    throw invalid("Token không đúng định dạng JWT");
  }
}

/** Verifies a Keycloak access token issued to this app and returns its claims. */
export async function verifyToken(token: string): Promise<JWTPayload> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, jwks, { issuer, algorithms: ["RS256"] }));
  } catch (err) {
    const code = err instanceof errors.JOSEError ? err.code : null;
    if (code === "ERR_JWT_EXPIRED") throw new HttpError(401, "token_expired", "Token Keycloak đã hết hạn");
    // Not a jose error, a timeout or a non-200 from the certs endpoint: the JWKS could not be loaded
    if (code === null || code === "ERR_JWKS_TIMEOUT" || code === "ERR_JOSE_GENERIC") {
      console.error("Keycloak JWKS unavailable:", err);
      throw unavailable("Không tải được khóa công khai (JWKS) của Keycloak");
    }
    throw invalid("Token Keycloak không hợp lệ (chữ ký hoặc issuer sai)");
  }
  // An ID token has the same issuer, signature and azp; only access tokens are typ "Bearer"
  if (payload.typ !== "Bearer") throw invalid("Token không phải access token");
  // A valid token of another app in the realm (app-a, risk-tracker, ...) must not work here
  if (payload.azp !== clientId) throw invalid(`Token được cấp cho client khác (azp phải là ${clientId})`);
  if (!payload.sub) throw invalid("Token thiếu claim sub");
  return payload;
}

/** Realm roles + this client's roles, without Keycloak's built-in ones. */
export function sessionRoles(claims: JWTPayload): string[] {
  const realmRoles = (claims.realm_access as { roles?: string[] } | undefined)?.roles ?? [];
  const clientRoles =
    (claims.resource_access as Record<string, { roles?: string[] }> | undefined)?.[clientId]?.roles ?? [];
  return [...new Set([...realmRoles, ...clientRoles])].filter(
    (role) => role !== "offline_access" && role !== "uma_authorization" && !role.startsWith("default-roles"),
  );
}

// ---------- Admin REST API (service account of the confidential client) ----------

type Headers = Record<string, string>;
const usersUrl = `${internalUrl}/admin/realms/${realm}/users`;

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch (err) {
    console.error(`Keycloak unreachable at ${url}:`, err);
    throw unavailable("Không kết nối được Keycloak");
  }
}

/** Gets a service-account token (client_credentials) and returns the headers for Admin API calls. */
export async function adminHeaders(): Promise<Headers> {
  const res = await request(`${internalUrl}/realms/${realm}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: adminClientId,
      client_secret: adminClientSecret,
    }),
  });
  if (!res.ok) throw unavailable("Không lấy được admin token của Keycloak (kiểm tra client id/secret)");
  const { access_token } = await res.json();
  return { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" };
}

/** Creates a realm user without a password, or finds the existing one with that email. */
export async function ensureUser(
  headers: Headers,
  email: string,
  firstName: string | null,
): Promise<{ id: string; created: boolean }> {
  const res = await request(usersUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ username: email, email, emailVerified: true, enabled: true, ...(firstName ? { firstName } : {}) }),
  });
  const created = res.status === 201;
  if (res.status === 403) {
    throw unavailable(
      `Service account của client ${adminClientId} thiếu role manage-users / view-users (realm-management) trên Keycloak`,
    );
  }
  if (!created && res.status !== 409) throw unavailable(`Keycloak từ chối tạo user (HTTP ${res.status})`);

  // 201 puts the new user's URL in Location (.../users/{id}); 409 means it already exists
  const createdId = created ? res.headers.get("location")?.split("/").pop() : undefined;
  if (createdId) return { id: createdId, created };

  const lookup = await request(`${usersUrl}?email=${encodeURIComponent(email)}&exact=true`, { headers });
  if (!lookup.ok) throw unavailable(`Keycloak không tra được user (HTTP ${lookup.status})`);
  const [user] = (await lookup.json()) as { id: string }[];
  if (!user) throw new HttpError(404, "user_not_found", "Không tìm thấy user trên Keycloak");
  return { id: user.id, created };
}

/** True once the user has a password credential, i.e. finished the set-password link. */
export async function hasPassword(headers: Headers, userId: string): Promise<boolean> {
  const res = await request(`${usersUrl}/${userId}/credentials`, { headers });
  if (!res.ok) throw unavailable(`Keycloak không tra được credentials (HTTP ${res.status})`);
  const credentials = (await res.json()) as { type?: string }[];
  return credentials.some((credential) => credential.type === "password");
}

/** Emails the user a set-password link. Returns the reason on failure instead of throwing. */
export async function sendSetPasswordEmail(headers: Headers, userId: string): Promise<string | null> {
  const query = new URLSearchParams({ client_id: clientId, redirect_uri: `${clientOrigin}/`, lifespan: "43200" });
  try {
    const res = await request(`${usersUrl}/${userId}/execute-actions-email?${query}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(["UPDATE_PASSWORD"]),
    });
    if (res.status === 204) return null;
    return res.status === 500
      ? "Keycloak không gửi được mail (realm đã cấu hình SMTP chưa?)"
      : `Keycloak từ chối yêu cầu gửi mail (HTTP ${res.status})`;
  } catch (err) {
    return err instanceof Error ? err.message : "Không gửi được mail";
  }
}
