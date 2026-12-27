// Per-app settings. App A / App B (Next.js) have the same file with their own values.
export const appConfig = {
  name: "App C",
  keycloak: {
    url: import.meta.env.VITE_KEYCLOAK_URL ?? "http://localhost:8080",
    realm: import.meta.env.VITE_KEYCLOAK_REALM ?? "dasso",
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? "app-c",
  },
  otherApps: [
    { name: "App A", url: import.meta.env.VITE_APP_A_URL ?? "http://localhost:3001" },
    { name: "App B", url: import.meta.env.VITE_APP_B_URL ?? "http://localhost:3002" },
  ],
};
