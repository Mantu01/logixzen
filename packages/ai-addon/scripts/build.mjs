import * as esbuild from "esbuild";
import { createHash, createPrivateKey, sign } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ADDON_ROOT = resolve(SCRIPT_DIR, "..");
const REPO_ROOT = resolve(ADDON_ROOT, "../..");
const BUILD_DIR = join(ADDON_ROOT, "build");
const STAGE_DIR = join(BUILD_DIR, "stage");
const MAX_PACK_BYTES = 1024 * 1024;
const ADDON_BASE_URL =
  process.env.LOGIXZEN_ADDON_BASE_URL ||
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/desktop/addons";

const hostGlobalsPlugin = {
  name: "host-globals",
  setup(build) {
    build.onResolve({ filter: /^react$/ }, () => ({
      path: "react",
      namespace: "host-globals",
    }));
    build.onResolve({ filter: /^react\/jsx(-dev)?-runtime$/ }, () => ({
      path: "react/jsx-runtime",
      namespace: "host-globals",
    }));
    build.onLoad({ filter: /.*/, namespace: "host-globals" }, (args) => {
      if (args.path === "react") {
        return {
          contents: "module.exports = window.__LOGIXZEN_ADDON_HOST__.react;",
          loader: "js",
        };
      }
      return {
        contents: "module.exports = window.__LOGIXZEN_ADDON_HOST__.jsxRuntime;",
        loader: "js",
      };
    });
  },
};

function loadPrivateKeyPem() {
  if (process.env.LOGIXZEN_ADDON_SIGNING_KEY) {
    return process.env.LOGIXZEN_ADDON_SIGNING_KEY;
  }
  const keyFile =
    process.env.LOGIXZEN_ADDON_SIGNING_KEY_FILE ||
    join(REPO_ROOT, ".keys", "addon-signing-private.pem");
  if (!existsSync(keyFile)) {
    throw new Error(
      `Missing Ed25519 private signing key at ${keyFile}. Set LOGIXZEN_ADDON_SIGNING_KEY.`,
    );
  }
  return readFileSync(keyFile, "utf8");
}

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function sortJsonValue(value) {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = sortJsonValue(value[key]);
    }
    return out;
  }
  return value;
}

function canonicalManifestBytes(manifest) {
  return Buffer.from(JSON.stringify(sortJsonValue(manifest)), "utf8");
}

function createZipArchive(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = entry.data;
    const crc = crc32(raw) >>> 0;
    const deflated = deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);
    localParts.push(lfh, payload);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(0x0314, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);
    cdParts.push(cd);

    offset += lfh.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

async function build() {
  rmSync(STAGE_DIR, { recursive: true, force: true });
  mkdirSync(join(STAGE_DIR, "main"), { recursive: true });
  mkdirSync(join(STAGE_DIR, "renderer"), { recursive: true });

  await esbuild.build({
    entryPoints: [join(ADDON_ROOT, "src/main/index.ts")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    external: ["electron"],
    minify: true,
    legalComments: "none",
    outfile: join(STAGE_DIR, "main/index.js"),
  });

  await esbuild.build({
    entryPoints: [join(ADDON_ROOT, "src/renderer/index.ts")],
    bundle: true,
    platform: "browser",
    target: "chrome120",
    format: "iife",
    globalName: "LogixZenAddonAi",
    jsx: "automatic",
    minify: true,
    legalComments: "none",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [hostGlobalsPlugin],
    outfile: join(STAGE_DIR, "renderer/index.js"),
  });

  const emittedCssPath = join(STAGE_DIR, "renderer/index.css");
  const vendorCss = existsSync(emittedCssPath)
    ? readFileSync(emittedCssPath, "utf8")
    : "";
  const cssRaw = readFileSync(join(ADDON_ROOT, "src/renderer/styles.css"), "utf8");
  const cssMin = await esbuild.transform(`${vendorCss}\n${cssRaw}`, {
    loader: "css",
    minify: true,
  });
  writeFileSync(emittedCssPath, cssMin.code, "utf8");

  const template = JSON.parse(
    readFileSync(join(ADDON_ROOT, "manifest.json"), "utf8"),
  );
  const relFiles = ["main/index.js", "renderer/index.css", "renderer/index.js"];
  const filesMap = {};
  const entries = [];

  for (const rel of relFiles) {
    const bytes = readFileSync(join(STAGE_DIR, ...rel.split("/")));
    filesMap[rel] = sha256Hex(bytes);
    entries.push({ name: `${template.id}/${rel}`, data: bytes });
  }

  const manifest = {
    ...template,
    files: filesMap,
  };
  const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2), "utf8");
  const sigBuf = sign(
    null,
    canonicalManifestBytes(manifest),
    createPrivateKey(loadPrivateKeyPem()),
  );

  entries.unshift(
    { name: `${template.id}/manifest.json`, data: manifestBuf },
    { name: `${template.id}/addon.sig`, data: sigBuf },
  );

  const archive = createZipArchive(entries);
  const packName = `${template.id}.lzxaddon`;
  const packPath = join(BUILD_DIR, packName);
  writeFileSync(packPath, archive);
  const totalBytes = statSync(packPath).size;

  if (totalBytes >= MAX_PACK_BYTES) {
    throw new Error(
      `AI add-on archive exceeds 1 MB cap (${totalBytes} bytes).`,
    );
  }

  const catalog = [
    {
      id: manifest.id,
      name: manifest.name,
      description: manifest.description,
      version: manifest.version,
      kind: manifest.kind,
      minAppVersion: manifest.minAppVersion,
      apiVersion: manifest.apiVersion,
      downloadUrl: `${ADDON_BASE_URL}/${packName}`,
      sha256: sha256Hex(archive),
      size: totalBytes,
      slots: manifest.slots,
      permissions: manifest.permissions,
    },
  ];
  writeFileSync(
    join(BUILD_DIR, "catalog.json"),
    `${JSON.stringify(catalog, null, 2)}\n`,
    "utf8",
  );

  rmSync(STAGE_DIR, { recursive: true, force: true });
  console.log(`${packName} -> ${(totalBytes / 1024).toFixed(2)} KB`);
}

await build();
