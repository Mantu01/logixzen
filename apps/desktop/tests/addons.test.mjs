import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { crc32, deflateRawSync } from "node:zlib";

const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "logixzen-addon-test-"));
const USER_DATA_DIR = path.join(TEST_ROOT, "userData");
fs.mkdirSync(USER_DATA_DIR, { recursive: true });

const origLoad = Module._load;
Module._load = function (request) {
  if (request === "electron") {
    return {
      app: {
        isPackaged: false,
        getVersion: () => "0.1.0",
        getLocale: () => "en-US",
        getPath: (name) => (name === "userData" ? USER_DATA_DIR : TEST_ROOT),
      },
      BrowserWindow: { getAllWindows: () => [] },
      Notification: { isSupported: () => false },
      safeStorage: { isEncryptionAvailable: () => false },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    };
  }
  return origLoad.apply(this, arguments);
};

const req = Module.createRequire(import.meta.url);
const APP_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, "$1")), "..");
const REPO_ROOT = path.resolve(APP_ROOT, "../..");
const DIST_ELECTRON = path.join(APP_ROOT, "dist-electron");
let addonsDist = DIST_ELECTRON;
if (!fs.existsSync(path.join(DIST_ELECTRON, "electron/addons/extract.js"))) {
  addonsDist = path.join(TEST_ROOT, "dist-electron");
  const tscBin = req.resolve("typescript/bin/tsc", { paths: [APP_ROOT] });
  execFileSync(
    process.execPath,
    [tscBin, "-p", "tsconfig.electron.json", "--outDir", addonsDist],
    { cwd: APP_ROOT, stdio: "pipe" },
  );
}
const { verifyAndExtractAddon } = req(path.join(addonsDist, "electron/addons/extract.js"));
const { AddonManager } = req(path.join(addonsDist, "electron/addons/manager.js"));
const { canonicalManifestBytes } = req(path.join(addonsDist, "electron/addons/manifest.js"));
const { closeAppDb } = req(path.join(addonsDist, "electron/app-db.js"));

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function createZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = entry.data;
    const crc = crc32(raw) >>> 0;
    const deflated = deflateRawSync(raw);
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
    cd.writeUInt32LE(((entry.mode ?? 0o100644) << 16) >>> 0, 38);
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

function loadRepoPrivateKey() {
  const keyFile = path.join(REPO_ROOT, ".keys", "addon-signing-private.pem");
  assert.ok(fs.existsSync(keyFile), `Expected signing key at ${keyFile}`);
  return createPrivateKey(fs.readFileSync(keyFile, "utf8"));
}

function buildSignedFixture({
  id = "com.logixzen.test-addon",
  apiVersion = 1,
  permissions = ["storage"],
  mainSource = 'let storageRef;\nmodule.exports = {\n  async activate(host) {\n    storageRef = host.storage;\n    host.ipc.handle("ping", async (payload) => {\n      await storageRef.set("last", JSON.stringify(payload ?? null));\n      return { pong: true, got: payload ?? null, secretAllowed: await host.secrets.get("k").catch((e) => e.message) };\n    });\n  },\n};\n',
  signingKey = loadRepoPrivateKey(),
  tamperFileAfterManifest = false,
  tamperSignature = false,
  extraEntries = [],
} = {}) {
  const mainBuf = Buffer.from(mainSource, "utf8");
  const manifest = {
    id,
    name: "Test Add-on",
    description: "Fixture",
    version: "1.0.0",
    apiVersion,
    minAppVersion: "0.1.0",
    kind: "feature",
    main: "main/index.js",
    permissions,
    files: {
      "main/index.js": sha256Hex(mainBuf),
    },
  };
  let sigBuf = sign(null, canonicalManifestBytes(manifest), signingKey);
  if (tamperSignature) {
    sigBuf = Buffer.from(sigBuf);
    sigBuf[0] ^= 0xff;
  }
  const actualMain = tamperFileAfterManifest
    ? Buffer.from(`${mainSource}\nexports.tampered = true;\n`, "utf8")
    : mainBuf;
  return createZipBuffer([
    { name: `${id}/manifest.json`, data: Buffer.from(JSON.stringify(manifest), "utf8") },
    { name: `${id}/addon.sig`, data: sigBuf },
    { name: `${id}/main/index.js`, data: actualMain },
    ...extraEntries,
  ]);
}

test.after(() => {
  closeAppDb();
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
});

test("accepts valid signed .lzxaddon and executes main IPC with capability gating", async () => {
  const archive = buildSignedFixture();
  const stage = path.join(TEST_ROOT, "stage-valid");
  const extracted = verifyAndExtractAddon(archive, stage, "0.1.0");
  assert.equal(extracted.manifest.id, "com.logixzen.test-addon");

  const packFile = path.join(TEST_ROOT, "valid.lzxaddon");
  fs.writeFileSync(packFile, archive);
  const manager = new AddonManager();
  await manager.initialize();
  const res = await manager.installFromFile(packFile);
  assert.equal(res.addon.state, "active");
  assert.equal(res.addon.enabled, true);

  const reply = await manager.invoke("com.logixzen.test-addon", "ping", { n: 42 });
  assert.equal(reply.pong, true);
  assert.deepEqual(reply.got, { n: 42 });
  assert.match(reply.secretAllowed, /Permission "secrets" is required/);

  await manager.setEnabled("com.logixzen.test-addon", false);
  await assert.rejects(() => manager.invoke("com.logixzen.test-addon", "ping"), /not active/);
  await manager.setEnabled("com.logixzen.test-addon", true);
  await manager.uninstall("com.logixzen.test-addon", true);
  assert.equal(manager.list().length, 0);
});

