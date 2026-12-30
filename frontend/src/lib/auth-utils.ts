import { redirect } from "@tanstack/react-router";

export interface UserInfo {
  expires_at?: string;
  username: string;
  roles: string[];
  supplierId?: string;
  supplierName?: string;
  store_id?: string;
  store_code?: string;
  storeId?: string;
  storeCode?: string;
  employee_id?: string;
  full_name?: string;
  page_permissions?: Record<string, "NONE" | "READ" | "WRITE">;
  page_aliases?: Record<string, string[]>;
  account_source?: string;
}

const AUTH_SESSION_KEY = "auth_session_present";
const LEGACY_AUTH_TOKEN_KEY = "auth_token";
const USER_INFO_KEY = "user_info";

function normalizeRole(role: string): string {
  return role.trim().toUpperCase();
}

function getActiveStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  if (localStorage.getItem(AUTH_SESSION_KEY)) return localStorage;
  if (sessionStorage.getItem(AUTH_SESSION_KEY)) return sessionStorage;
  return null;
}

export function storeAuthSession(user: UserInfo, rememberMe: boolean): void {
  if (typeof window === "undefined") return;
  clearAuthSession();
  const storage = rememberMe ? localStorage : sessionStorage;
  // Store a UI marker only; the session credential stays in an HttpOnly cookie.
  storage.setItem(AUTH_SESSION_KEY, "true");
  storage.setItem(USER_INFO_KEY, JSON.stringify(user));
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem(AUTH_SESSION_KEY);
    storage.removeItem(LEGACY_AUTH_TOKEN_KEY);
    storage.removeItem(USER_INFO_KEY);
  }
}

export function getUserInfo(): UserInfo | null {
  const info = getActiveStorage()?.getItem(USER_INFO_KEY);
  if (!info) return null;
  try {
    const user = JSON.parse(info) as Partial<UserInfo>;
    if (
      typeof user.username !== "string" ||
      !Array.isArray(user.roles) ||
      !user.roles.every((role) => typeof role === "string")
    ) {
      return null;
    }

    if (user.expires_at && Date.parse(user.expires_at) <= Date.now()) {
      clearAuthSession();
      return null;
    }
    return {
      ...user,
      roles: user.roles.map(normalizeRole),
    } as UserInfo;
  } catch {
    return null;
  }
}

export function hasRole(roles: string[] | string): boolean {
  const user = getUserInfo();
  if (!user) return false;
  const userRoles = user.roles.map(normalizeRole);
  if (userRoles.includes("ADMIN") || userRoles.includes("SUPERUSER")) return true;
  const requiredRoles = (Array.isArray(roles) ? roles : [roles]).map(normalizeRole);
  return requiredRoles.some((role) => userRoles.includes(role));
}

