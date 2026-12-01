import { createHash, createPrivateKey, sign } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGES_DIR = resolve(SCRIPT_DIR, "..");
const REPO_ROOT = resolve(PACKAGES_DIR, "../..");
const DIST_DIR = join(PACKAGES_DIR, "dist");
const STAGE_DIR = join(PACKAGES_DIR, ".stage");
const ADDON_BASE_URL =
  process.env.LOGIXZEN_ADDON_BASE_URL ||
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/desktop/addons";

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".github",
  "test",
  "tests",
  "__tests__",
  "example",
  "examples",
  "docs",
  "doc",
  "benchmark",
  "benchmarks",
  "cpp",
  "samples",
  ".vscode",
]);

const SKIP_FILE_RE = /\.(map|d\.ts|d\.mts|d\.cts|md|markdown)$/i;

const PACK_SPECS = [
  {
    id: "com.logixzen.driver-sqlite",
    name: "SQLite Runtime Pack",
    description:
      "Signed SQLite embedded runtime module loaded lazily on connect.",
    version: "1.0.0",
    minAppVersion: "0.1.0",
    packages: [],
    entryCode:
      'const sqlite = require("node:sqlite");\nmodule.exports = { load: () => sqlite };\n',
  },
  {
    id: "com.logixzen.driver-postgres",
    name: "PostgreSQL Driver Pack",
    description:
      "Signed PostgreSQL pure-JS wire driver (pg) loaded lazily on connect.",
    version: "1.0.0",
    minAppVersion: "0.1.0",
    packages: ["pg"],
    entryCode:
      'const pg = require("./node_modules/pg");\nmodule.exports = { load: () => pg };\n',
  },
  {
    id: "com.logixzen.driver-mysql",
    name: "MySQL Driver Pack",
    description:
      "Signed MySQL promise client driver (mysql2) loaded lazily on connect.",
    version: "1.0.0",
    minAppVersion: "0.1.0",
    packages: ["mysql2"],
    entryCode:
      'const mysql = require("./node_modules/mysql2/promise");\nmodule.exports = { load: () => mysql };\n',
  },
  {
    id: "com.logixzen.driver-sqlserver",
    name: "SQL Server Driver Pack",
    description:
      "Signed SQL Server drivers (msnodesqlv8 & tedious) loaded lazily on connect.",
    version: "1.0.0",
    minAppVersion: "0.1.0",
    packages: ["msnodesqlv8", "tedious"],
    entryCode:
      'module.exports = {\n  load: () => ({\n    msnodesqlv8: require("./node_modules/msnodesqlv8"),\n    tedious: require("./node_modules/tedious"),\n  }),\n};\n',
  },
];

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

function resolvePackageDir(pkgName, fromDir) {
  let cursor = resolve(fromDir);
  while (true) {
    const candidate = join(cursor, "node_modules", ...pkgName.split("/"));
    if (existsSync(join(candidate, "package.json"))) {
      return realpathSync(candidate);
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return null;
}

function copyFilteredTree(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = join(srcDir, entry.name);
    const stats = lstatSync(srcPath);
    if (stats.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      if (
        srcDir.endsWith("prebuilds") &&
        entry.name === "linux-x64"
      ) {
        continue;
      }
      copyFilteredTree(srcPath, join(destDir, entry.name));
      continue;
    }
    if (entry.isFile()) {
      if (SKIP_FILE_RE.test(entry.name)) continue;
      if (
        entry.name === "binding.gyp" ||
        entry.name === "tsconfig.json" ||
        entry.name === ".npmignore" ||
        entry.name === ".eslintrc" ||
        entry.name === "eslint.config.mjs"
      ) {
        continue;
      }
      cpSync(srcPath, join(destDir, entry.name));
    }
  }
}

function collectDependencies(rootPackages, rootDir, nodeModulesDest) {
  const queue = rootPackages.map((name) => ({
    name,
    fromDir: rootDir,
    nestedNodeModules: nodeModulesDest,
  }));
  const copiedTopLevel = new Map();

  while (queue.length > 0) {
    const task = queue.shift();
    const srcDir = resolvePackageDir(task.name, task.fromDir);
    if (srcDir === null) continue;

    const existingRealDir = copiedTopLevel.get(task.name);
    let destRoot = nodeModulesDest;
    if (existingRealDir !== undefined) {
      if (existingRealDir === srcDir) continue;
      destRoot = task.nestedNodeModules;
    } else {
      copiedTopLevel.set(task.name, srcDir);
    }

    const destPkgDir = join(destRoot, ...task.name.split("/"));
    if (existsSync(destPkgDir)) continue;
    copyFilteredTree(srcDir, destPkgDir);

    const pkgJson = JSON.parse(readFileSync(join(srcDir, "package.json"), "utf8"));
    const deps = {
      ...(pkgJson.dependencies ?? {}),
      ...(pkgJson.optionalDependencies ?? {}),
    };
    const nextNested = join(destPkgDir, "node_modules");
    for (const depName of Object.keys(deps)) {
      queue.push({
        name: depName,
        fromDir: srcDir,
        nestedNodeModules: nextNested,
      });
    }
  }
}

function listFilesRelative(dirPath, prefix = "") {
  const out = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRelative(full, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function createZipArchive(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = entry.data;
    const crc = crc32(raw) >>> 0;
    const deflated = raw.length > 128 ? deflateRawSync(raw, { level: 9 }) : raw;
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBuf.copy(lfh, 30);

    localParts.push(lfh, payload);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(0x0314, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);
    cdParts.push(cd);

    offset += lfh.length + payload.length;
  }

  const cdBuffer = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuffer, eocd]);
}

