/**
 * @file src/runtime/mediaStore.ts
 * @summary مدیریت ذخیره، اعتبارسنجی، پاک‌سازی و بازیابی فایل‌های رسانه‌ای پست‌ها.
 * @description
 * از `src/telegramRuntime.ts` تفکیک شده است تا محدودیت مسیر، اعتبارسنجی پسوند مجاز
 * و پاک‌سازی فایل‌های قدیمی به‌صورت متمرکز و قابل تست انجام شود.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  decodeDataUrlBuffer,
  resolveMediaBuffer,
  type MediaBufferInput,
} from "../mediaWatermark.js";

export const LOCAL_MEDIA_FILENAME_RE =
  /^pm_[a-zA-Z0-9_-]{8,64}\.(jpg|jpeg|png|webp|gif|mp4|mov)$/;
export const LOCAL_MEDIA_PATH_RE =
  /^\/api\/media\/(pm_[a-zA-Z0-9_-]{8,64}\.(jpg|jpeg|png|webp|gif|mp4|mov))$/;

export const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

const MAX_STORED_MEDIA_FILES = 160;

export function isStoredMediaPath(raw: string): boolean {
  return LOCAL_MEDIA_PATH_RE.test(raw.trim());
}

export function savePostMediaBufferInDir(
  mediaDir: string,
  input: { buffer: Buffer; mime: string; ext: string }
): string {
  const rawExt = input.ext.toLowerCase().replace(/[^a-z0-9]/g, "");
  const safeExt = EXT_TO_MIME[rawExt] ? rawExt : input.mime.includes("video") ? "mp4" : "jpg";
  fs.mkdirSync(mediaDir, { recursive: true });
  const filename = `pm_${Date.now().toString(36)}_${crypto.randomBytes(8).toString("hex")}.${safeExt}`;
  const fullPath = path.resolve(mediaDir, filename);
  if (!fullPath.startsWith(path.resolve(mediaDir) + path.sep)) {
    throw new Error("Invalid media target path");
  }
  fs.writeFileSync(fullPath, input.buffer);

  try {
    const entries = fs
      .readdirSync(mediaDir)
      .filter((name) => LOCAL_MEDIA_FILENAME_RE.test(name))
      .map((name) => {
        const p = path.join(mediaDir, name);
        return { name, p, mtime: fs.statSync(p).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of entries.slice(MAX_STORED_MEDIA_FILES)) {
      fs.unlinkSync(stale.p);
    }
  } catch {
    // Non-fatal cleanup failure
  }

  return `/api/media/${filename}`;
}

export function readStoredMediaFileInDir(
  mediaDir: string,
  filenameOrPath: string
): { buffer: Buffer; mime: string; ext: string } | null {
  const trimmed = filenameOrPath.trim();
  const filename = trimmed.startsWith("/api/media/")
    ? trimmed.slice("/api/media/".length)
    : trimmed;
  if (!LOCAL_MEDIA_FILENAME_RE.test(filename)) return null;
  const resolvedDir = path.resolve(mediaDir);
  const resolved = path.resolve(resolvedDir, filename);
  if (!resolved.startsWith(resolvedDir + path.sep)) return null;
  try {
    if (!fs.existsSync(resolved)) return null;
    const buffer = fs.readFileSync(resolved);
    const ext = path.extname(filename).slice(1).toLowerCase();
    const mime = EXT_TO_MIME[ext] || "application/octet-stream";
    return { buffer, mime, ext };
  } catch {
    return null;
  }
}

export async function resolvePostMediaFromRefInDir(
  mediaDir: string,
  mediaRef: string
): Promise<MediaBufferInput | null> {
  const trimmed = mediaRef.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:")) {
    return decodeDataUrlBuffer(trimmed);
  }
  if (isStoredMediaPath(trimmed)) {
    return readStoredMediaFileInDir(mediaDir, trimmed);
  }
  return resolveMediaBuffer(trimmed);
}
