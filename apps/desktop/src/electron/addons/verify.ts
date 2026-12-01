import { createHash, createPublicKey, verify } from "node:crypto";
import { canonicalManifestBytes } from "./manifest";
import type { AddonManifest } from "./types";

const TRUSTED_ADDON_PUBLIC_KEYS: readonly string[] = [
  [
    "-----BEGIN PUBLIC KEY-----",
    "MCowBQYDK2VwAyEA0A8JiB1NQe6IB6vFqcYGaTiQw95dG5oQviOB6/V/c8Q=",
    "-----END PUBLIC KEY-----",
  ].join("\n"),
];

export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function verifyManifestSignature(
  manifest: AddonManifest,
  signatureBytes: Buffer,
): void {
  if (signatureBytes.length === 0) {
    throw new Error("Missing or empty addon.sig signature.");
  }
  const canonical = canonicalManifestBytes(manifest);
  const valid = TRUSTED_ADDON_PUBLIC_KEYS.some((pem) => {
    try {
      const publicKey = createPublicKey(pem);
      return verify(null, canonical, publicKey, signatureBytes);
    } catch {
      return false;
    }
  });
  if (!valid) {
    throw new Error(
      "Add-on signature verification failed. Unsigned or tampered add-ons cannot be installed.",
    );
  }
}

function verifyEntryHash(
  relPath: string,
  expectedDigest: string,
  content: Buffer | undefined,
): void {
  if (content === undefined) {
    throw new Error(`Missing declared add-on file "${relPath}".`);
  }
  const actualDigest = sha256Hex(content);
  if (actualDigest !== expectedDigest) {
    throw new Error(
      `SHA-256 mismatch for "${relPath}" (expected ${expectedDigest}, got ${actualDigest}).`,
    );
  }
}

export function verifyFileHashes(
  manifest: AddonManifest,
  readEntry: (relPath: string) => Buffer | undefined,
): void {
  for (const [relPath, expectedDigest] of Object.entries(manifest.files)) {
    verifyEntryHash(relPath, expectedDigest, readEntry(relPath));
  }
}

export async function verifyFileHashesAsync(
  manifest: AddonManifest,
  readEntry: (relPath: string) => Promise<Buffer | undefined>,
): Promise<void> {
  const entries = Object.entries(manifest.files);
  for (let i = 0; i < entries.length; i += 1) {
    const [relPath, expectedDigest] = entries[i]!;
    verifyEntryHash(relPath, expectedDigest, await readEntry(relPath));
    if ((i + 1) % 32 === 0) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }
  }
}