export function getRequiredRolesForPath(pathname: string): string[] | null {
  if (pathname.startsWith("/admin")) return ["ADMIN", "SUPERUSER"];
  if (pathname === "/procurement/reports") return ["PROCUREMENT", "FINANCE", "ADMIN", "SUPERUSER"];
  if (
    pathname.startsWith("/procurement") ||
    pathname === "/master-data" ||
    pathname === "/new-supplier"
  )
    return ["PROCUREMENT", "MANAGER", "ADMIN", "SUPERUSER"];
  if (pathname.startsWith("/finance")) return ["FINANCE", "ADMIN", "SUPERUSER"];
  if (pathname.startsWith("/supplier/asns/")) return ["SUPPLIER"];
  if (
    pathname.startsWith("/supplier") ||
    pathname === "/supplier-dashboard" ||
    pathname === "/submit-quotation"
  )
    return ["SUPPLIER", "PROCUREMENT", "MANAGER", "ADMIN", "SUPERUSER"];
  if (pathname.startsWith("/assembly"))
    return ["ASSEMBLY", "ASSEMBLY_MANAGER", "ADMIN", "SUPERUSER"];
  if (pathname === "/dispatch")
    return ["DISPATCH", "DISPATCH_MANAGER", "PROCUREMENT", "PROCUREMENT_MANAGER", "PROCUREMENT_OFFICER", "WAREHOUSE", "WAREHOUSE_MANAGER", "ADMIN", "SUPERUSER"];
  // These outbound gate screens use a dispatch-prefixed URL, but are operated
  // from the gate-security sidebar. Keep them ahead of the broader dispatch
  // route match so gate users are not redirected back to their dashboard.
  if (pathname === "/dispatch-gate-exit" || pathname === "/dispatch-gate-out")
    return ["GATE_SECURITY", "GATE_OPERATOR", "ADMIN", "SUPERUSER"];
  if (pathname.startsWith("/dispatch") || pathname.startsWith("/dispatch-"))
    return ["DISPATCH", "DISPATCH_MANAGER", "DISPATCH_OFFICER", "DISPATCH_OPERATOR", "ADMIN", "SUPERUSER"];
  if (
    pathname === "/gate-dashboard" ||
    pathname === "/gate-entry" ||
    pathname === "/vehicle-queue" ||
    pathname === "/vehicle-exit" ||
    pathname === "/unscheduled-arrivals"
  )
    return ["GATE_SECURITY", "GATE_OPERATOR", "WAREHOUSE", "WAREHOUSE_MANAGER", "DISPATCH", "ADMIN", "SUPERUSER"];
  if (pathname === "/grn" || pathname === "/receiving")
    return ["GRN", "GRN_MANAGER", "RECEIVING", "WAREHOUSE", "ADMIN", "SUPERUSER"];
  // Store staff handle their assembly pickups in My Store; the server denies them these pages.
  if (
    pathname === "/warehouse/stores" ||
    pathname === "/warehouse/assembly-requisitions" ||
    pathname === "/warehouse/assembly-orders"
  )
    return ["WAREHOUSE", "WAREHOUSE_MANAGER", "ADMIN", "SUPERUSER"];
  if (pathname === "/warehouse/quarantine")
    return ["WAREHOUSE", "WAREHOUSE_MANAGER", "GRN", "QUALITY", "ADMIN", "SUPERUSER"];
  if (
    pathname.startsWith("/warehouse") ||
    pathname === "/warehouse-dashboard" ||
    pathname === "/dock-management" ||
    pathname === "/dock-master" ||
    pathname === "/inventory" ||
    pathname === "/putaway-tasks" ||
    pathname === "/reports"
  )
    return [
      "WAREHOUSE",
      "WAREHOUSE_MANAGER",
      "STORE_MANAGER",
      "STORE_KEEPER",
      "ADMIN",
      "SUPERUSER",
    ];
  if (pathname === "/damage-claims")
    return ["SUPPLIER", "PROCUREMENT", "WAREHOUSE", "GATE_SECURITY", "ADMIN", "SUPERUSER"];
  if (pathname === "/my-store")
    return ["STORE_MANAGER", "STORE_KEEPER", "ADMIN", "SUPERUSER"];
  return null;
}

export function requireRouteAccess(pathname: string): void {
  requireAuth();
  if (pathname === "/access-denied") return;
  const requiredRoles = getRequiredRolesForPath(pathname);
  if (requiredRoles && !hasRole(requiredRoles)) {
    throw redirect({ to: getDefaultRouteForUser(getUserInfo()) as any });
  }
  if (!hasPageAccess(pathname, "READ")) {
    throw redirect({ to: "/access-denied" as any });
  }
}

/** Whether the signed-in user may open a page; mirrors requireRouteAccess without redirecting. */
export function canOpenPath(pathname: string): boolean {
  const requiredRoles = getRequiredRolesForPath(pathname);
  return (!requiredRoles || hasRole(requiredRoles)) && hasPageAccess(pathname, "READ");
}

export function isAuthenticated(): boolean {
  const user = getUserInfo();
  return Boolean(getActiveStorage()?.getItem(AUTH_SESSION_KEY) && user);
}

/**
 * Returns an in-app location only. This prevents a login URL such as
 * `/login?redirect=https://example.com` from sending users off-site.
 */
export function getSafeRedirectPath(redirectPath: unknown): string | null {
  if (
    typeof redirectPath !== "string" ||
    !redirectPath.startsWith("/") ||
    redirectPath.startsWith("//")
  ) {
    return null;
  }

  return redirectPath;
}

