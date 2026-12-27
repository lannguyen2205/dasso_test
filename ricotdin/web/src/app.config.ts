// Per-app settings. App A / App B (Next.js) and App C (Vite) have the same file with their own values.
export const appConfig = {
  name: "Ricotdin",
  // Tailwind classes for this app's accent color
  accent: {
    button: "bg-teal-600 hover:bg-teal-500 focus-visible:outline-teal-600",
    badge: "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
    border: "border-teal-500",
    text: "text-teal-600 dark:text-teal-400",
    ring: "focus:ring-teal-500",
    soft: "bg-teal-50/70 border-teal-100 dark:border-teal-900/50 dark:bg-teal-950/20",
    outline:
      "border-teal-500/30 bg-teal-500/10 text-teal-700 hover:bg-teal-500/20 dark:border-teal-400/30 dark:bg-teal-400/10 dark:text-teal-300 dark:hover:bg-teal-400/20",
  },
  keycloak: {
    url: import.meta.env.VITE_KEYCLOAK_URL ?? "http://localhost:8080",
    realm: import.meta.env.VITE_KEYCLOAK_REALM ?? "dasso",
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? "app-ricotdin",
  },
  // FastAPI backend
  serverUrl: import.meta.env.VITE_SERVER_URL ?? "http://localhost:4004",
  otherApps: [
    { name: "App A", url: import.meta.env.VITE_APP_A_URL ?? "http://localhost:3001" },
    { name: "App B", url: import.meta.env.VITE_APP_B_URL ?? "http://localhost:3002" },
    { name: "App C", url: import.meta.env.VITE_APP_C_URL ?? "http://localhost:3003" },
  ],
};
