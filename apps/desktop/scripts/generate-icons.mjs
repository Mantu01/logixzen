import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, "..");
const repoRoot = path.resolve(desktopDir, "../..");
const webDir = path.join(repoRoot, "apps/web");
const mobileDir = path.join(repoRoot, "apps/mobile");
const uiDir = path.join(repoRoot, "packages/ui");

const req = createRequire(import.meta.url);

function loadSharp() {
  try {
    return req("sharp");
  } catch {}
  const pnpmDir = path.join(repoRoot, "node_modules", ".pnpm");
  for (const entry of fs.readdirSync(pnpmDir)) {
    if (!entry.startsWith("sharp@")) continue;
    const candidate = path.join(pnpmDir, entry, "node_modules", "sharp");
    if (fs.existsSync(candidate)) {
      return req(candidate);
    }
  }
  throw new Error("Could not locate sharp in workspace node_modules.");
}

const sharp = loadSharp();

const planLogo = path.join(repoRoot, "plan/logixZenLogo.png");
const sourceLogo = path.join(desktopDir, "assets-src/logixZenLogo.png");

fs.mkdirSync(path.dirname(sourceLogo), { recursive: true });
if (fs.existsSync(planLogo)) {
  fs.copyFileSync(planLogo, sourceLogo);
}
if (!fs.existsSync(sourceLogo)) {
  throw new Error(`Missing source logo at ${sourceLogo}`);
}

const trimmedMaster = await sharp(sourceLogo).ensureAlpha().trim().png().toBuffer();

async function renderSquarePng({
  size,
  innerRatio,
  background = { r: 0, g: 0, b: 0, alpha: 0 },
  flatten = false,
  monochrome,
  monochromeWhite = false,
}) {
  const innerSize = Math.max(1, Math.round(size * innerRatio));
  let mark = sharp(trimmedMaster).resize(innerSize, innerSize, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
    kernel: sharp.kernel.lanczos3,
  });

  const monoMode = monochrome ?? (monochromeWhite ? "white" : undefined);
  if (monoMode) {
    const channelValue = monoMode === "white" ? 255 : 0;
    const { data, info } = await mark.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      data[i] = channelValue;
      data[i + 1] = channelValue;
      data[i + 2] = channelValue;
    }
    mark = sharp(data, {
      raw: { width: info.width, height: info.height, channels: 4 },
    });
  }

  const markBuf = await mark.png().toBuffer();
  const markMeta = await sharp(markBuf).metadata();
  const padX = Math.floor((size - markMeta.width) / 2);
  const padY = Math.floor((size - markMeta.height) / 2);

  let canvas = sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background,
    },
  }).composite([{ input: markBuf, left: padX, top: padY }]);

  if (flatten) {
    canvas = canvas.flatten({ background });
  }

  return canvas.png({ compressionLevel: 9 }).toBuffer();
}

async function encodeDibEntry(pngBuf, size) {
  const { data } = await sharp(pngBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const headerSize = 40;
  const xorSize = size * size * 4;
  const maskRowStride = Math.ceil(size / 32) * 4;
  const maskSize = maskRowStride * size;
  const dib = Buffer.alloc(headerSize + xorSize + maskSize);

  dib.writeUInt32LE(headerSize, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8);
  dib.writeUInt16LE(1, 12);
  dib.writeUInt16LE(32, 14);
  dib.writeUInt32LE(0, 16);
  dib.writeUInt32LE(xorSize + maskSize, 20);

  let offset = headerSize;
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const srcIdx = (y * size + x) * 4;
      dib[offset++] = data[srcIdx + 2];
      dib[offset++] = data[srcIdx + 1];
      dib[offset++] = data[srcIdx];
      dib[offset++] = data[srcIdx + 3];
    }
  }

  return dib;
}

