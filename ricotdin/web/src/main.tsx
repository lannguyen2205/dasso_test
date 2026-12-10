import { AuthProvider } from "@dassoauth/auth/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AuthPanel from "./components/AuthPanel";
import { appConfig } from "./app.config";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider config={appConfig.keycloak}>
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-16 dark:bg-black">
        <AuthPanel />
      </main>
    </AuthProvider>
  </StrictMode>,
);
