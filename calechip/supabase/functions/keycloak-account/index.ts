// POST /functions/v1/keycloak-account — gives the logged-in local account a Keycloak user, so the
// same person can also log in through SSO. Port of create_keycloak_account in ricotdin/server.
import { bearer, HttpError, ok, serve } from "../_shared/http.ts";
import * as keycloak from "../_shared/keycloak.ts";
import { authenticateLocal, updateProfile } from "../_shared/supabase.ts";

serve("POST", async (req) => {
  const token = bearer(req);
  if (keycloak.isKeycloakToken(token)) {
    throw new HttpError(403, "forbidden", "Chỉ tài khoản nội bộ mới tạo được user Keycloak");
  }
  // The email comes from the caller's own profile, never from the request body
  const { profile } = await authenticateLocal(token);

  const headers = await keycloak.adminHeaders();
  const { id: keycloakUserId, created } = await keycloak.ensureUser(headers, profile.email, profile.display_name);
  if (profile.keycloak_user_id !== keycloakUserId) {
    await updateProfile(profile.id, { keycloak_user_id: keycloakUserId });
  }
  const result = { keycloakUserId, email: profile.email, created };

  // Password already set on Keycloak (e.g. the link was finished in another tab): linked, no email
  if (await keycloak.hasPassword(headers, keycloakUserId)) {
    await updateProfile(profile.id, { linked_sso: true });
    return ok("keycloak_already_linked", {
      ...result,
      isLinkedSSO: true,
      passwordEmailSent: false,
      passwordEmailError: null,
    });
  }

  // A failed email must not hide the fact that the Keycloak user now exists
  const emailError = await keycloak.sendSetPasswordEmail(headers, keycloakUserId);
  return ok(created ? "keycloak_user_created" : "keycloak_password_email_sent", {
    ...result,
    isLinkedSSO: false,
    passwordEmailSent: emailError === null,
    passwordEmailError: emailError,
  });
});