test("rejects tampered file hash even with valid manifest signature", () => {
  const archive = buildSignedFixture({ tamperFileAfterManifest: true });
  assert.throws(
    () => verifyAndExtractAddon(archive, path.join(TEST_ROOT, "stage-tampered-file"), "0.1.0"),
    /SHA-256 mismatch/,
  );
});

test("rejects invalid Ed25519 signature and wrong signing key", () => {
  const flippedSig = buildSignedFixture({ tamperSignature: true });
  assert.throws(
    () => verifyAndExtractAddon(flippedSig, path.join(TEST_ROOT, "stage-bad-sig"), "0.1.0"),
    /signature verification failed/i,
  );

  const rogueKey = generateKeyPairSync("ed25519").privateKey;
  const rogueSigned = buildSignedFixture({ signingKey: rogueKey });
  assert.throws(
    () => verifyAndExtractAddon(rogueSigned, path.join(TEST_ROOT, "stage-rogue-key"), "0.1.0"),
    /signature verification failed/i,
  );
});

test("rejects path traversal and symlink entries", () => {
  const traversal = buildSignedFixture({
    extraEntries: [{ name: "com.logixzen.test-addon/../../evil.txt", data: Buffer.from("x") }],
  });
  assert.throws(
    () => verifyAndExtractAddon(traversal, path.join(TEST_ROOT, "stage-traversal"), "0.1.0"),
    /Unsafe archive path/,
  );

  const symlink = buildSignedFixture({
    extraEntries: [
      {
        name: "com.logixzen.test-addon/link.txt",
        data: Buffer.from("/etc/passwd"),
        mode: 0o120777,
      },
    ],
  });
  assert.throws(
    () => verifyAndExtractAddon(symlink, path.join(TEST_ROOT, "stage-symlink"), "0.1.0"),
    /Symbolic link/,
  );
});

test("rejects incompatible apiVersion and unknown permissions", () => {
  const badApi = buildSignedFixture({ apiVersion: 99 });
  assert.throws(
    () => verifyAndExtractAddon(badApi, path.join(TEST_ROOT, "stage-api"), "0.1.0"),
    /apiVersion/,
  );

  const badPerm = buildSignedFixture({ permissions: ["shell"] });
  assert.throws(
    () => verifyAndExtractAddon(badPerm, path.join(TEST_ROOT, "stage-perm"), "0.1.0"),
    /Unknown permission/,
  );
});

test("built signed driver packs verify and load lazily", async () => {
  const driverDist = path.join(REPO_ROOT, "packages/driver-packs/dist");
  const manager = new AddonManager();
  await manager.initialize();
  for (const id of [
    "com.logixzen.driver-postgres",
    "com.logixzen.driver-mysql",
    "com.logixzen.driver-sqlserver",
  ]) {
    const packPath = path.join(driverDist, `${id}.lzxaddon`);
    assert.ok(fs.existsSync(packPath), `Expected driver pack at ${packPath}`);
    const installed = await manager.installFromFile(packPath);
    assert.equal(installed.addon.state, "active");
    const mod = manager.resolveDriverModule(id);
    assert.equal(typeof mod.load, "function");
  }
  const pgMod = manager.resolveDriverModule("com.logixzen.driver-postgres").load();
  assert.equal(typeof pgMod.Client, "function");
  const mysqlMod = manager.resolveDriverModule("com.logixzen.driver-mysql").load();
  assert.equal(typeof mysqlMod.createConnection, "function");
  const childScript = `
    const Module = require("node:module");
    const orig = Module._load;
    Module._load = function (r) {
      if (r === "electron") {
        return {
          app: { isPackaged: false, getVersion: () => "0.1.0", getLocale: () => "en-US", getPath: () => ${JSON.stringify(USER_DATA_DIR)} },
          BrowserWindow: { getAllWindows: () => [] },
          Notification: { isSupported: () => false },
          safeStorage: { isEncryptionAvailable: () => false },
          dialog: {},
        };
      }
      return orig.apply(this, arguments);
    };
    (async () => {
      const { AddonManager } = require(${JSON.stringify(path.join(addonsDist, "electron/addons/manager.js"))});
      const m = new AddonManager();
      await m.initialize();
      const mssqlMod = m.resolveDriverModule("com.logixzen.driver-sqlserver").load();
      if (typeof mssqlMod.msnodesqlv8?.promises?.open !== "function") throw new Error("Missing msnodesqlv8.promises.open");
      if (typeof mssqlMod.tedious?.Connection !== "function") throw new Error("Missing tedious.Connection");
    })().catch((e) => { console.error(e); process.exit(1); });
  `;
  execFileSync(process.execPath, ["-e", childScript], { stdio: "pipe" });
});
