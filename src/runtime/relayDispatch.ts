/**
 * @file src/runtime/relayDispatch.ts
 * @summary ارسال خروجی به پیام‌رسان‌های داخلی و شبکه‌های اجتماعی همراه با اعتبارسنجی امن آدرس‌ها.
 * @description
 * از `src/telegramRuntime.ts` تفکیک شده است تا منطق ارسال به بله، سروش، ایتا، روبیکا، آی‌گپ
 * و شبکه‌های اجتماعی (ایکس، اینستاگرام و Workerهای واسط) به‌صورت مستقل و قابل تست نگهداری شود.
 */
import { validateSafeHttpUrl } from "../core/network.js";
import { sendIgapDirectMessage } from "../modules/messaging/igap.adapter.js";
import { sendRubikaDirectMessage } from "../modules/messaging/rubika.adapter.js";
import {
  DOMESTIC_GUIDE_MAP,
  safeExternalUrl,
  SOCIAL_GUIDE_MAP,
  type DomesticMessengerKey,
  type SocialPlatformKey,
} from "../shared/studio.js";

export interface RelayOutcome {
  messenger: string;
  key?: DomesticMessengerKey | SocialPlatformKey;
  ok: boolean;
  detail: string;
}

export interface RelayMediaAttachment {
  buffer: Buffer;
  filename: string;
  mime: string;
}

export function truncateForTwitter(rawPlain: string): string {
  const normalized = rawPlain.replace(/\n{3,}/g, "\n\n").trim();
  if (normalized.length <= 280) return normalized;
  return `${normalized.slice(0, 277).trimEnd()}…`;
}

function validateCustomEndpoint(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const check = validateSafeHttpUrl(trimmed, { allowHttp: true });
  return check.ok && check.url ? check.url.toString() : null;
}

