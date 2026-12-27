import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Stand-in for keycloak-js: records how it was used and lets a test decide what
// init() / updateToken() do.
type Fake = {
  config: unknown;
  initOptions?: Record<string, unknown>;
  authenticated: boolean;
  token?: string;
  tokenParsed?: Record<string, unknown>;
  onTokenExpired?: () => void;
  onAuthRefreshSuccess?: () => void;
  onAuthLogout?: () => void;
  init: ReturnType<typeof vi.fn>;
  login: ReturnType<typeof vi.fn>;
  logout: ReturnType<typeof vi.fn>;
  updateToken: ReturnType<typeof vi.fn>;
  isTokenExpired: ReturnType<typeof vi.fn>;
};

const fake = vi.hoisted(() => ({
  instances: [] as unknown[],
  initImpl: (async () => false) as (kc: unknown) => Promise<boolean>,
}));

vi.mock("keycloak-js", () => ({
  default: class {
    authenticated = false;
    token?: string;
    tokenParsed?: Record<string, unknown>;
    initOptions?: unknown;
    init = vi.fn(async (options: unknown) => {
      this.initOptions = options;
      return fake.initImpl(this);
    });
    login = vi.fn(async () => {});
    logout = vi.fn(async () => {});
    updateToken = vi.fn(async () => false);
    isTokenExpired = vi.fn(() => false);
    constructor(public config: unknown) {
      fake.instances.push(this);
    }
  },
}));

const { createAuthClient, getAuthClient } = await import("../src/client.js");

const config = { url: "http://kc.local", realm: "dasso", clientId: "app-a" };
const instances = fake.instances as Fake[];

function loggedIn(kc: unknown, token = "token-1") {
  const k = kc as Fake;
  k.authenticated = true;
  k.token = token;
  k.tokenParsed = { sub: "user-1", preferred_username: "lan", realm_access: { roles: ["admin"] } };
  return true;
}