async function encodeIco(entries) {
  const count = entries.length;
  const dirSize = 6 + count * 16;
  const payloads = [];
  for (const { size, buffer } of entries) {
    if (size >= 256) {
      payloads.push({ size, data: buffer });
    } else {
      payloads.push({ size, data: await encodeDibEntry(buffer, size) });
    }
  }

  let dataOffset = dirSize;
  const header = Buffer.alloc(dirSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  payloads.forEach((entry, index) => {
    const off = 6 + index * 16;
    header[off] = entry.size >= 256 ? 0 : entry.size;
    header[off + 1] = entry.size >= 256 ? 0 : entry.size;
    header[off + 2] = 0;
    header[off + 3] = 0;
    header.writeUInt16LE(1, off + 4);
    header.writeUInt16LE(32, off + 6);
    header.writeUInt32LE(entry.data.length, off + 8);
    header.writeUInt32LE(dataOffset, off + 12);
    dataOffset += entry.data.length;
  });

  return Buffer.concat([header, ...payloads.map((p) => p.data)]);
}

function encodeIcns(chunks) {
  const parts = [];
  let totalSize = 8;
  for (const { type, data } of chunks) {
    const chunkLen = 8 + data.length;
    const hdr = Buffer.alloc(8);
    hdr.write(type, 0, 4, "ascii");
    hdr.writeUInt32BE(chunkLen, 4);
    parts.push(hdr, data);
    totalSize += chunkLen;
  }
  const fileHdr = Buffer.alloc(8);
  fileHdr.write("icns", 0, 4, "ascii");
  fileHdr.writeUInt32BE(totalSize, 4);
  return Buffer.concat([fileHdr, ...parts]);
}

function writeOut(filePath, buffer) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buffer);
  console.log(`Wrote ${path.relative(repoRoot, filePath)} (${buffer.length} bytes)`);
}

const DARK_BG = { r: 13, g: 17, b: 23, alpha: 1 };

const png16Tight = await renderSquarePng({ size: 16, innerRatio: 0.9 });
const png20Tight = await renderSquarePng({ size: 20, innerRatio: 0.9 });
const png24Tight = await renderSquarePng({ size: 24, innerRatio: 0.9 });
const png32Tight = await renderSquarePng({ size: 32, innerRatio: 0.9 });
const png40Tight = await renderSquarePng({ size: 40, innerRatio: 0.9 });
const png48Tight = await renderSquarePng({ size: 48, innerRatio: 0.9 });

const trayTemplate1x = await renderSquarePng({
  size: 22,
  innerRatio: 0.82,
  monochrome: "black",
});
const trayTemplate2x = await renderSquarePng({
  size: 44,
  innerRatio: 0.82,
  monochrome: "black",
});

const png16Std = await renderSquarePng({ size: 16, innerRatio: 0.86 });
const png24Std = await renderSquarePng({ size: 24, innerRatio: 0.86 });
const png32Std = await renderSquarePng({ size: 32, innerRatio: 0.86 });
const png48Std = await renderSquarePng({ size: 48, innerRatio: 0.86 });
const png64Std = await renderSquarePng({ size: 64, innerRatio: 0.86 });
const png128Std = await renderSquarePng({ size: 128, innerRatio: 0.86 });
const png192Std = await renderSquarePng({ size: 192, innerRatio: 0.86 });
const png256Std = await renderSquarePng({ size: 256, innerRatio: 0.86 });
const png512Std = await renderSquarePng({ size: 512, innerRatio: 0.86 });
const png1024Mac = await renderSquarePng({ size: 1024, innerRatio: 0.82 });

const png180Apple = await renderSquarePng({
  size: 180,
  innerRatio: 0.7,
  background: DARK_BG,
  flatten: true,
});
const png192Maskable = await renderSquarePng({
  size: 192,
  innerRatio: 0.68,
  background: DARK_BG,
  flatten: true,
});
const png512Maskable = await renderSquarePng({
  size: 512,
  innerRatio: 0.68,
  background: DARK_BG,
  flatten: true,
});

const png64Tight = await renderSquarePng({ size: 64, innerRatio: 0.92 });

const faviconIco = await encodeIco([
  { size: 48, buffer: png48Tight },
  { size: 32, buffer: png32Tight },
  { size: 24, buffer: png24Tight },
  { size: 16, buffer: png16Tight },
]);

