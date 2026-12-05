import {
  readPersistentValue,
  writePersistentValue,
} from "@/lib/native-storage";

const LAST_ROUTE_KEY = "logixzen.lastRoute";
export const DEFAULT_APP_ROUTE = "/playground";

const RESTORABLE_PREFIXES = [
  "/playground",
  "/databases",
  "/engines",
  "/schema",
  "/import",
  "/learn",
  "/notes",
  "/progress",
  "/settings",
];

export function isRestorableRoute(pathname: string): boolean {
  if (!pathname || pathname === "/" || pathname.startsWith("/setup")) {
    return false;
  }
  return RESTORABLE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function normalizeRestorableRoute(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_APP_ROUTE;
  const trimmed = raw.trim();
  const qIndex = trimmed.indexOf("?");
  const pathname = qIndex === -1 ? trimmed : trimmed.slice(0, qIndex);
  if (!isRestorableRoute(pathname)) return DEFAULT_APP_ROUTE;
  return trimmed;
}

export async function loadSavedRoute(): Promise<string> {
  if (typeof window === "undefined") return DEFAULT_APP_ROUTE;
  try {
    const value = await readPersistentValue(LAST_ROUTE_KEY);
    return normalizeRestorableRoute(value);
  } catch {
    return DEFAULT_APP_ROUTE;
  }
}

export function saveLastRoute(route: string): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeRestorableRoute(route);
  void writePersistentValue(LAST_ROUTE_KEY, normalized).catch(() => undefined);
}
