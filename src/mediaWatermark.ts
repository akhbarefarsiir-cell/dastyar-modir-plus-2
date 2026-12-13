import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  resolveWatermarkPosition,
  safeExternalUrl,
  type FixedWatermarkPosition,
  type WatermarkConfig,
} from "./shared/studio.js";

const execFileAsync = promisify(execFile);

export interface MediaBufferInput {
  buffer: Buffer;
  ext: string;
  mime: string;
}

export interface WatermarkResult {
  buffer: Buffer;
  ext: string;
  mime: string;
  applied: boolean;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function estimateTextWidthPx(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) {
      units += 0.36;
    } else if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(ch)) {
      units += 0.56;
    } else if (/[A-ZWM@]/.test(ch)) {
      units += 0.82;
    } else if (/[a-z0-9_.\-/]/.test(ch)) {
      units += 0.58;
    } else {
      units += 0.95;
    }
  }
  return Math.max(fontSize * 1.5, Math.ceil(units * fontSize));
}

function hasRtlChars(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

function getOverlayExpr(
  pos: FixedWatermarkPosition,
  pad: number
): { x: string; y: string } {
  switch (pos) {
    case "top-left":
      return { x: String(pad), y: String(pad) };
    case "top-right":
      return { x: `main_w-overlay_w-${pad}`, y: String(pad) };
    case "center":
      return { x: "(main_w-overlay_w)/2", y: "(main_h-overlay_h)/2" };
    case "bottom-left":
      return { x: String(pad), y: `main_h-overlay_h-${pad}` };
    case "bottom-right":
    default:
      return { x: `main_w-overlay_w-${pad}`, y: `main_h-overlay_h-${pad}` };
  }
}

async function probeDimensions(
  filePath: string
): Promise<{ width: number; height: number } | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 10_000, maxBuffer: 512 * 1024 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number }>;
    };
    const st = parsed.streams?.[0];
    if (st?.width && st?.height && st.width > 0 && st.height > 0) {
      return { width: st.width, height: st.height };
    }
  } catch {
    // Fallback below if ffprobe cannot inspect stream metadata.
  }
  return null;
}

export function decodeDataUrlBuffer(dataUrl: string): MediaBufferInput | null {
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  let ext = "bin";
  if (mime === "image/png") ext = "png";
  else if (mime === "image/jpeg" || mime === "image/jpg") ext = "jpg";
  else if (mime === "image/webp") ext = "webp";
  else if (mime === "image/gif") ext = "gif";
  else if (mime === "video/mp4") ext = "mp4";
  else if (mime === "video/quicktime") ext = "mov";
  else if (mime === "video/webm") ext = "webm";
  return { buffer, ext, mime };
}

