use std::collections::HashMap;

use serde::Deserialize;

/// Claims of a Keycloak access token that this app reads.
#[derive(Debug, Clone, Deserialize)]
pub struct KeycloakClaims {
    pub iss: String,
    /// Keycloak user id
    pub sub: String,
    pub exp: i64,
    /// Client the token was issued to
    pub azp: Option<String>,
    /// SSO session id, shared by every app logged in through the same session
    pub sid: Option<String>,
    /// "Bearer" for access tokens (ID tokens say "ID")
    pub typ: Option<String>,
    pub email: Option<String>,
    pub email_verified: Option<bool>,
    pub name: Option<String>,
    pub preferred_username: Option<String>,
    pub realm_access: Option<Access>,
    #[serde(default)]
    pub resource_access: HashMap<String, Access>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Access {
    #[serde(default)]
    pub roles: Vec<String>,
}

// Roles Keycloak gives every user; they carry no meaning for the apps.
const BUILT_IN_ROLES: [&str; 2] = ["offline_access", "uma_authorization"];

impl KeycloakClaims {
    /// Realm roles plus the roles granted on `client_id`, the same way `@dassoauth/auth` reads
    /// them in the browser (Keycloak's built-in roles left out).
    pub fn roles(&self, client_id: &str) -> Vec<String> {
        let realm = self.realm_access.iter().flat_map(|a| &a.roles);
        let client = self.resource_access.get(client_id).into_iter().flat_map(|a| &a.roles);
        let mut roles: Vec<String> = Vec::new();
        for role in realm.chain(client) {
            let built_in = role.starts_with("default-roles") || BUILT_IN_ROLES.contains(&role.as_str());
            if !built_in && !roles.contains(role) {
                roles.push(role.clone());
            }
        }
        roles
    }

    pub fn display_name(&self) -> Option<String> {
        self.name.clone().filter(|n| !n.trim().is_empty()).or_else(|| self.preferred_username.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roles_skip_built_ins_and_merge_client_roles() {
        let claims: KeycloakClaims = serde_json::from_value(serde_json::json!({
            "iss": "i", "sub": "s", "exp": 0,
            "realm_access": { "roles": ["default-roles-dasso", "offline_access", "uma_authorization", "admin"] },
            "resource_access": { "cert-tracker": { "roles": ["auditor", "admin"] }, "app-a": { "roles": ["other"] } }
        }))
        .unwrap();
        assert_eq!(claims.roles("cert-tracker"), ["admin", "auditor"]);
    }
}
