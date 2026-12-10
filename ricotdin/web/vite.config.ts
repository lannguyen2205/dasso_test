import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Ricotdin runs on :3004 (App A :3001, App B :3002, App C :3003). The port is part of the
// redirect URI registered on the Keycloak client, so fail instead of silently picking another one.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 3004, strictPort: true },
  preview: { port: 3004, strictPort: true },
});
