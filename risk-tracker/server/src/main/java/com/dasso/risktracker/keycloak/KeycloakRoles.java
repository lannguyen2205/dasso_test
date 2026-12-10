package com.dasso.risktracker.keycloak;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import org.springframework.security.oauth2.jwt.Jwt;

/** Reads roles from a Keycloak access token, the same way {@code @dassoauth/auth} does in the browser. */
public final class KeycloakRoles {

    // Roles Keycloak adds to every user; they carry no meaning for the apps.
    private static final Set<String> BUILT_IN = Set.of("offline_access", "uma_authorization");

    private KeycloakRoles() {}

    /** Realm roles plus the roles granted on this app's own client. */
    public static Set<String> of(Jwt jwt, String clientId) {
        Set<String> roles = new LinkedHashSet<>();
        addRoles(roles, jwt.getClaim("realm_access"));
        if (jwt.getClaim("resource_access") instanceof Map<?, ?> resourceAccess) {
            addRoles(roles, resourceAccess.get(clientId));
        }
        return Set.copyOf(roles);
    }

    private static void addRoles(Set<String> target, Object access) {
        if (access instanceof Map<?, ?> map && map.get("roles") instanceof Collection<?> roles) {
            for (Object role : roles) {
                if (role instanceof String name && !name.startsWith("default-roles") && !BUILT_IN.contains(name)) {
                    target.add(name);
                }
            }
        }
    }
}
