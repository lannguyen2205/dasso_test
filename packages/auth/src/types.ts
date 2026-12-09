export interface AuthConfig {
  /** Keycloak base URL, e.g. `https://sso.example.com`. */
  url: string;
  realm: string;
  /** Public OIDC client registered for this app in the realm. */
  clientId: string;
  /**
   * Path (on the app's own origin) of the silent check-sso page. The file ships with
   * this package: run `npx dasso-auth init` to copy it into `public/`.
   * Pass `false` to skip the silent check (users are anonymous until they click login).
   * @default "/silent-check-sso.html"
   */
  silentCheckSsoPath?: string | false;
  /**
   * Refresh the access token when it expires within this many seconds.
   * @default 30
   */
  minTokenValidity?: number;
}

export interface AuthUser {
  /** The token's `sub` claim: the stable Keycloak user id. */
  id: string;
  email?: string;
  emailVerified?: boolean;
  username?: string;
  /** `name`, falling back to `preferred_username`, then `email`. */
  displayName?: string;
  /** Realm roles, without Keycloak's built-in ones (`default-roles-*`, `offline_access`, ...). */
  roles: string[];
  /** Roles granted on this app's own client (`resource_access[clientId].roles`). */
  clientRoles: string[];
  /** Keycloak session id, shared by every app logged in through the same SSO session. */
  sid?: string;
  /** Raw access-token claims, for anything not mapped above. */
  claims: Record<string, unknown>;
}

export type AuthState =
  | { status: "loading" }
  | { status: "error"; error: Error }
  | { status: "anonymous" }
  | { status: "authenticated"; user: AuthUser; token: string };

export type AuthStatus = AuthState["status"];

export interface LoginOptions {
  /** Where Keycloak sends the user back to. Defaults to the current URL. */
  redirectUri?: string;
  loginHint?: string;
  /** Skip the Keycloak login page and go straight to this identity provider. */
  idpHint?: string;
  locale?: string;
}

export interface LogoutOptions {
  /** Where Keycloak sends the user after logout. Defaults to the current URL. */
  redirectUri?: string;
}

export interface AuthClient {
  readonly config: Readonly<AuthConfig>;
  /**
   * Start Keycloak (silent check-sso + handling the login redirect). Safe to call
   * repeatedly: concurrent and later calls share one initialization. After a failure
   * the next call retries. Browser only.
   */
  init(): Promise<AuthState>;
  getState(): AuthState;
  /** Subscribe to state changes. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  login(options?: LoginOptions): Promise<void>;
  logout(options?: LogoutOptions): Promise<void>;
  /**
   * A valid access token, refreshed first when it is about to expire.
   * `null` when the user is not logged in or the session can no longer be refreshed.
   */
  getToken(): Promise<string | null>;
  /** `fetch` that adds `Authorization: Bearer <token>` when the user is logged in. */
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  /** True when the user has the role as a realm role or as a role on this app's client. */
  hasRole(role: string): boolean;
}
