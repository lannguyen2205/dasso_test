import { AuthProvider } from "@dassoauth/auth/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { appConfig } from "./app.config";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider config={appConfig.keycloak}>
      <App />
    </AuthProvider>
  </StrictMode>,
);
