import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// App C runs on :3003 (App A :3001, App B :3002). The port is part of the redirect URI
// registered on the Keycloak client, so fail instead of silently picking another one.
export default defineConfig({
  plugins: [react()],
  server: { port: 3003, strictPort: true },
  preview: { port: 3003, strictPort: true },
});
