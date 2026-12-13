// Per-app settings. App A / App B (Next.js) and the other Vite apps have the same file with their own values.
export const appConfig = {
  name: "Calechip",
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
    url: import.meta.env.VITE_KEYCLOAK_URL ?? "http://localhost:8080",
    realm: import.meta.env.VITE_KEYCLOAK_REALM ?? "dasso",
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? "calechip",
  },
  // The whole backend: Supabase Auth, the auto-generated table API and the Edge Functions
  supabase: {
    url: import.meta.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321",
    // Public by design (RLS guards the data). The default is the fixed key of every local CLI stack.
    publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH",
    mailUrl: import.meta.env.VITE_SUPABASE_MAIL_URL ?? "http://127.0.0.1:54324",
  },
  otherApps: [
    { name: "App A", url: import.meta.env.VITE_APP_A_URL ?? "http://localhost:3001" },
    { name: "App B", url: import.meta.env.VITE_APP_B_URL ?? "http://localhost:3002" },
    { name: "App C", url: import.meta.env.VITE_APP_C_URL ?? "http://localhost:3003" },
  ],
};
