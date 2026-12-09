"use client";

import { useEffect, type ReactNode } from "react";
import { useAuth } from "./AuthProvider.js";

export interface RequireAuthProps {
  children?: ReactNode;
  /** Require at least one of these roles (realm role or role on this app's client). */
  roles?: string[];
  /** Shown while Keycloak is starting, and while redirecting to the login page. */
  loading?: ReactNode;
  /** Shown to visitors who are not logged in (and when Keycloak cannot be reached). */
  fallback?: ReactNode;
  /** Shown to logged-in users who have none of `roles`. */
  forbidden?: ReactNode;
  /** Send anonymous visitors to the Keycloak login page instead of rendering `fallback`. */
  redirectToLogin?: boolean;
}

/** Renders `children` only for a logged-in user (optionally with one of `roles`). */
export function RequireAuth({
  children,
  roles,
  loading = null,
  fallback = null,
  forbidden = null,
  redirectToLogin = false,
}: RequireAuthProps) {
  const { status, login, hasRole } = useAuth();
  const mustRedirect = redirectToLogin && status === "anonymous";

  useEffect(() => {
    if (mustRedirect) void login().catch(() => {});
  }, [mustRedirect, login]);

  if (status === "loading" || mustRedirect) return <>{loading}</>;
  if (status !== "authenticated") return <>{fallback}</>;
  if (roles && roles.length > 0 && !roles.some(hasRole)) return <>{forbidden}</>;
  return <>{children}</>;
}
