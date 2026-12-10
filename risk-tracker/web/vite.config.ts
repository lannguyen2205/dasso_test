import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Risk Tracker runs on :3005 (App A :3001, App B :3002, App C :3003). The port is part of
// the redirect URI registered on the Keycloak client and of the backend's CORS origin, so
// fail instead of silently picking another one.
export default defineConfig({
  plugins: [react()],
  server: { port: 3005, strictPort: true },
  preview: { port: 3005, strictPort: true },
});
