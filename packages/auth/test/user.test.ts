import { describe, expect, it } from "vitest";
import { mapClaimsToUser } from "../src/user.js";

const claims = {
  sub: "8d1f-user-id",
  email: "lan@example.com",
  email_verified: true,
  preferred_username: "lan",
  name: "Lan Nguyen",
  sid: "session-1",
  realm_access: { roles: ["default-roles-dasso", "offline_access", "uma_authorization", "admin"] },
  resource_access: {
    "app-a": { roles: ["editor"] },
    account: { roles: ["manage-account"] },
  },
};

describe("mapClaimsToUser", () => {
  it("maps the standard claims", () => {
    expect(mapClaimsToUser(claims, "app-a")).toMatchObject({
      id: "8d1f-user-id",
      email: "lan@example.com",
      emailVerified: true,
      username: "lan",
      displayName: "Lan Nguyen",
      sid: "session-1",
    });
  });

  it("drops Keycloak's built-in realm roles", () => {
    expect(mapClaimsToUser(claims, "app-a").roles).toEqual(["admin"]);
  });

  it("only reads client roles of the app's own client", () => {
    expect(mapClaimsToUser(claims, "app-a").clientRoles).toEqual(["editor"]);
    expect(mapClaimsToUser(claims, "app-b").clientRoles).toEqual([]);
  });

  it("falls back to username, then email, for the display name", () => {
    expect(mapClaimsToUser({ sub: "1", preferred_username: "lan", email: "l@x.io" }, "app-a").displayName).toBe("lan");
    expect(mapClaimsToUser({ sub: "1", email: "l@x.io" }, "app-a").displayName).toBe("l@x.io");
  });

  it("leaves missing claims undefined instead of inventing values", () => {
    const user = mapClaimsToUser({ sub: "1" }, "app-a");
    expect(user.email).toBeUndefined();
    expect(user.username).toBeUndefined();
    expect(user.displayName).toBeUndefined();
    expect(user.roles).toEqual([]);
  });

  it("rejects a token without a sub claim", () => {
    expect(() => mapClaimsToUser({ email: "l@x.io" }, "app-a")).toThrow(/no "sub" claim/);
  });
});