export function getDefaultRouteForUser(user = getUserInfo()): string {
  const home = getRoleHome(user);
  if (!user || hasPageAccess(home, "READ", user)) return home;
  const firstAllowed = Object.keys(user.page_permissions || {}).find((page) =>
    hasPageAccess(page, "READ", user),
  );
  return firstAllowed || "/access-denied";
}

function getRoleHome(user: UserInfo | null): string {
  const roles = user?.roles || [];
  // Route by explicit permissions only. Username-based routing can send users
  // such as `storemanager` to a dashboard they cannot access, causing a
  // redirect loop between the route guard and this fallback.
  if (roles.includes("ADMIN") || roles.includes("SUPERUSER")) return "/admin/users";
  if (roles.includes("FINANCE")) return "/finance-dashboard";
  if (roles.includes("PROCUREMENT")) return "/procurement-dashboard";
  if (roles.includes("MANAGER")) return "/manager-dashboard";
  if (roles.includes("GATE_SECURITY")) return "/gate-entry";
  if (roles.includes("SUPPLIER")) return "/submit-quotation";
  if (roles.includes("WAREHOUSE") || roles.includes("WAREHOUSE_MANAGER")) return "/warehouse-dashboard";
  if (roles.includes("QUALITY")) return "/warehouse/quarantine";
  if (roles.includes("ASSEMBLY_MANAGER") || roles.includes("ASSEMBLY") || roles.includes("ASSEMBLY_OPERATOR")) return "/assembly-dashboard";
  if (roles.includes("DISPATCH") || roles.includes("DISPATCH_MANAGER") || roles.includes("DISPATCH_OFFICER") || roles.includes("DISPATCH_OPERATOR")) return "/dispatch";
  if (roles.includes("STORE_MANAGER") || roles.includes("STORE_KEEPER"))
    return "/my-store";
  if (roles.some((role) => ["GRN", "GRN_MANAGER", "OPERATIONS_MANAGER", "RECEIVING"].includes(role))) {
    return "/grn";
  }
  return "/access-denied";
}

export function requireAuth() {
  if (typeof window === "undefined") return;
  if (!isAuthenticated()) {
    throw redirect({
      to: "/login",
      search: {
        redirect: window.location.pathname,
      },
    });
  }
}

export function requireRole(roles: string[] | string) {
  if (typeof window === "undefined") return;
  requireAuth();
  if (!hasRole(roles)) {
    // If they are authenticated but don't have the role, send them to their primary dashboard
    const user = getUserInfo();
    const primaryRole = user?.roles[0];

    throw redirect({ to: getDefaultRouteForUser(user) as any });
  }
}

// Open to every signed-in user regardless of page access.
const SHARED_PAGES = ["/notifications", "/settings", "/access-denied"];

/** Page access saved by an administrator. Accounts without any keep their role's access. */
export function getPageAccess(
  pathname: string,
  user: UserInfo | null = getUserInfo(),
): "NONE" | "READ" | "WRITE" {
  if (!user) return "NONE";
  const permissions = user.page_permissions || {};
  if (
    user.roles.includes("ADMIN") ||
    user.roles.includes("SUPERUSER") ||
    Object.keys(permissions).length === 0 ||
    SHARED_PAGES.includes(pathname)
  )
    return "WRITE";
  // The most specific page (or one of its detail routes) decides.
  let best = "";
  let access: "NONE" | "READ" | "WRITE" = "NONE";
  for (const [page, level] of Object.entries(permissions)) {
    for (const base of [page, ...(user.page_aliases?.[page] || [])]) {
      if (pathname !== base && !pathname.startsWith(`${base}/`)) continue;
      if (base.length > best.length || (base === best && level === "WRITE")) {
        best = base;
        access = level;
      }
    }
  }
  return access;
}

export function hasPageAccess(
  pathname: string,
  requested: "READ" | "WRITE" = "READ",
  user: UserInfo | null = getUserInfo(),
): boolean {
  const access = getPageAccess(pathname, user);
  return access === "WRITE" || (requested === "READ" && access === "READ");
}
