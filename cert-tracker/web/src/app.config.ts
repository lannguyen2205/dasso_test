// Per-app settings. The other mock apps have the same file with their own values.
// NEXT_PUBLIC_* variables are inlined into the browser bundle when the app is built / started.
export const appConfig = {
  name: "Cert Tracker",
  // Tailwind classes for this app's accent color
  accent: {
    button: "bg-violet-600 hover:bg-violet-500 focus-visible:outline-violet-600",
    badge: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
    border: "border-violet-500",
    text: "text-violet-600 dark:text-violet-400",
    ring: "focus:ring-violet-500",
    soft: "bg-violet-50/70 border-violet-100 dark:border-violet-900/50 dark:bg-violet-950/20",
    outline:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 dark:border-violet-400/30 dark:bg-violet-400/10 dark:text-violet-300 dark:hover:bg-violet-400/20",
  },
  keycloak: {
    url: process.env.NEXT_PUBLIC_KEYCLOAK_URL ?? "http://localhost:8080",
    realm: process.env.NEXT_PUBLIC_KEYCLOAK_REALM ?? "dasso",
    clientId: process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID ?? "cert-tracker",
  },
  // Rust (Axum) backend
  serverUrl: process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4005",
  otherApps: [
    { name: "App A", url: process.env.NEXT_PUBLIC_APP_A_URL ?? "http://localhost:3001" },
    { name: "App B", url: process.env.NEXT_PUBLIC_APP_B_URL ?? "http://localhost:3002" },
    { name: "Risk Tracker", url: process.env.NEXT_PUBLIC_RISK_TRACKER_URL ?? "http://localhost:3005" },
  ],
};
