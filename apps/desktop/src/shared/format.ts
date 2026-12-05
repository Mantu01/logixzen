export const BRIDGE_ERROR = "Desktop bridge unavailable. Run the Electron app.";
export const NO_ENGINE_ERROR =
  "No SQL engine installed — open Engines or Engine Setup to install SQLite, PostgreSQL, MySQL, or SQL Server.";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function slugify(value: string, fallback = "db"): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || fallback
  );
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val < 10 ? val.toFixed(1) : Math.round(val)} ${units[i]}`;
}

export function formatDate(isoString?: string): string {
  if (!isoString) return "—";
  try {
    const d = new Date(isoString);
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return isoString;
  }
}

export function unwrapCodeFence(text: string): string {
  const cleaned = text.replace(/^\uFEFF/, "").trim();
  const fence = /^```(?:[a-zA-Z0-9_-]+)?\s*\r?\n([\s\S]*?)\r?\n?```$/i.exec(
    cleaned,
  );
  return fence ? fence[1]!.trim() : cleaned;
}