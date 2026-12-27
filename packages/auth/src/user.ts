import type { AuthUser } from "./types.js";

// Roles Keycloak adds to every user; they carry no meaning for the apps.
const BUILT_IN_ROLES = new Set(["offline_access", "uma_authorization"]);

function isAppRole(role: unknown): role is string {
  return typeof role === "string" && !role.startsWith("default-roles") && !BUILT_IN_ROLES.has(role);
}

function rolesOf(access: unknown): string[] {
  const roles = (access as { roles?: unknown } | undefined)?.roles;
  return Array.isArray(roles) ? roles.filter(isAppRole) : [];
}

/** Turn the claims of a Keycloak access token into the user shape shared by every app. */
export function mapClaimsToUser(claims: Record<string, unknown>, clientId: string): AuthUser {
  const text = (key: string): string | undefined => {
    const value = claims[key];
    return typeof value === "string" && value !== "" ? value : undefined;
  };

  const id = text("sub");
  if (!id) {
    throw new Error(
      `Keycloak access token for client "${clientId}" has no "sub" claim. ` +
        `Check that the client still has the default "basic" client scope.`,
    );
  }

  const email = text("email");
  const username = text("preferred_username");
  const resourceAccess = claims.resource_access as Record<string, unknown> | undefined;

  return {
    id,
    email,
    emailVerified: typeof claims.email_verified === "boolean" ? claims.email_verified : undefined,
    username,
    displayName: text("name") ?? username ?? email,
    roles: rolesOf(claims.realm_access),
    clientRoles: rolesOf(resourceAccess?.[clientId]),
    sid: text("sid"),
    claims,
  };
}
