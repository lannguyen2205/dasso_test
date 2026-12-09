import type Keycloak from "keycloak-js";
import type { AuthClient, AuthConfig, AuthState, LoginOptions, LogoutOptions } from "./types.js";
import { mapClaimsToUser } from "./user.js";

/** Initial state, and the state rendered on the server. One shared reference on purpose. */
export const LOADING_STATE: AuthState = Object.freeze({ status: "loading" });
const ANONYMOUS_STATE: AuthState = Object.freeze({ status: "anonymous" });

const DEFAULT_SILENT_CHECK_SSO_PATH = "/silent-check-sso.html";
const DEFAULT_MIN_TOKEN_VALIDITY = 30;

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  // Older keycloak-js code paths reject with `{ error, error_description }` or nothing at all.
  const details = err as { error_description?: unknown; error?: unknown } | null | undefined;
  const message = details?.error_description ?? details?.error ?? err;
  return new Error(typeof message === "string" && message ? message : "Keycloak initialization failed");
}

function assertConfig(config: AuthConfig): void {
  for (const key of ["url", "realm", "clientId"] as const) {
    if (!config[key]) {
      throw new Error(`@dassoauth/auth: missing required config "${key}"`);
    }
  }
}

export function createAuthClient(config: AuthConfig): AuthClient {
  assertConfig(config);
  const minValidity = config.minTokenValidity ?? DEFAULT_MIN_TOKEN_VALIDITY;
  const silentPath = config.silentCheckSsoPath ?? DEFAULT_SILENT_CHECK_SSO_PATH;

  let state: AuthState = LOADING_STATE;
  const listeners = new Set<() => void>();
  // keycloak-js throws when init() runs twice on one instance, and React StrictMode runs
  // effects twice in dev. The promise is assigned synchronously on the first call, so
  // every caller shares the same single initialized instance.
  let keycloakPromise: Promise<Keycloak> | null = null;

  function setState(next: AuthState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function syncFromKeycloak(kc: Keycloak): void {
    if (kc.authenticated && kc.token && kc.tokenParsed) {
      setState({
        status: "authenticated",
        token: kc.token,
        user: mapClaimsToUser(kc.tokenParsed as Record<string, unknown>, config.clientId),
      });
    } else {
      setState(ANONYMOUS_STATE);
    }
  }

  function start(): Promise<Keycloak> {
    if (typeof window === "undefined") {
      return Promise.reject(new Error("@dassoauth/auth: init() must run in the browser"));
    }
    if (state.status === "error") setState(LOADING_STATE);

    keycloakPromise ??= (async () => {
      // Loaded lazily: keycloak-js touches `window`, so it must stay out of server bundles.
      const { default: KeycloakCtor } = await import("keycloak-js");
      const kc = new KeycloakCtor({
        url: config.url,
        realm: config.realm,
        clientId: config.clientId,
      });

      // A failed refresh is reported through onAuthLogout (session gone) or left for
      // getToken() to surface (network blip), so the rejection itself is not interesting.
      kc.onTokenExpired = () => void kc.updateToken(minValidity).catch(() => {});
      kc.onAuthRefreshSuccess = () => syncFromKeycloak(kc);
      kc.onAuthLogout = () => setState(ANONYMOUS_STATE);

      await kc.init({
        // Picks up an existing Keycloak SSO session (e.g. the user logged in on another
        // app) in a hidden iframe, without showing the login page.
        onLoad: "check-sso",
        ...(silentPath === false
          ? {}
          : {
              silentCheckSsoRedirectUri: new URL(silentPath, window.location.origin).href,
              // When the browser blocks the iframe's cookies, stay anonymous rather than
              // bouncing every visitor through a full-page redirect.
              silentCheckSsoFallback: false,
            }),
        pkceMethod: "S256",
        // The session-status iframe needs third-party cookies, which browsers block.
        checkLoginIframe: false,
      });

      syncFromKeycloak(kc);
      return kc;
    })().catch((err: unknown) => {
      keycloakPromise = null; // allow a retry after a failure
      const error = toError(err);
      setState({ status: "error", error });
      throw error;
    });

    return keycloakPromise;
  }

  async function getToken(): Promise<string | null> {
    const kc = await start();
    if (!kc.authenticated) return null;
    try {
      await kc.updateToken(minValidity);
    } catch {
      // Session ended (keycloak-js already cleared the token) or the refresh request
      // failed. In the second case the current token is still usable until it expires.
      if (!kc.authenticated || !kc.token || kc.isTokenExpired()) return null;
    }
    return kc.token ?? null;
  }

  return {
    config,
    init: () => start().then(() => state),
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async login(options: LoginOptions = {}) {
      const kc = await start();
      await kc.login(options);
    },
    async logout(options: LogoutOptions = {}) {
      const kc = await start();
      await kc.logout(options);
    },
    getToken,
    async fetch(input, init) {
      const token = await getToken();
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return fetch(input, { ...init, headers });
    },
    hasRole(role) {
      return (
        state.status === "authenticated" &&
        (state.user.roles.includes(role) || state.user.clientRoles.includes(role))
      );
    },
  };
}

const clients = new Map<string, AuthClient>();

/**
 * One shared client per Keycloak client in this browser tab. Two clients for the same
 * `clientId` would both try to consume the login redirect, so components that receive
 * a plain config (e.g. `<AuthProvider config>`) go through this instead of
 * `createAuthClient`.
 */
export function getAuthClient(config: AuthConfig): AuthClient {
  // On the server a module-level cache would outlive the request; nothing is initialized
  // there anyway, so hand out a throwaway client.
  if (typeof window === "undefined") return createAuthClient(config);

  const key = [config.url, config.realm, config.clientId].join("|");
  let client = clients.get(key);
  if (!client) {
    client = createAuthClient(config);
    clients.set(key, client);
  }
  return client;
}
