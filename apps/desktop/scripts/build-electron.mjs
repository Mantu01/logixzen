import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const repoRoot = path.resolve(appRoot, "../..");
const outDir = path.join(appRoot, "dist-electron");
const req = createRequire(import.meta.url);

function loadEsbuild() {
  try {
    return req("esbuild");
  } catch {}
  const direct = path.join(repoRoot, "packages/ai-addon/node_modules/esbuild");
  if (fs.existsSync(direct)) {
    return req(direct);
  }
  const pnpmDir = path.join(repoRoot, "node_modules", ".pnpm");
  if (!fs.existsSync(pnpmDir)) return null;
  for (const entry of fs.readdirSync(pnpmDir)) {
    if (!entry.startsWith("esbuild@")) continue;
    const candidate = path.join(pnpmDir, entry, "node_modules", "esbuild");
    if (fs.existsSync(candidate)) {
      return req(candidate);
    }
  }
  return null;
}

fs.rmSync(outDir, { recursive: true, force: true });

const esbuild = loadEsbuild();
if (esbuild) {
  esbuild.buildSync({
    entryPoints: [
      path.join(appRoot, "src/electron/main.ts"),
      path.join(appRoot, "src/electron/preload.ts"),
    ],
    outbase: path.join(appRoot, "src"),
    outdir: outDir,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    minify: true,
    treeShaking: true,
    legalComments: "none",
    tsconfig: path.join(appRoot, "tsconfig.electron.json"),
  });
} else {
  const tscBin = req.resolve("typescript/bin/tsc", { paths: [appRoot] });
  execFileSync(process.execPath, [tscBin, "-p", "tsconfig.electron.json"], {
    cwd: appRoot,
    stdio: "inherit",
  });
}