function build() {
  const privateKey = createPrivateKey(loadPrivateKeyPem());
  rmSync(STAGE_DIR, { recursive: true, force: true });
  rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(DIST_DIR, { recursive: true });

  const catalog = [];

  for (const spec of PACK_SPECS) {
    const packStage = join(STAGE_DIR, spec.id);
    const mainDir = join(packStage, "main");
    mkdirSync(mainDir, { recursive: true });
    writeFileSync(join(mainDir, "index.js"), spec.entryCode, "utf8");

    if (spec.packages.length > 0) {
      const nodeModulesDest = join(mainDir, "node_modules");
      mkdirSync(nodeModulesDest, { recursive: true });
      collectDependencies(spec.packages, PACKAGES_DIR, nodeModulesDest);
    }

    const relFiles = listFilesRelative(packStage).sort();
    const filesMap = {};
    const zipEntries = [];

    for (const rel of relFiles) {
      const data = readFileSync(join(packStage, ...rel.split("/")));
      filesMap[rel] = sha256Hex(data);
      zipEntries.push({ name: `${spec.id}/${rel}`, data });
    }

    const manifest = {
      id: spec.id,
      name: spec.name,
      description: spec.description,
      version: spec.version,
      apiVersion: 1,
      minAppVersion: spec.minAppVersion,
      kind: "driver",
      main: "main/index.js",
      permissions: [],
      files: filesMap,
    };

    const manifestBuffer = Buffer.from(JSON.stringify(manifest, null, 2), "utf8");
    const sigBuffer = sign(null, canonicalManifestBytes(manifest), privateKey);

    zipEntries.unshift(
      { name: `${spec.id}/manifest.json`, data: manifestBuffer },
      { name: `${spec.id}/addon.sig`, data: sigBuffer },
    );

    const archive = createZipArchive(zipEntries);
    const outFileName = `${spec.id}.lzxaddon`;
    const outFilePath = join(DIST_DIR, outFileName);
    writeFileSync(outFilePath, archive);

    catalog.push({
      id: spec.id,
      name: spec.name,
      description: spec.description,
      version: spec.version,
      kind: "driver",
      minAppVersion: spec.minAppVersion,
      apiVersion: 1,
      downloadUrl: `${ADDON_BASE_URL}/${outFileName}`,
      sha256: sha256Hex(archive),
      size: statSync(outFilePath).size,
      permissions: [],
    });
  }

  writeFileSync(
    join(DIST_DIR, "catalog.json"),
    `${JSON.stringify(catalog, null, 2)}\n`,
    "utf8",
  );
  rmSync(STAGE_DIR, { recursive: true, force: true });
  console.log(
    catalog
      .map((entry) => `${entry.id} -> ${(entry.size / 1024).toFixed(1)} KB (${entry.sha256.slice(0, 12)})`)
      .join("\n"),
  );
}

build();
