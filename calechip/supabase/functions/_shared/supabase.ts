import { createClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";

// The key that bypasses RLS; it exists only inside the function, never in the browser.
// The CLI injects the legacy service_role key and, on newer versions, SUPABASE_SECRET_KEYS as
// JSON {"default": "sb_secret_..."}.
function secretKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  if (typeof keys.default !== "string") throw new Error("No Supabase secret key in the function environment");
  return keys.default;
}

export const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** A row of public.profiles. */
export interface Profile {
  id: string;
  auth_user_id: string | null;
  email: string;
  display_name: string | null;
  roles: string[];
  keycloak_user_id: string | null;
  linked_sso: boolean;
  created_at: string;
}

/** The profile in the camelCase shape the other mock backends return. */
export function toUser(profile: Profile) {
  return {
    id: profile.id,
    email: profile.email,
    displayName: profile.display_name,
    roles: profile.roles,
    isEmailVerified: true, // a profile only exists for a proven email
    isLinkedSSO: profile.linked_sso,
    keycloakUserId: profile.keycloak_user_id,
    authUserId: profile.auth_user_id,
    createdAt: profile.created_at,
  };
}

export async function findProfile(
  column: "auth_user_id" | "keycloak_user_id" | "email",
  value: string,
): Promise<Profile | null> {
  const { data, error } = await admin.from("profiles").select().eq(column, value).maybeSingle();
  if (error) throw new Error(`profiles lookup failed: ${error.message}`);
  return data;
}

export async function updateProfile(id: string, patch: Partial<Profile>): Promise<Profile> {
  const { data, error } = await admin.from("profiles").update(patch).eq("id", id).select().single();
  if (error) throw new Error(`profiles update failed: ${error.message}`);
  return data;
}

/** Verifies a Supabase Auth access token (local account) and loads the caller's profile. */
export async function authenticateLocal(token: string) {
  const { data, error } = await admin.auth.getClaims(token);
  const claims = data?.claims;
  if (error || !claims?.sub || claims.role !== "authenticated") {
    throw new HttpError(401, "invalid_token", "Token không hợp lệ hoặc đã hết hạn");
  }
  const profile = await findProfile("auth_user_id", claims.sub);
  if (!profile) throw new HttpError(404, "user_not_found", "Tài khoản chưa có profile (email chưa xác thực?)");
  return { claims, profile };
}
