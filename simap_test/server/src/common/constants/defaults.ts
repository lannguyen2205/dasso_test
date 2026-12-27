/**
 * Application Default Configurations and Fallback Constants
 * Follows Bunny Cove Project Rule: Zero hard-coded paths or URLs in services/controllers.
 */
export const AppDefaults = {
  APP: {
    PORT: 4003,
    NAME: "DaSSO Backend Simap",
    SERVICE_ID: "server-simap",
    DEFAULT_CLIENT_ORIGIN: "http://localhost:3010",
  },
  AUTH: {
    OTP_TTL_SECONDS: 300, // 5 minutes validity
    MAX_OTP_ATTEMPTS: 5,
    generateOtp(): string {
      return Math.floor(100000 + Math.random() * 900000).toString();
    },
  },
  KEYCLOAK: {
    URL: "http://localhost:8080",
    REALM: "dasso",
    CLIENT_ID: "simap-test",
    ADMIN_CLIENT_ID: "dasso-admin-api",
    SET_PASSWORD_LINK_LIFESPAN_SECONDS: 43200, // 12 hours
  },
  AVATAR: {
    DEFAULT_AVATAR_URL: "https://api.dicebear.com/7.x/bottts/png?seed=dasso-simap",
    getAvatarUrl(seed: string): string {
      return `https://api.dicebear.com/7.x/bottts/png?seed=${encodeURIComponent(seed)}`;
    },
  },
} as const;
