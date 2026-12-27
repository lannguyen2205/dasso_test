import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Calechip runs on :3006 (App A :3001 ... Risk Tracker :3005). The port is part of the
// redirect URI registered on the Keycloak client, so fail instead of silently picking another one.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 3006, strictPort: true },
  preview: { port: 3006, strictPort: true },
});
