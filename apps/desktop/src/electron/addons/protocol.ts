import { protocol } from "electron";
import { promises as fsPromises } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { ADDON_ID_RE, isSafeRelativePath } from "./manifest";
import { versionDir } from "./paths";

export const ADDON_SCHEME = "logixzen-addon";

const MIME_BY_EXT: ReadonlyMap<string, string> = new Map([
  [".js", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".json", "application/json; charset=utf-8"],
  [".wasm", "application/wasm"],
]);

function responseWithStatus(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function registerAddonProtocol(
  getActiveVersion: (id: string) => string | null,
): void {
  protocol.handle(ADDON_SCHEME, async (request) => {
    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return responseWithStatus(400, "Bad URL");
    }

    const addonId = parsed.hostname;
    if (!ADDON_ID_RE.test(addonId) || addonId.length > 64) {
      return responseWithStatus(404, "Unknown add-on");
    }

    const activeVersion = getActiveVersion(addonId);
    if (activeVersion === null) {
      return responseWithStatus(404, "Add-on not active");
    }

    const rawPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
    if (!isSafeRelativePath(rawPath)) {
      return responseWithStatus(403, "Forbidden path");
    }

    const ext = extname(rawPath).toLowerCase();
    const mime = MIME_BY_EXT.get(ext);
    if (mime === undefined) {
      return responseWithStatus(403, "Forbidden MIME type");
    }

    const base = resolve(versionDir(addonId, activeVersion));
    const target = resolve(base, ...rawPath.split("/"));
    if (!target.startsWith(`${base}${sep}`)) {
      return responseWithStatus(403, "Path traversal rejected");
    }

    try {
      const content = await fsPromises.readFile(target);
      return new Response(new Uint8Array(content), {
        status: 200,
        headers: {
          "Content-Type": mime,
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return responseWithStatus(404, "File not found");
    }
  });
}
