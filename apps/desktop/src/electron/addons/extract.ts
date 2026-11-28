import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import {
  ADDON_ID_RE,
  isSafeRelativePath,
  maxUncompressedBytesForKind,
  parseAndValidateManifest,
} from "./manifest";
import type { AddonManifest } from "./types";
import { verifyFileHashes, verifyManifestSignature } from "./verify";

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;
const HARD_MAX_UNCOMPRESSED = 100 * 1024 * 1024;
const MAX_ENTRIES = 10000;

interface ZipEntry {
  name: string;
  compressionMethod: number;
  expectedCrc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function findEocdOffset(zip: Buffer): number {
  const minOffset = Math.max(0, zip.length - 65557);
  for (let offset = zip.length - 22; offset >= minOffset; offset -= 1) {
    if (zip.readUInt32LE(offset) === EOCD_SIGNATURE) {
      return offset;
    }
  }
  throw new Error("Invalid .lzxaddon archive: missing ZIP central directory.");
}

function parseCentralDirectory(zip: Buffer): ZipEntry[] {
  if (zip.length < 22) {
    throw new Error("Invalid .lzxaddon archive: file is truncated.");
  }
  const eocdOffset = findEocdOffset(zip);
  if (
    eocdOffset >= 20 &&
    zip.readUInt32LE(eocdOffset - 20) === ZIP64_LOCATOR_SIGNATURE
  ) {
    throw new Error("ZIP64 .lzxaddon archives are not supported.");
  }

  const diskNumber = zip.readUInt16LE(eocdOffset + 4);
  const cdDisk = zip.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = zip.readUInt16LE(eocdOffset + 8);
  const totalEntries = zip.readUInt16LE(eocdOffset + 10);
  const cdSize = zip.readUInt32LE(eocdOffset + 12);
  const cdOffset = zip.readUInt32LE(eocdOffset + 16);

  if (
    diskNumber !== 0 ||
    cdDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new Error("Multi-disk and ZIP64 archives are not supported.");
  }
  if (totalEntries > MAX_ENTRIES) {
    throw new Error("Add-on archive exceeds maximum entry limit.");
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error("Invalid ZIP central directory bounds.");
  }

  const entries: ZipEntry[] = [];
  const seenNames = new Set<string>();
  let cursor = cdOffset;
  let declaredTotal = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new Error("Truncated ZIP central directory entry.");
    }
    if (zip.readUInt32LE(cursor) !== CD_SIGNATURE) {
      throw new Error("Corrupt ZIP central directory header.");
    }

    const versionMadeBy = zip.readUInt16LE(cursor + 4);
    const flags = zip.readUInt16LE(cursor + 8);
    const compressionMethod = zip.readUInt16LE(cursor + 10);
    const expectedCrc = zip.readUInt32LE(cursor + 16);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const uncompressedSize = zip.readUInt32LE(cursor + 24);
    const fileNameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const externalAttrs = zip.readUInt32LE(cursor + 38);
    const localHeaderOffset = zip.readUInt32LE(cursor + 42);

    const headerEnd = cursor + 46 + fileNameLength + extraLength + commentLength;
    if (headerEnd > cdOffset + cdSize) {
      throw new Error("Truncated ZIP central directory filename.");
    }

    const rawName = zip.subarray(cursor + 46, cursor + 46 + fileNameLength).toString("utf8");
    cursor = headerEnd;

    if ((flags & 0x0001) !== 0) {
      throw new Error("Encrypted .lzxaddon archives are not supported.");
    }

    const hostOs = versionMadeBy >> 8;
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (hostOs === 3 && unixMode === 0o120000) {
      throw new Error(`Symbolic link entry "${rawName}" rejected.`);
    }

    const isDir = rawName.endsWith("/");
    const normalizedCheck = isDir ? rawName.slice(0, -1) : rawName;
    if (normalizedCheck.length > 0 && !isSafeRelativePath(normalizedCheck)) {
      throw new Error(`Unsafe archive path "${rawName}" rejected.`);
    }
    if (isDir) {
      continue;
    }

    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new Error(
        `Unsupported ZIP compression method ${compressionMethod} for "${rawName}".`,
      );
    }
    if (seenNames.has(rawName)) {
      throw new Error(`Duplicate archive entry "${rawName}".`);
    }
    seenNames.add(rawName);

    declaredTotal += uncompressedSize;
    if (declaredTotal > HARD_MAX_UNCOMPRESSED) {
      throw new Error("Add-on archive exceeds maximum uncompressed size cap.");
    }

    entries.push({
      name: rawName,
      compressionMethod,
      expectedCrc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  return entries;
}

function readEntryData(zip: Buffer, entry: ZipEntry): Buffer {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > zip.length || zip.readUInt32LE(offset) !== LFH_SIGNATURE) {
    throw new Error(`Invalid ZIP local file header for "${entry.name}".`);
  }
  const localNameLen = zip.readUInt16LE(offset + 26);
  const localExtraLen = zip.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zip.length) {
    throw new Error(`Truncated ZIP payload for "${entry.name}".`);
  }

  const compressed = zip.subarray(dataStart, dataEnd);
  const data =
    entry.compressionMethod === 0
      ? Buffer.from(compressed)
      : inflateRawSync(compressed, { maxOutputLength: entry.uncompressedSize });

  if (data.length !== entry.uncompressedSize) {
    throw new Error(`Uncompressed size mismatch for "${entry.name}".`);
  }
  if (crc32(data) >>> 0 !== entry.expectedCrc >>> 0) {
    throw new Error(`CRC32 checksum mismatch for "${entry.name}".`);
  }
  return data;
}

