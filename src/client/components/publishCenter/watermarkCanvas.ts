/**
 * @file src/client/components/publishCenter/watermarkCanvas.ts
 * @summary توابع اعمال واترمارک روی تصویر با Canvas و برچسب‌های وضعیت پست‌ها در مرکز انتشار.
 */
import {
  resolveWatermarkPosition,
  type ChannelConfig,
  type FixedWatermarkPosition,
} from "../../../shared/studio";
import type { PublishedPostDoc } from "../../firestoreService";

export const MAX_UPLOAD_BYTES = 14 * 1024 * 1024;

export const STATUS_LABELS: Record<PublishedPostDoc["status"], { text: string; cls: string }> = {
  PUBLISHED: { text: "منتشرشده", cls: "text-emerald-700" },
  EDITED: { text: "ویرایش‌شده", cls: "text-sky-700" },
  DRAFT: { text: "پیش‌نویس", cls: "text-slate-600" },
  DELETED: { text: "حذف‌شده", cls: "text-slate-400" },
  FAILED: { text: "ناموفق", cls: "text-red-600" },
};

export function loadImageElement(src: string, crossOrigin?: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

export function getCanvasCoords(
  pos: FixedWatermarkPosition,
  canvasW: number,
  canvasH: number,
  boxW: number,
  boxH: number,
  pad: number
): { x: number; y: number } {
  switch (pos) {
    case "top-left":
      return { x: pad, y: pad };
    case "top-right":
      return { x: canvasW - boxW - pad, y: pad };
    case "center":
      return { x: (canvasW - boxW) / 2, y: (canvasH - boxH) / 2 };
    case "bottom-left":
      return { x: pad, y: canvasH - boxH - pad };
    case "bottom-right":
    default:
      return { x: canvasW - boxW - pad, y: canvasH - boxH - pad };
  }
}

export async function applyWatermarkToImageDataUrl(
  baseDataUrl: string,
  channel: ChannelConfig,
  seed: number
): Promise<{ dataUrl: string; applied: boolean }> {
  const wm = channel.watermark;
  if (!wm.enabled) return { dataUrl: baseDataUrl, applied: false };
  const hasImageWm = wm.mode === "image" && Boolean(wm.imageDataUrl?.trim());
  const hasTextWm = wm.mode !== "image" && Boolean(wm.text.trim());
  if (!hasImageWm && !hasTextWm) return { dataUrl: baseDataUrl, applied: false };

  try {
    const baseImg = await loadImageElement(baseDataUrl);
    const width = baseImg.naturalWidth || baseImg.width;
    const height = baseImg.naturalHeight || baseImg.height;
    if (!width || !height) return { dataUrl: baseDataUrl, applied: false };

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { dataUrl: baseDataUrl, applied: false };

    ctx.drawImage(baseImg, 0, 0, width, height);

    const pos = resolveWatermarkPosition(wm.position, seed);
    const opacity = Math.max(0.2, Math.min(1, (wm.opacity ?? 75) / 100));
    const scale = Math.max(0.5, Math.min(2, (wm.size ?? 100) / 100));
    const pad = Math.max(14, Math.round(Math.min(width, height) * 0.032));

    ctx.save();
    ctx.globalAlpha = opacity;

    if (hasImageWm && wm.imageDataUrl) {
      const logo = await loadImageElement(
        wm.imageDataUrl,
        wm.imageDataUrl.startsWith("http")
      );
      const targetHeight = Math.max(24, Math.round(height * 0.14 * scale));
      const ratio =
        logo.naturalWidth && logo.naturalHeight ? logo.naturalWidth / logo.naturalHeight : 1;
      const drawH = Math.min(targetHeight, height - pad * 2);
      const drawW = Math.min(Math.round(drawH * ratio), width * 0.72);
      const finalH = ratio > 0 ? Math.round(drawW / ratio) : drawH;
      const { x, y } = getCanvasCoords(pos, width, height, drawW, finalH, pad);
      ctx.drawImage(logo, x, y, drawW, finalH);
    } else if (hasTextWm) {
      const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.042 * scale));
      const text = wm.text.trim();
      const hasRtl = /[\u0600-\u06FF\u0750-\u077F]/.test(text);
      ctx.font = `700 ${fontSize}px sans-serif`;
      ctx.textBaseline = "top";
      ctx.direction = hasRtl ? "rtl" : "ltr";
      ctx.textAlign = "left";
      const metrics = ctx.measureText(text);
      const padX = Math.max(10, Math.round(fontSize * 0.65));
      const padY = Math.max(6, Math.round(fontSize * 0.35));
      const boxW = Math.ceil(metrics.width + padX * 2);
      const boxH = Math.ceil(fontSize * 1.25 + padY * 2);
      const { x, y } = getCanvasCoords(pos, width, height, boxW, boxH, pad);

      ctx.fillStyle = "rgba(15, 23, 42, 0.68)";
      const radius = Math.min(10, Math.round(boxH * 0.24));
      ctx.beginPath();
      ctx.roundRect(x, y, boxW, boxH, radius);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x + padX, y + padY);
    }

    ctx.restore();
    return { dataUrl: canvas.toDataURL("image/jpeg", 0.92), applied: true };
  } catch {
    return { dataUrl: baseDataUrl, applied: false };
  }
}
