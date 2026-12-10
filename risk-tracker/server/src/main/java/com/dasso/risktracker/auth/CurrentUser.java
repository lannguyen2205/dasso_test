package com.dasso.risktracker.auth;

import java.util.Set;
import java.util.UUID;

/**
 * The account behind the current request.
 *
 * @param id     id of the account in this app's {@code users} table, whichever way it logged in
 * @param roles  roles of this session: the account's own roles for a local login, the roles
 *               in the Keycloak token for an SSO login
 * @param source who issued the bearer token
 */
public record CurrentUser(UUID id, String email, Set<String> roles, Source source) {

    public enum Source {
        LOCAL,
        KEYCLOAK
    }
}
