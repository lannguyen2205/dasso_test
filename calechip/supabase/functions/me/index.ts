// GET /functions/v1/me — "who am I", for either kind of login:
//   - a Keycloak access token (SSO): verified against Keycloak's public keys, then mapped to a profile
//   - a Supabase Auth access token (local account)
// The same job /api/v1/auth/me does in ricotdin and risk-tracker.
import type { JWTPayload } from "npm:jose@6";
import { bearer, HttpError, ok, serve } from "../_shared/http.ts";
import * as keycloak from "../_shared/keycloak.ts";
import { admin, authenticateLocal, findProfile, toUser, updateProfile, type Profile } from "../_shared/supabase.ts";

/** Finds or creates the profile of a Keycloak user (rules of risk-tracker's KeycloakUserLinker). */
async function linkKeycloakUser(claims: JWTPayload): Promise<Profile> {
  const sub = claims.sub!;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  // Linking by email is only safe when Keycloak vouches for that email
  if (!email || claims.email_verified !== true) {
    throw new HttpError(401, "email_not_verified", "Tài khoản Keycloak chưa xác thực email");
  }

  for (let attempt = 0; ; attempt++) {
    const linked = await findProfile("keycloak_user_id", sub);
    if (linked) return linked.linked_sso ? linked : await updateProfile(linked.id, { linked_sso: true });

    // First SSO login of someone who already has a local account: attach it
    const sameEmail = await findProfile("email", email);
    if (sameEmail) return await updateProfile(sameEmail.id, { keycloak_user_id: sub, linked_sso: true });

    const displayName = claims.name ?? claims.preferred_username ?? null;
    const { data, error } = await admin
      .from("profiles")
      .insert({ email, display_name: displayName, keycloak_user_id: sub, linked_sso: true })
      .select()
      .single();
    if (!error) return data;
    // 23505 = unique violation: a parallel first request created the row; look it up once more
    if (error.code !== "23505" || attempt > 0) throw new Error(`profiles insert failed: ${error.message}`);
  }
}

/** Marks a local account as linked once its Keycloak user has set a password (Keycloak sends no
 *  callback for that). Never throws: a Keycloak outage must not break /me for local accounts. */
async function refreshSsoLink(profile: Profile): Promise<Profile> {
  if (profile.linked_sso || !profile.keycloak_user_id) return profile;
  try {
    const linked = await keycloak.hasPassword(await keycloak.adminHeaders(), profile.keycloak_user_id);
    return linked ? await updateProfile(profile.id, { linked_sso: true }) : profile;
  } catch {
    return profile;
  }
}

function tokenInfo(claims: { iss?: string; sub?: string; exp?: number }, sessionId: unknown) {
  return {
    issuer: claims.iss,
    subject: claims.sub,
    sessionId: sessionId ?? null,
    expiresAt: claims.exp ? new Date(claims.exp * 1000).toISOString() : null,
  };
}

serve("GET", async (req) => {
  const token = bearer(req);

  if (keycloak.isKeycloakToken(token)) {
    const claims = await keycloak.verifyToken(token);
    const profile = await linkKeycloakUser(claims);
    return ok("profile_fetched", {
      user: toUser(profile),
      authSource: "keycloak",
      sessionRoles: keycloak.sessionRoles(claims),
      token: tokenInfo(claims, claims.sid),
    });
  }

  const { claims, profile } = await authenticateLocal(token);
  return ok("profile_fetched", {
    user: toUser(await refreshSsoLink(profile)),
    authSource: "local",
    sessionRoles: profile.roles,
    token: tokenInfo(claims, claims.session_id),
  });
});