export async function sendToSingleDomesticRelay(options: {
  key: DomesticMessengerKey;
  targetChatId: string;
  text: string;
  parseMode: "HTML" | "plain";
  token: string;
  customWorkerUrl: string;
  mediaKind?: "photo" | "video" | "animation" | "document";
  mediaBuffer?: RelayMediaAttachment;
}): Promise<RelayOutcome> {
  const { key, targetChatId, text, parseMode, token, mediaKind, mediaBuffer } = options;
  const label = DOMESTIC_GUIDE_MAP[key]?.nameFa || key;
  const rawWorker = options.customWorkerUrl.trim();
  const safeWorker = rawWorker ? validateCustomEndpoint(rawWorker) : null;

  if (rawWorker && !safeWorker) {
    return {
      key,
      messenger: label,
      ok: false,
      detail: "نشانی سرویس انتقال (Worker URL) نامعتبر یا غیرمجاز است.",
    };
  }

  if (key === "bale" || key === "soroush") {
    if (!token) {
      return {
        key,
        messenger: label,
        ok: false,
        detail: "توکن ربات این پیام‌رسان تنظیم نشده است.",
      };
    }
    const baseUrl =
      safeWorker || (key === "bale" ? "https://tapi.bale.ir" : "https://bot.splus.ir");
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      let res: Response;
      if (
        mediaBuffer &&
        (mediaKind === "photo" || mediaKind === "video" || mediaKind === "document")
      ) {
        const method =
          mediaKind === "video"
            ? "sendVideo"
            : mediaKind === "document"
              ? "sendDocument"
              : "sendPhoto";
        const field =
          mediaKind === "video" ? "video" : mediaKind === "document" ? "document" : "photo";
        const form = new FormData();
        form.append("chat_id", targetChatId);
        form.append(
          field,
          new Blob([new Uint8Array(mediaBuffer.buffer)], { type: mediaBuffer.mime }),
          mediaBuffer.filename
        );
        if (text.trim()) {
          form.append("caption", text.slice(0, 1024));
          if (parseMode === "HTML") form.append("parse_mode", "HTML");
        }
        res = await fetch(`${baseUrl}/bot${encodeURIComponent(token)}/${method}`, {
          method: "POST",
          body: form,
          signal: controller.signal,
        });
      } else {
        res = await fetch(`${baseUrl}/bot${encodeURIComponent(token)}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: targetChatId,
            text,
            parse_mode: parseMode === "HTML" ? "HTML" : undefined,
          }),
          signal: controller.signal,
        });
      }
      clearTimeout(timer);
      return {
        key,
        messenger: label,
        ok: res.ok,
        detail: res.ok ? "ارسال شد" : `خطای درگاه (${res.status})`,
      };
    } catch {
      return {
        key,
        messenger: label,
        ok: false,
        detail: "خطای ارتباط با سرور پیام‌رسان",
      };
    }
  }

  if (key === "eitaa") {
    if (!token) {
      return {
        key,
        messenger: label,
        ok: false,
        detail: "توکن ایتایار تنظیم نشده است.",
      };
    }
    const cleanTarget = targetChatId.replace(/^@/, "").trim();
    const baseUrl = safeWorker || "https://eitaayar.ir";
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 18_000);
      let res: Response;
      if (safeWorker && safeWorker !== "https://eitaayar.ir") {
        res = await fetch(safeWorker, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messenger: "eitaa",
            token,
            chatId: cleanTarget,
            text,
            parseMode,
          }),
          signal: controller.signal,
        });
      } else if (mediaBuffer) {
        const form = new FormData();
        form.append("chat_id", cleanTarget);
        form.append(
          "file",
          new Blob([new Uint8Array(mediaBuffer.buffer)], { type: mediaBuffer.mime }),
          mediaBuffer.filename
        );
        if (text.trim()) {
          form.append("caption", text);
        }
        res = await fetch(`${baseUrl}/api/${encodeURIComponent(token)}/sendFile`, {
          method: "POST",
          body: form,
          signal: controller.signal,
        });
      } else {
        res = await fetch(`${baseUrl}/api/${encodeURIComponent(token)}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cleanTarget,
            text,
          }),
          signal: controller.signal,
        });
      }
      clearTimeout(timer);
      return {
        key,
        messenger: label,
        ok: res.ok,
        detail: res.ok ? "ارسال شد" : `خطای ایتایار (${res.status})`,
      };
    } catch {
      return {
        key,
        messenger: label,
        ok: false,
        detail: "خطای ارتباط با سرور ایتا",
      };
    }
  }

  // Rubika / iGap: use native Metadata/TextSigns adapters directly when no custom Worker URL is set
  if (!safeWorker) {
    if (key === "rubika" && token) {
      const direct = await sendRubikaDirectMessage({
        token,
        chatId: targetChatId,
        htmlOrText: text,
        parseMode,
      });
      return { key, messenger: label, ok: direct.ok, detail: direct.detail };
    }
    if (key === "igap" && token) {
      const direct = await sendIgapDirectMessage({
        token,
        chatId: targetChatId,
        htmlOrText: text,
        parseMode,
      });
      return { key, messenger: label, ok: direct.ok, detail: direct.detail };
    }
    return {
      key,
      messenger: label,
      ok: false,
      detail: token
        ? "نشانی سرویس انتقال (Worker URL) وارد نشده است."
        : "توکن و نشانی سرویس انتقال ثبت نشده است.",
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const payload: Record<string, unknown> = {
      messenger: key,
      token,
      chatId: targetChatId.trim(),
      text,
      parseMode,
    };
    if (mediaBuffer && mediaBuffer.buffer.length <= 4 * 1024 * 1024) {
      payload.mediaType = mediaKind || "photo";
      payload.mediaFilename = mediaBuffer.filename;
      payload.mediaMime = mediaBuffer.mime;
      payload.mediaBase64 = mediaBuffer.buffer.toString("base64");
    }
    const res = await fetch(safeWorker, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return {
      key,
      messenger: label,
      ok: res.ok,
      detail: res.ok ? "ارسال شد" : `خطای سرویس انتقال (${res.status})`,
    };
  } catch {
    return {
      key,
      messenger: label,
      ok: false,
      detail: "خطای ارتباط با سرویس انتقال",
    };
  }
}

export async function sendToSingleSocialPlatform(options: {
  key: SocialPlatformKey;
  target: string;
  text: string;
  titleLine: string;
  token: string;
  customWorkerUrl: string;
  mediaKind?: "photo" | "video" | "animation" | "document";
  mediaBuffer?: RelayMediaAttachment;
  mediaUrl?: string;
}): Promise<RelayOutcome> {
  const { key, target, text, titleLine, token, mediaKind, mediaBuffer, mediaUrl } = options;
  const guide = SOCIAL_GUIDE_MAP[key];
  const label = guide?.nameFa || key;
  const rawWorker = options.customWorkerUrl.trim();
  const safeWorker = rawWorker ? validateCustomEndpoint(rawWorker) : null;

  if (rawWorker && !safeWorker) {
    return {
      key,
      messenger: label,
      ok: false,
      detail: "نشانی Worker نامعتبر یا غیرمجاز است.",
    };
  }

  if (guide.requiresMedia === "video" && mediaKind !== "video") {
    return {
      key,
      messenger: label,
      ok: false,
      detail: `${label} فقط محتوای ویدیویی می‌پذیرد (ویدیو ضمیمه نشده است).`,
    };
  }
  if (
    guide.requiresMedia === "photo_or_video" &&
    mediaKind !== "photo" &&
    mediaKind !== "video"
  ) {
    return {
      key,
      messenger: label,
      ok: false,
      detail: `${label} بدون عکس یا ویدیو امکان انتشار متن خالی ندارد.`,
    };
  }

  if (safeWorker) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      const payload: Record<string, unknown> = {
        platform: key,
        token,
        target: target.trim(),
        title: titleLine,
        text: key === "twitter" ? truncateForTwitter(text) : text.slice(0, guide.maxTextLength),
        mediaUrl: mediaUrl && safeExternalUrl(mediaUrl) ? mediaUrl : undefined,
      };
      if (mediaBuffer && mediaBuffer.buffer.length <= 4 * 1024 * 1024) {
        payload.mediaType = mediaKind || "photo";
        payload.mediaFilename = mediaBuffer.filename;
        payload.mediaMime = mediaBuffer.mime;
        payload.mediaBase64 = mediaBuffer.buffer.toString("base64");
      }
      const res = await fetch(safeWorker, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return {
        key,
        messenger: label,
        ok: res.ok,
        detail: res.ok ? "منتشر شد" : `خطای Worker (${res.status})`,
      };
    } catch {
      return {
        key,
        messenger: label,
        ok: false,
        detail: "خطای ارتباط با Worker پلتفرم",
      };
    }
  }

  if (!token) {
    return {
      key,
      messenger: label,
      ok: false,
      detail: `توکن (${guide.envName}) یا Worker URL تنظیم نشده است.`,
    };
  }

  if (key === "twitter") {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      const tweetText = truncateForTwitter(text);
      const res = await fetch("https://api.x.com/2/tweets", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: tweetText }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return {
        key,
        messenger: label,
        ok: res.ok,
        detail: res.ok ? "توییت ارسال شد" : `خطای X API (${res.status})`,
      };
    } catch {
      return { key, messenger: label, ok: false, detail: "خطای ارتباط با X API" };
    }
  }

  if (key === "instagram") {
    const publicMedia = mediaUrl && safeExternalUrl(mediaUrl);
    if (!publicMedia) {
      return {
        key,
        messenger: label,
        ok: false,
        detail: "برای Graph API مستقیم اینستاگرام بدون Worker، نشانی عمومی https رسانه لازم است.",
      };
    }
    try {
      const igUserId = encodeURIComponent(target.replace(/^@/, "").trim());
      const createRes = await fetch(`https://graph.facebook.com/v20.0/${igUserId}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(mediaKind === "video"
            ? { media_type: "REELS", video_url: publicMedia }
            : { image_url: publicMedia }),
          caption: text.slice(0, 2200),
          access_token: token,
        }),
      });
      const createData = (await createRes.json()) as {
        id?: string;
        error?: { message?: string };
      };
      if (!createRes.ok || !createData.id) {
        return {
          key,
          messenger: label,
          ok: false,
          detail: createData.error?.message || `خطای Meta (${createRes.status})`,
        };
      }
      const pubRes = await fetch(`https://graph.facebook.com/v20.0/${igUserId}/media_publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creation_id: createData.id,
          access_token: token,
        }),
      });
      return {
        key,
        messenger: label,
        ok: pubRes.ok,
        detail: pubRes.ok ? "در اینستاگرام منتشر شد" : `خطای انتشار Meta (${pubRes.status})`,
      };
    } catch {
      return { key, messenger: label, ok: false, detail: "خطای ارتباط با Meta Graph API" };
    }
  }

  return {
    key,
    messenger: label,
    ok: false,
    detail: `برای آپلود ${mediaKind === "video" ? "ویدیو" : "پست"} به ${label}، آدرس Worker واسط را هم ثبت کنید.`,
  };
}

