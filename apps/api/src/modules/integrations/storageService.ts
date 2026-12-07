import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../../config/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getStorageRoot(): string {
  const root = path.isAbsolute(config.storageLocalDir)
    ? config.storageLocalDir
    : path.resolve(__dirname, "../../..", config.storageLocalDir);
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export function saveUploadedObject(
  folder: "assignments" | "resources",
  originalName: string,
  buffer: Buffer
): { key: string; sha256: string; sizeBytes: number } {
  const safeBase = originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const key = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeBase}`;
  const fullPath = path.join(getStorageRoot(), key);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { key, sha256, sizeBytes: buffer.length };
}

export function readStoredObject(key: string): Buffer | null {
  const normalized = path.normalize(key).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(getStorageRoot(), normalized);
  if (!fullPath.startsWith(getStorageRoot()) || !fs.existsSync(fullPath)) {
    return null;
  }
  return fs.readFileSync(fullPath);
}

/**
 * Generates an HMAC-SHA256 signed expiring playback URL for the mock video streaming provider.
 */
export function signVideoPlaybackUrl(params: {
  assetKey: string;
  userId: string;
  lessonId: string;
  ttlSeconds?: number;
}): { playbackPath: string; expiresAt: number; signature: string } {
  const expiresAt = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 900);
  const payload = `${params.assetKey}:${params.userId}:${params.lessonId}:${expiresAt}`;
  const signature = crypto
    .createHmac("sha256", config.videoSigningSecret)
    .update(payload)
    .digest("hex");

  const qs = new URLSearchParams({
    userId: params.userId,
    lessonId: params.lessonId,
    exp: String(expiresAt),
    sig: signature,
  });

  return {
    playbackPath: `/api/v1/media/stream/${encodeURIComponent(params.assetKey)}?${qs.toString()}`,
    expiresAt,
    signature,
  };
}

export function verifyVideoPlaybackSignature(params: {
  assetKey: string;
  userId: string;
  lessonId: string;
  exp: number;
  sig: string;
}): { valid: boolean; reason?: string } {
  if (!params.exp || params.exp < Math.floor(Date.now() / 1000)) {
    return { valid: false, reason: "Signed playback URL has expired" };
  }
  const payload = `${params.assetKey}:${params.userId}:${params.lessonId}:${params.exp}`;
  const expected = crypto
    .createHmac("sha256", config.videoSigningSecret)
    .update(payload)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf-8");
  const actualBuf = Buffer.from(params.sig || "", "utf-8");
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { valid: false, reason: "Invalid playback signature" };
  }
  return { valid: true };
}