beforeEach(() => {
  instances.length = 0;
  fake.initImpl = async () => false;
  vi.stubGlobal("window", { location: { origin: "http://localhost:3001" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createAuthClient", () => {
  it("rejects an incomplete config", () => {
    expect(() => createAuthClient({ ...config, clientId: "" })).toThrow(/clientId/);
  });

  it("starts in the loading state and becomes anonymous without a session", async () => {
    const client = createAuthClient(config);
    expect(client.getState()).toEqual({ status: "loading" });
    await expect(client.init()).resolves.toEqual({ status: "anonymous" });
  });

  it("initializes keycloak-js once for concurrent and repeated init() calls", async () => {
    const client = createAuthClient(config);
    await Promise.all([client.init(), client.init()]);
    await client.init();
    expect(instances).toHaveLength(1);
    expect(instances[0]!.init).toHaveBeenCalledTimes(1);
  });

  it("uses check-sso with PKCE and the app's own silent check-sso page", async () => {
    await createAuthClient(config).init();
    expect(instances[0]!.config).toEqual(config);
    expect(instances[0]!.initOptions).toMatchObject({
      onLoad: "check-sso",
      pkceMethod: "S256",
      silentCheckSsoRedirectUri: "http://localhost:3001/silent-check-sso.html",
    });
  });

  it("skips the silent check when silentCheckSsoPath is false", async () => {
    await createAuthClient({ ...config, silentCheckSsoPath: false }).init();
    expect(instances[0]!.initOptions).not.toHaveProperty("silentCheckSsoRedirectUri");
  });

  it("publishes the user and token when a session exists", async () => {
    fake.initImpl = async (kc) => loggedIn(kc);
    const client = createAuthClient(config);
    const listener = vi.fn();
    client.subscribe(listener);

    const state = await client.init();

    expect(state).toMatchObject({ status: "authenticated", token: "token-1", user: { id: "user-1", roles: ["admin"] } });
    expect(listener).toHaveBeenCalled();
    expect(client.hasRole("admin")).toBe(true);
    expect(client.hasRole("other")).toBe(false);
  });

  it("publishes the new token after a refresh", async () => {
    fake.initImpl = async (kc) => loggedIn(kc);
    const client = createAuthClient(config);
    await client.init();

    instances[0]!.token = "token-2";
    instances[0]!.onAuthRefreshSuccess!();

    expect(client.getState()).toMatchObject({ status: "authenticated", token: "token-2" });
  });

  it("becomes anonymous when Keycloak ends the session", async () => {
    fake.initImpl = async (kc) => loggedIn(kc);
    const client = createAuthClient(config);
    await client.init();

    instances[0]!.onAuthLogout!();

    expect(client.getState()).toEqual({ status: "anonymous" });
    expect(client.hasRole("admin")).toBe(false);
  });

  it("reports an init failure as the error state and retries with a fresh instance", async () => {
    fake.initImpl = async () => {
      throw { error: "timeout", error_description: "Keycloak unreachable" };
    };
    const client = createAuthClient(config);
    await expect(client.init()).rejects.toThrow("Keycloak unreachable");
    expect(client.getState()).toMatchObject({ status: "error" });

    fake.initImpl = async () => false;
    await expect(client.init()).resolves.toEqual({ status: "anonymous" });
    expect(instances).toHaveLength(2);
  });

  describe("getToken", () => {
    it("returns null for an anonymous visitor", async () => {
      await expect(createAuthClient(config).getToken()).resolves.toBeNull();
    });

    it("refreshes before returning the token", async () => {
      fake.initImpl = async (kc) => loggedIn(kc);
      const client = createAuthClient({ ...config, minTokenValidity: 60 });
      await client.init();
      instances[0]!.updateToken.mockImplementation(async () => {
        instances[0]!.token = "token-2";
        return true;
      });

      await expect(client.getToken()).resolves.toBe("token-2");
      expect(instances[0]!.updateToken).toHaveBeenCalledWith(60);
    });

    it("keeps using the current token when a refresh fails but it has not expired", async () => {
      fake.initImpl = async (kc) => loggedIn(kc);
      const client = createAuthClient(config);
      await client.init();
      instances[0]!.updateToken.mockRejectedValue(new Error("network"));

      await expect(client.getToken()).resolves.toBe("token-1");
    });

    it("returns null when a refresh fails and the token has expired", async () => {
      fake.initImpl = async (kc) => loggedIn(kc);
      const client = createAuthClient(config);
      await client.init();
      instances[0]!.updateToken.mockRejectedValue(new Error("network"));
      instances[0]!.isTokenExpired.mockReturnValue(true);

      await expect(client.getToken()).resolves.toBeNull();
    });
  });

  describe("fetch", () => {
    it("adds the bearer token and keeps the caller's headers", async () => {
      fake.initImpl = async (kc) => loggedIn(kc);
      const fetchMock = vi.fn(async () => new Response("ok"));
      vi.stubGlobal("fetch", fetchMock);
      const client = createAuthClient(config);

      await client.fetch("http://api.local/me", { headers: { "X-Trace": "1" } });

      const headers = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Headers;
      expect(headers.get("Authorization")).toBe("Bearer token-1");
      expect(headers.get("X-Trace")).toBe("1");
    });

    it("sends no Authorization header for an anonymous visitor", async () => {
      const fetchMock = vi.fn(async () => new Response("ok"));
      vi.stubGlobal("fetch", fetchMock);

      await createAuthClient(config).fetch("http://api.local/public");

      const headers = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Headers;
      expect(headers.has("Authorization")).toBe(false);
    });
  });
});

describe("getAuthClient", () => {
  it("returns the same client for the same Keycloak client", () => {
    expect(getAuthClient(config)).toBe(getAuthClient({ ...config }));
    expect(getAuthClient({ ...config, clientId: "app-b" })).not.toBe(getAuthClient(config));
  });
});