export async function testSingleSocialConnection(options: {
  key: SocialPlatformKey;
  target: string;
  token: string;
  customWorkerUrl: string;
}): Promise<RelayOutcome> {
  const { key, target, token } = options;
  const guide = SOCIAL_GUIDE_MAP[key];
  const rawWorker = options.customWorkerUrl.trim();
  const safeWorker = rawWorker ? validateCustomEndpoint(rawWorker) : null;

  if (rawWorker && !safeWorker) {
    return {
      key,
      messenger: guide.nameFa,
      ok: false,
      detail: "نشانی Worker نامعتبر یا غیرمجاز است.",
    };
  }

  if (!token && !safeWorker) {
    return {
      key,
      messenger: guide.nameFa,
      ok: false,
      detail: `توکن (${guide.envName}) یا Worker URL تنظیم نشده است.`,
    };
  }

  if (safeWorker) {
    try {
      const res = await fetch(safeWorker, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: key,
          action: "ping",
          token,
          target: target.trim(),
        }),
      });
      return {
        key,
        messenger: guide.nameFa,
        ok: res.ok,
        detail: res.ok ? "Worker در دسترس و آماده است" : `پاسخ ناموفق Worker (${res.status})`,
      };
    } catch {
      return { key, messenger: guide.nameFa, ok: false, detail: "اتصال به Worker ناموفق بود." };
    }
  }

  if (key === "instagram" && token) {
    try {
      const igUserId = encodeURIComponent(target.replace(/^@/, "").trim());
      const res = await fetch(
        `https://graph.facebook.com/v20.0/${igUserId}?fields=id,username&access_token=${encodeURIComponent(token)}`
      );
      const data = (await res.json()) as {
        id?: string;
        username?: string;
        error?: { message?: string };
      };
      return {
        key,
        messenger: guide.nameFa,
        ok: Boolean(res.ok && data.id),
        detail:
          res.ok && data.id
            ? `متصل به اکانت @${data.username || data.id}`
            : data.error?.message || `خطای Meta (${res.status})`,
      };
    } catch {
      return { key, messenger: guide.nameFa, ok: false, detail: "خطای ارتباط با Meta Graph API" };
    }
  }

  if (key === "twitter" && token) {
    try {
      const res = await fetch("https://api.x.com/2/users/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      return {
        key,
        messenger: guide.nameFa,
        ok: res.ok,
        detail: res.ok ? "توکن X API معتبر است" : `خطای احراز هویت X API (${res.status})`,
      };
    } catch {
      return { key, messenger: guide.nameFa, ok: false, detail: "خطای ارتباط با X API" };
    }
  }

  return {
    key,
    messenger: guide.nameFa,
    ok: true,
    detail: `توکن ثبت شده است (برای انتشار واقعی ${guide.requiresMedia !== "none" ? "ویدیو/رسانه و " : ""}Worker را نیز تنظیم کنید).`,
  };
}