export interface VerifiedExtraction {
  manifest: AddonManifest;
  bytesOnDisk: number;
}

export function verifyAndExtractAddon(
  archiveBytes: Buffer,
  stagingDir: string,
  appVersion = "0.1.0",
): VerifiedExtraction {
  const entries = parseCentralDirectory(archiveBytes);
  if (entries.length === 0) {
    throw new Error("Add-on archive is empty.");
  }

  let rootId: string | null = null;
  const relEntries = new Map<string, ZipEntry>();
  for (const entry of entries) {
    const slashIndex = entry.name.indexOf("/");
    if (slashIndex <= 0) {
      throw new Error(
        `Archive entry "${entry.name}" must reside inside <addonId>/ root folder.`,
      );
    }
    const topDir = entry.name.slice(0, slashIndex);
    const relPath = entry.name.slice(slashIndex + 1);
    if (!ADDON_ID_RE.test(topDir) || !isSafeRelativePath(relPath)) {
      throw new Error(`Invalid archive path "${entry.name}".`);
    }
    if (rootId === null) {
      rootId = topDir;
    } else if (rootId !== topDir) {
      throw new Error("Add-on archive must contain a single root directory.");
    }
    relEntries.set(relPath, entry);
  }

  if (rootId === null) {
    throw new Error("Missing add-on root directory.");
  }

  const manifestEntry = relEntries.get("manifest.json");
  if (manifestEntry === undefined) {
    throw new Error("Missing manifest.json inside add-on archive.");
  }
  const sigEntry = relEntries.get("addon.sig");
  if (sigEntry === undefined) {
    throw new Error("Missing addon.sig signature inside add-on archive.");
  }

  const manifestBuffer = readEntryData(archiveBytes, manifestEntry);
  const manifest = parseAndValidateManifest(manifestBuffer, rootId, appVersion);
  const sigBuffer = readEntryData(archiveBytes, sigEntry);
  verifyManifestSignature(manifest, sigBuffer);

  const kindCap = maxUncompressedBytesForKind(manifest.kind);
  let totalBytes = manifestBuffer.length + sigBuffer.length;
  const decodedFiles = new Map<string, Buffer>();

  for (const [relPath, entry] of relEntries.entries()) {
    if (relPath === "manifest.json" || relPath === "addon.sig") {
      continue;
    }
    if (!(relPath in manifest.files)) {
      throw new Error(`Unlisted file "${relPath}" is not permitted in add-on archive.`);
    }
    const content = readEntryData(archiveBytes, entry);
    totalBytes += content.length;
    if (totalBytes > kindCap) {
      throw new Error(
        `Add-on exceeds ${Math.round(kindCap / (1024 * 1024))} MB cap for ${manifest.kind} packs.`,
      );
    }
    decodedFiles.set(relPath, content);
  }

  verifyFileHashes(manifest, (relPath) => decodedFiles.get(relPath));

  if (existsSync(stagingDir)) {
    rmSync(stagingDir, { recursive: true, force: true });
  }
  mkdirSync(stagingDir, { recursive: true, mode: 0o700 });

  const resolvedStageRoot = resolve(stagingDir);
  const writeTarget = (relPath: string, bytes: Buffer): void => {
    const dest = resolve(resolvedStageRoot, ...relPath.split("/"));
    if (
      !dest.startsWith(`${resolvedStageRoot}\\`) &&
      !dest.startsWith(`${resolvedStageRoot}/`)
    ) {
      throw new Error(`Resolved extraction path escaped staging root for "${relPath}".`);
    }
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    writeFileSync(dest, bytes);
  };

  writeTarget("manifest.json", manifestBuffer);
  writeTarget("addon.sig", sigBuffer);
  for (const [relPath, bytes] of decodedFiles.entries()) {
    writeTarget(relPath, bytes);
  }

  return { manifest, bytesOnDisk: totalBytes };
}