const trayWinIco = await encodeIco([
  { size: 48, buffer: png48Tight },
  { size: 40, buffer: png40Tight },
  { size: 32, buffer: png32Tight },
  { size: 24, buffer: png24Tight },
  { size: 20, buffer: png20Tight },
  { size: 16, buffer: png16Tight },
]);

const desktopWinIco = await encodeIco([
  { size: 256, buffer: png256Std },
  { size: 128, buffer: png128Std },
  { size: 64, buffer: png64Std },
  { size: 48, buffer: png48Std },
  { size: 32, buffer: png32Std },
  { size: 24, buffer: png24Std },
  { size: 16, buffer: png16Std },
]);

const macIcns = encodeIcns([
  { type: "icp4", data: png16Std },
  { type: "icp5", data: png32Std },
  { type: "icp6", data: png64Std },
  { type: "ic07", data: png128Std },
  { type: "ic08", data: png256Std },
  { type: "ic09", data: png512Std },
  { type: "ic10", data: png1024Mac },
  { type: "ic11", data: png32Std },
  { type: "ic12", data: png64Std },
  { type: "ic13", data: png256Std },
  { type: "ic14", data: png512Std },
]);

writeOut(path.join(desktopDir, "logo.png"), png256Std);
writeOut(path.join(desktopDir, "tray.ico"), trayWinIco);
writeOut(path.join(desktopDir, "tray.png"), png16Tight);
writeOut(path.join(desktopDir, "tray@2x.png"), png32Tight);
writeOut(path.join(desktopDir, "trayTemplate.png"), trayTemplate1x);
writeOut(path.join(desktopDir, "trayTemplate@2x.png"), trayTemplate2x);
writeOut(path.join(desktopDir, "build/icon.ico"), desktopWinIco);
writeOut(path.join(desktopDir, "build/icon.icns"), macIcns);
writeOut(path.join(desktopDir, "build/icon.png"), png512Std);
writeOut(path.join(desktopDir, "src/app/favicon.ico"), faviconIco);

writeOut(path.join(webDir, "src/app/favicon.ico"), faviconIco);
writeOut(path.join(webDir, "src/app/icon.png"), png512Std);
writeOut(path.join(webDir, "src/app/apple-icon.png"), png180Apple);
writeOut(path.join(webDir, "public/logo.png"), png256Std);
writeOut(path.join(webDir, "public/icons/icon-192.png"), png192Std);
writeOut(path.join(webDir, "public/icons/icon-512.png"), png512Std);
writeOut(path.join(webDir, "public/icons/icon-maskable-192.png"), png192Maskable);
writeOut(path.join(webDir, "public/icons/icon-maskable-512.png"), png512Maskable);

const mobileIcon1024 = await renderSquarePng({
  size: 1024,
  innerRatio: 0.72,
  background: DARK_BG,
  flatten: true,
});
const mobileAdaptiveFg = await renderSquarePng({ size: 512, innerRatio: 0.66 });
const mobileAdaptiveBg = await sharp({
  create: { width: 512, height: 512, channels: 3, background: DARK_BG },
})
  .png({ compressionLevel: 9 })
  .toBuffer();
const mobileAdaptiveMono = await renderSquarePng({
  size: 432,
  innerRatio: 0.66,
  monochromeWhite: true,
});
const mobileSplash512 = await renderSquarePng({ size: 512, innerRatio: 0.88 });

writeOut(path.join(mobileDir, "assets/images/icon.png"), mobileIcon1024);
writeOut(path.join(mobileDir, "assets/images/android-icon-foreground.png"), mobileAdaptiveFg);
writeOut(path.join(mobileDir, "assets/images/android-icon-background.png"), mobileAdaptiveBg);
writeOut(path.join(mobileDir, "assets/images/android-icon-monochrome.png"), mobileAdaptiveMono);
writeOut(path.join(mobileDir, "assets/images/splash-icon.png"), mobileSplash512);
writeOut(path.join(mobileDir, "assets/images/favicon.png"), png48Tight);

const brandModule = `export const BRAND_LOGO_DATA_URI = "data:image/png;base64,${png64Tight.toString("base64")}";\n`;
writeOut(path.join(uiDir, "src/assets/brand-logo.ts"), brandModule);