export async function resolveMediaBuffer(
  source: string,
  maxBytes = 20 * 1024 * 1024
): Promise<MediaBufferInput | null> {
  const trimmed = source.trim();
  if (trimmed.startsWith("data:")) {
    return decodeDataUrlBuffer(trimmed);
  }
  const safeUrl = safeExternalUrl(trimmed);
  if (!safeUrl) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);
  try {
    const res = await fetch(safeUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const lenHeader = Number(res.headers.get("content-length") || "0");
    if (lenHeader > maxBytes) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > maxBytes) return null;

    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    let mime = ct || "application/octet-stream";
    let ext = "bin";
    if (mime === "image/png" || /\.png(?:\?|$)/i.test(safeUrl)) {
      mime = "image/png";
      ext = "png";
    } else if (mime === "image/webp" || /\.webp(?:\?|$)/i.test(safeUrl)) {
      mime = "image/webp";
      ext = "webp";
    } else if (mime === "image/gif" || /\.gif(?:\?|$)/i.test(safeUrl)) {
      mime = "image/gif";
      ext = "gif";
    } else if (mime.startsWith("image/") || /\.(jpe?g)(?:\?|$)/i.test(safeUrl)) {
      mime = "image/jpeg";
      ext = "jpg";
    } else if (mime === "video/quicktime" || /\.mov(?:\?|$)/i.test(safeUrl)) {
      mime = "video/quicktime";
      ext = "mov";
    } else if (mime.startsWith("video/") || /\.(mp4|m4v)(?:\?|$)/i.test(safeUrl)) {
      mime = "video/mp4";
      ext = "mp4";
    }
    return { buffer: buf, ext, mime };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function applyChannelWatermarkToMedia(options: {
  input: MediaBufferInput;
  mediaKind: "photo" | "video" | "animation";
  watermark: WatermarkConfig;
  seed?: number;
}): Promise<WatermarkResult> {
  const { input, mediaKind, watermark, seed = 0 } = options;
  if (!watermark?.enabled) {
    return { ...input, applied: false };
  }

  const isImageMode = watermark.mode === "image";
  const imageSrc = (watermark.imageDataUrl || "").trim();
  const textSrc = (watermark.text || "").trim();
  if (isImageMode && !imageSrc) {
    return { ...input, applied: false };
  }
  if (!isImageMode && !textSrc) {
    return { ...input, applied: false };
  }

  let tempDir = "";
  try {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "dastyar-wm-"));
    const inputPath = path.join(tempDir, `input.${input.ext || (mediaKind === "photo" ? "jpg" : "mp4")}`);
    await fs.writeFile(inputPath, input.buffer);

    const probed = (await probeDimensions(inputPath)) ?? { width: 1080, height: 1080 };
    const evenW = Math.max(2, Math.floor(probed.width / 2) * 2);
    const evenH = Math.max(2, Math.floor(probed.height / 2) * 2);

    const pos = resolveWatermarkPosition(watermark.position, seed);
    const opacity = Math.max(0.2, Math.min(1, (watermark.opacity ?? 75) / 100));
    const scale = Math.max(0.5, Math.min(2, (watermark.size ?? 100) / 100));
    const minSide = Math.min(evenW, evenH);
    const pad = Math.max(12, Math.round(minSide * 0.032));
    const { x, y } = getOverlayExpr(pos, pad);

    let wmInputArgs: string[] = [];
    let wmFilter = "";

    if (isImageMode) {
      const logoBuf = await resolveMediaBuffer(imageSrc, 4 * 1024 * 1024);
      if (!logoBuf) {
        return { ...input, applied: false };
      }
      const logoPath = path.join(tempDir, `logo.${logoBuf.ext === "bin" ? "png" : logoBuf.ext}`);
      await fs.writeFile(logoPath, logoBuf.buffer);
      const logoDim = (await probeDimensions(logoPath)) ?? { width: 200, height: 100 };

      const targetHeight = Math.max(24, Math.round(evenH * 0.14 * scale));
      const ratio = logoDim.height > 0 ? logoDim.width / logoDim.height : 1;
      const clampedH = Math.min(targetHeight, Math.max(24, evenH - pad * 2));
      const rawW = Math.round(clampedH * ratio);
      const maxAllowedW = Math.max(32, Math.round(evenW * 0.72));
      const drawW = Math.max(20, Math.min(rawW, maxAllowedW));
      const drawH = Math.max(20, ratio > 0 ? Math.round(drawW / ratio) : clampedH);

      wmInputArgs = ["-i", logoPath];
      wmFilter = `[1:v]scale=${drawW}:${drawH},format=rgba,colorchannelmixer=aa=${opacity.toFixed(2)}[wm]`;
    } else {
      const baseFontSize = Math.max(14, Math.round(minSide * 0.042 * scale));
      const maxBadgeWidth = Math.max(120, Math.round(evenW - pad * 2));
      let fontSize = baseFontSize;
      let padX = Math.max(10, Math.round(fontSize * 0.65));
      let estTextW = estimateTextWidthPx(textSrc, fontSize);
      if (estTextW + padX * 2 > maxBadgeWidth && estTextW > 0) {
        const shrink = Math.max(0.5, (maxBadgeWidth - padX * 2) / estTextW);
        fontSize = Math.max(12, Math.floor(fontSize * shrink));
        padX = Math.max(8, Math.round(fontSize * 0.6));
        estTextW = estimateTextWidthPx(textSrc, fontSize);
      }
      const padY = Math.max(6, Math.round(fontSize * 0.36));
      const boxW = Math.min(maxBadgeWidth, Math.ceil(estTextW + padX * 2));
      const boxH = Math.max(28, Math.ceil(fontSize * 1.28 + padY * 2));
      const radius = Math.min(14, Math.round(boxH * 0.24));
      const rtl = hasRtlChars(textSrc);
      const fontFamily = rtl
        ? "Noto Naskh Arabic, DejaVu Sans, Noto Sans, sans-serif"
        : "DejaVu Sans, Noto Sans, sans-serif";
      const centerX = Math.round(boxW / 2);
      const textY = Math.round(boxH / 2 + fontSize * 0.35);

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${boxW}" height="${boxH}">
  <rect x="0" y="0" width="${boxW}" height="${boxH}" rx="${radius}" ry="${radius}" fill="rgba(15,23,42,0.72)"/>
  <text x="${centerX}" y="${textY}" font-family="${fontFamily}" font-size="${fontSize}" font-weight="bold" fill="#ffffff" text-anchor="middle" direction="${rtl ? "rtl" : "ltr"}">${escapeXml(textSrc)}</text>
</svg>`;
      const svgPath = path.join(tempDir, "watermark.svg");
      await fs.writeFile(svgPath, svg, "utf8");
      wmInputArgs = ["-f", "svg_pipe", "-i", svgPath];
      wmFilter = `[1:v]format=rgba,colorchannelmixer=aa=${opacity.toFixed(2)}[wm]`;
    }

    const basePrep = `[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2[base]`;
    const filterComplex = `${basePrep};${wmFilter};[base][wm]overlay=${x}:${y}[outv]`;

    if (mediaKind === "photo") {
      const outPath = path.join(tempDir, "out.jpg");
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          inputPath,
          ...wmInputArgs,
          "-filter_complex",
          filterComplex,
          "-map",
          "[outv]",
          "-frames:v",
          "1",
          "-q:v",
          "2",
          outPath,
        ],
        { timeout: 25_000, maxBuffer: 1024 * 1024 }
      );
      const outBuf = await fs.readFile(outPath);
      return { buffer: outBuf, ext: "jpg", mime: "image/jpeg", applied: true };
    }

    const outPath = path.join(tempDir, "out.mp4");
    const audioArgs =
      mediaKind === "animation"
        ? ["-an"]
        : ["-map", "0:a?", "-c:a", "aac", "-b:a", "128k"];

    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputPath,
        ...wmInputArgs,
        "-filter_complex",
        filterComplex,
        "-map",
        "[outv]",
        ...audioArgs,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "24",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        outPath,
      ],
      { timeout: 90_000, maxBuffer: 1024 * 1024 }
    );
    const outBuf = await fs.readFile(outPath);
    return { buffer: outBuf, ext: "mp4", mime: "video/mp4", applied: true };
  } catch (err) {
    console.warn("[dastyar] Server watermark failed, falling back to original media:", err);
    return { ...input, applied: false };
  } finally {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
