// Per-app settings. App A / App B (Next.js) and App C (Vite) have the same file with their own values.
export const appConfig = {
  name: "Risk Tracker",
  keycloak: {
    url: import.meta.env.VITE_KEYCLOAK_URL ?? "http://localhost:8080",
    realm: import.meta.env.VITE_KEYCLOAK_REALM ?? "dasso",
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? "risk-tracker",
  },
  serverUrl: (import.meta.env.VITE_SERVER_URL ?? "http://localhost:4003").replace(/\/+$/, ""),
  otherApps: [
    { name: "App A", url: import.meta.env.VITE_APP_A_URL ?? "http://localhost:3001" },
    { name: "App B", url: import.meta.env.VITE_APP_B_URL ?? "http://localhost:3002" },
  ],
};
