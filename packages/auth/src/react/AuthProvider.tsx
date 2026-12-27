"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { getAuthClient, LOADING_STATE } from "../client.js";
import type { AuthClient, AuthConfig, AuthState, AuthStatus, AuthUser } from "../types.js";

const AuthContext = createContext<AuthClient | null>(null);

export type AuthProviderProps = { children?: ReactNode } & (
  | { config: AuthConfig; client?: undefined }
  | { client: AuthClient; config?: undefined }
);

/**
 * Starts Keycloak once and shares the session with every component below it.
 * Pass `config` (plain strings, so it can come straight from a Server Component),
 * or a `client` you created yourself with `createAuthClient`.
 */
export function AuthProvider(props: AuthProviderProps) {
  const { url, realm, clientId, silentCheckSsoPath, minTokenValidity } = props.config ?? ({} as Partial<AuthConfig>);
  const explicitClient = props.client;

  const client = useMemo(
    () =>
      explicitClient ??
      getAuthClient({
        url: url ?? "",
        realm: realm ?? "",
        clientId: clientId ?? "",
        silentCheckSsoPath,
        minTokenValidity,
      }),
    [explicitClient, url, realm, clientId, silentCheckSsoPath, minTokenValidity],
  );

  useEffect(() => {
    // A failure is published as the "error" state; nothing more to do with the rejection.
    client.init().catch(() => {});
  }, [client]);

  return <AuthContext.Provider value={client}>{props.children}</AuthContext.Provider>;
}

const getServerState = (): AuthState => LOADING_STATE;

export interface UseAuthResult {
  status: AuthStatus;
  isLoading: boolean;
  isAuthenticated: boolean;
  /** The logged-in user, or `null`. */
  user: AuthUser | null;
  /**
   * The access token as of the last render. For API calls prefer `getToken()` or
   * `fetch()`, which refresh it first when it is about to expire.
   */
  token: string | null;
  /** Why Keycloak could not be started, when `status` is `"error"`. */
  error: Error | null;
  login: AuthClient["login"];
  logout: AuthClient["logout"];
  getToken: AuthClient["getToken"];
  fetch: AuthClient["fetch"];
  hasRole: AuthClient["hasRole"];
  /** Try to start Keycloak again after an error. */
  retry: () => void;
}

export function useAuth(): UseAuthResult {
  const client = useContext(AuthContext);
  if (!client) {
    throw new Error("useAuth() must be used inside <AuthProvider>");
  }
  const state = useSyncExternalStore(client.subscribe, client.getState, getServerState);

  return useMemo(
    () => ({
      status: state.status,
      isLoading: state.status === "loading",
      isAuthenticated: state.status === "authenticated",
      user: state.status === "authenticated" ? state.user : null,
      token: state.status === "authenticated" ? state.token : null,
      error: state.status === "error" ? state.error : null,
      login: client.login,
      logout: client.logout,
      getToken: client.getToken,
      fetch: client.fetch,
      hasRole: client.hasRole,
      retry: () => void client.init().catch(() => {}),
    }),
    [client, state],
  );
}
