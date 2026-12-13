import { Router, type Request, type Response } from "express";
import { settings } from "../config.js";
import {
  requireFirebaseAdmin,
  requireFirebaseAuth,
  type FirebaseAuthRequest,
} from "../firebaseAuth.js";
import {
  DEFAULT_BOT_USERNAME,
  DOMESTIC_MESSENGERS,
  formatCaption,
  isValidTelegramChatId,
  isValidWatermarkImageUrl,
  safeExternalUrl,
  type DomesticMessengerKey,
  type MediaPosition,
  type MessengerKey,
  type StudioConfig,
  type WatermarkConfig,
  type WatermarkPosition,
} from "../shared/studio.js";
import {
  applyChannelWatermarkToMedia,
  decodeDataUrlBuffer,
  resolveMediaBuffer,
} from "../mediaWatermark.js";
import {
  callTelegramApi,
  dispatchDomesticRelays,
  getPollingStatus,
  getRelayCredentialsSummary,
  getRelayTokenConfigured,
  getRuntimeConfig,
  getRuntimeEvents,
  getRuntimeReportSummary,
  getWebhookSecretInfo,
  getWebhookUrlInfo,
  isAuthProtectedPreviewUrl,
  recordRuntimePublication,
  resetRuntimeConfig,
  resolveWebhookEndpointUrl,
  resolveWebhookSecret,
  sendTelegramMediaPost,
  setRelayCredentials,
  setRuntimeConfig,
  startTelegramPolling,
  stopTelegramPolling,
  syncTelegramBotCommands,
  testDomesticRelayConnection,
  type MediaBufferAttachment,
  type OutboundInlineButton,
  type ReportRangeKey,
  type RuntimeRelayOutcome,
} from "../telegramRuntime.js";

export const studioRouter = Router();

const sendHistoryByUser = new Map<string, number[]>();
const SEND_WINDOW_MS = 60_000;
const MAX_SENDS_PER_WINDOW = 15;

function checkSendRateLimit(key: string): boolean {
  const now = Date.now();
  const timestamps = (sendHistoryByUser.get(key) ?? []).filter((ts) => now - ts < SEND_WINDOW_MS);
  if (timestamps.length >= MAX_SENDS_PER_WINDOW) {
    sendHistoryByUser.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  sendHistoryByUser.set(key, timestamps);
  return true;
}

const VALID_MESSENGERS = new Set<MessengerKey>([
  "telegram",
  "rubika",
  "bale",
  "eitaa",
  "soroush",
  "igap",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeInlineKeyboard(raw: unknown): OutboundInlineButton[][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rows: OutboundInlineButton[][] = [];
  for (const row of raw.slice(0, 12)) {
    if (!Array.isArray(row)) continue;
    const cleanRow: OutboundInlineButton[] = [];
    for (const btn of row.slice(0, 4)) {
      if (!isPlainObject(btn) || typeof btn.text !== "string") continue;
      const text = btn.text.trim().slice(0, 64);
      if (!text) continue;
      if (typeof btn.url === "string" && btn.url.trim()) {
        const verified = safeExternalUrl(btn.url);
        if (verified) {
          cleanRow.push({ text, url: verified });
          continue;
        }
      }
      const cb =
        typeof btn.callback_data === "string" && btn.callback_data.trim()
          ? btn.callback_data.trim().slice(0, 64)
          : "preview:noop";
      cleanRow.push({ text, callback_data: cb });
    }
    if (cleanRow.length > 0) rows.push(cleanRow);
  }
  return rows.length > 0 ? rows : undefined;
}

const VALID_WM_POSITIONS = new Set<WatermarkPosition>([
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
  "center",
  "random",
]);

function sanitizeWatermarkInput(raw: unknown): WatermarkConfig | null {
  if (!isPlainObject(raw)) return null;
  const mode = raw.mode === "image" ? "image" : "text";
  const text = typeof raw.text === "string" ? raw.text.trim().slice(0, 80) : "";
  const imageDataUrl =
    typeof raw.imageDataUrl === "string" && isValidWatermarkImageUrl(raw.imageDataUrl)
      ? raw.imageDataUrl.trim()
      : "";
  const position: WatermarkPosition =
    typeof raw.position === "string" && VALID_WM_POSITIONS.has(raw.position as WatermarkPosition)
      ? (raw.position as WatermarkPosition)
      : "bottom-left";
  const opacityNum = Number(raw.opacity);
  const sizeNum = Number(raw.size);
  return {
    enabled: Boolean(raw.enabled),
    mode,
    text,
    imageDataUrl,
    position,
    opacity: Number.isFinite(opacityNum) ? Math.max(20, Math.min(100, Math.round(opacityNum))) : 75,
    size: Number.isFinite(sizeNum) ? Math.max(50, Math.min(200, Math.round(sizeNum))) : 100,
  };
}

function isValidDomesticMessenger(value: unknown): value is DomesticMessengerKey {
  return typeof value === "string" && (DOMESTIC_MESSENGERS as string[]).includes(value);
}

// Public read-only status (never leaks tokens or secrets)
studioRouter.get("/telegram/status", (_req: Request, res: Response) => {
  let apiHost = "api.telegram.org";
  try {
    apiHost = new URL(settings.telegramApiBaseUrl).host;
  } catch {
    apiHost = "api.telegram.org";
  }

  const configuredBotUsername = (getRuntimeConfig().botUsername || DEFAULT_BOT_USERNAME).replace(/^@/, "");
  const webhookUrlInfo = getWebhookUrlInfo();
  const webhookSecretInfo = getWebhookSecretInfo();
  res.json({
    configured: settings.telegramBotToken.length > 0,
    defaultBotUsername: configuredBotUsername,
    apiHost,
    webhookUrlConfigured: webhookUrlInfo.url !== null,
    resolvedWebhookUrl: webhookUrlInfo.url,
    webhookUrlSource: webhookUrlInfo.source,
    isPreviewUrl: isAuthProtectedPreviewUrl(webhookUrlInfo.url),
    webhookSecretConfigured: webhookSecretInfo.source !== "none",
    webhookSecretSource: webhookSecretInfo.source,
    channelsCount: getRuntimeConfig().channels.length,
    polling: getPollingStatus(),
    relaysConfigured: {
      rubika: getRelayTokenConfigured("rubika"),
      bale: getRelayTokenConfigured("bale"),
      eitaa: getRelayTokenConfigured("eitaa"),
      soroush: getRelayTokenConfigured("soroush"),
      igap: getRelayTokenConfigured("igap"),
    },
  });
});

// Masked server-side domestic messenger gateway credentials (admin only; never leaks raw tokens)
studioRouter.get("/relays/credentials", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, credentials: getRelayCredentialsSummary() });
});

studioRouter.post("/relays/credentials", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  if (!isValidDomesticMessenger(key)) {
    res.status(422).json({ ok: false, error: "پیام‌رسان انتخاب‌شده معتبر نیست." });
    return;
  }

  const clearToken = req.body?.clearToken === true;
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : undefined;
  const relayUrlRaw = typeof req.body?.relayUrl === "string" ? req.body.relayUrl.trim() : undefined;

  if (token && token.length > 300) {
    res.status(422).json({ ok: false, error: "طول توکن بیش از حد مجاز است." });
    return;
  }
  if (relayUrlRaw && safeExternalUrl(relayUrlRaw) === null) {
    res.status(422).json({
      ok: false,
      error: "نشانی سرویس انتقال (Worker URL) باید یک آدرس معتبر https:// یا http:// باشد.",
    });
    return;
  }

  const credential = setRelayCredentials(key, {
    token,
    clearToken,
    relayUrl: relayUrlRaw,
  });

  res.json({
    ok: true,
    credential,
    relaysConfigured: {
      rubika: getRelayTokenConfigured("rubika"),
      bale: getRelayTokenConfigured("bale"),
      eitaa: getRelayTokenConfigured("eitaa"),
      soroush: getRelayTokenConfigured("soroush"),
      igap: getRelayTokenConfigured("igap"),
    },
  });
});

studioRouter.post("/relays/test", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  const target = typeof req.body?.target === "string" ? req.body.target.trim() : "";
  if (!isValidDomesticMessenger(key)) {
    res.status(422).json({ ok: false, error: "پیام‌رسان انتخاب‌شده معتبر نیست." });
    return;
  }
  if (!target || target.length > 120) {
    res.status(422).json({ ok: false, error: "شناسه کانال مقصد در پیام‌رسان را وارد کنید." });
    return;
  }

  const outcome = await testDomesticRelayConnection({ key, target });
  res.status(outcome.ok ? 200 : 400).json({ ok: outcome.ok, outcome });
});

// Live Bot identity + webhook status via real Telegram Bot API (requires signed-in user)
studioRouter.get("/telegram/me", requireFirebaseAuth, async (_req: FirebaseAuthRequest, res: Response) => {
  if (!settings.telegramBotToken) {
    res.json({
      ok: true,
      configured: false,
      bot: null,
      webhook: null,
      polling: getPollingStatus(),
      isPreviewUrl: isAuthProtectedPreviewUrl(resolveWebhookEndpointUrl()),
    });
    return;
  }

  const [meRes, hookRes] = await Promise.all([
    callTelegramApi<{ id: number; first_name: string; username?: string; can_join_groups?: boolean }>("getMe"),
    callTelegramApi<{
      url?: string;
      pending_update_count?: number;
      last_error_message?: string;
    }>("getWebhookInfo"),
  ]);

  if (!meRes.ok || !meRes.result) {
    res.status(502).json({
      ok: false,
      error: meRes.description || "دریافت اطلاعات ربات از تلگرام ناموفق بود.",
    });
    return;
  }

  res.json({
    ok: true,
    configured: true,
    bot: {
      id: meRes.result.id,
      firstName: meRes.result.first_name,
      username: meRes.result.username || "",
      link: meRes.result.username ? `https://t.me/${meRes.result.username}` : null,
    },
    webhook: hookRes.ok && hookRes.result
      ? {
          url: hookRes.result.url || "",
          pendingUpdateCount: hookRes.result.pending_update_count ?? 0,
          lastErrorMessage: hookRes.result.last_error_message || "",
        }
      : null,
    polling: getPollingStatus(),
    isPreviewUrl: isAuthProtectedPreviewUrl(resolveWebhookEndpointUrl()),
  });
});

// Start / stop Telegram Long Polling (admin only)
studioRouter.post("/telegram/polling/start", requireFirebaseAdmin, async (_req: FirebaseAuthRequest, res: Response) => {
  const result = await startTelegramPolling();
  if (!result.ok) {
    res.status(502).json(result);
    return;
  }
  res.json(result);
});

studioRouter.post("/telegram/polling/stop", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  stopTelegramPolling();
  res.json({ ok: true, polling: getPollingStatus() });
});

// Register webhook using server-configured TELEGRAM_WEBHOOK_PUBLIC_URL + TELEGRAM_WEBHOOK_SECRET (admin only)
studioRouter.post("/telegram/webhook/enable", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const url = resolveWebhookEndpointUrl();
  if (!url) {
    res.status(400).json({
      ok: false,
      error: "آدرس عمومی HTTPS برای ثبت Webhook یافت نشد. متغیر TELEGRAM_WEBHOOK_PUBLIC_URL را در Secrets قرار دهید.",
    });
    return;
  }
  if (isAuthProtectedPreviewUrl(url) && req.body?.force !== true) {
    res.status(400).json({
      ok: false,
      error:
        "آدرس فعلی پیش‌نمایش پشت صفحهٔ ورود گوگل است و تلگرام هنگام ارسال پیام خطای 302 Found می‌گیرد. در این محیط از دکمهٔ «دریافت مستقیم (Polling)» استفاده کنید یا پس از انتشار عمومی (Publish)، Webhook را فعال نمایید.",
    });
    return;
  }
  const secretToken = resolveWebhookSecret();
  if (!secretToken) {
    res.status(400).json({
      ok: false,
      error: "ابتدا توکن ربات (TELEGRAM_BOT_TOKEN) را در Settings → Secrets ذخیره کنید.",
    });
    return;
  }

  stopTelegramPolling();

  const result = await callTelegramApi("setWebhook", {
    url,
    secret_token: secretToken,
    allowed_updates: ["message", "callback_query"],
  });

  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.description });
    return;
  }
  await syncTelegramBotCommands().catch(() => false);
  res.json({ ok: true, url, polling: getPollingStatus() });
});

studioRouter.post("/telegram/webhook/disable", requireFirebaseAdmin, async (_req: FirebaseAuthRequest, res: Response) => {
  const result = await callTelegramApi("deleteWebhook", { drop_pending_updates: false });
  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.description });
    return;
  }
  res.json({ ok: true, polling: getPollingStatus() });
});

// Verify a Telegram channel/chat via getChat + getChatMember
studioRouter.post("/telegram/verify-chat", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({
      ok: false,
      error: "شناسه چت نامعتبر است. مثال: @channel_username یا -1001234567890",
    });
    return;
  }

  const [meRes, chatRes] = await Promise.all([
    callTelegramApi<{ id: number }>("getMe"),
    callTelegramApi<{ id: number; title?: string; username?: string; type?: string }>("getChat", {
      chat_id: chatId,
    }),
  ]);

  if (!chatRes.ok || !chatRes.result) {
    res.status(502).json({
      ok: false,
      error: chatRes.description || "کانال یافت نشد یا ربات به آن دسترسی ندارد.",
    });
    return;
  }

  let botStatus = "unknown";
  if (meRes.ok && meRes.result?.id) {
    const memberRes = await callTelegramApi<{ status?: string }>("getChatMember", {
      chat_id: chatRes.result.id,
      user_id: meRes.result.id,
    });
    if (memberRes.ok && memberRes.result?.status) {
      botStatus = memberRes.result.status;
    }
  }

  res.json({
    ok: true,
    chat: {
      id: String(chatRes.result.id),
      title: chatRes.result.title || chatRes.result.username || chatId,
      username: chatRes.result.username || "",
      type: chatRes.result.type || "channel",
      botStatus,
      isAdmin: botStatus === "administrator" || botStatus === "creator",
    },
  });
});

// Publish a real message (and optional inline keyboard / domestic relays) to Telegram
studioRouter.post("/telegram/publish", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const uid = req.firebaseUser!.uid;
  if (!checkSendRateLimit(uid)) {
    res.status(429).json({
      ok: false,
      error: "تعداد ارسال‌ها در دقیقه به سقف مجاز رسید. کمی صبر کنید.",
    });
    return;
  }

  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({
      ok: false,
      error: "شناسه چت نامعتبر است. از فرمت @channel یا شناسه عددی -100... استفاده کنید.",
    });
    return;
  }

  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const rawMediaType = req.body?.mediaType;
  const mediaType =
    rawMediaType === "photo" || rawMediaType === "video" ? rawMediaType : undefined;
  const mediaData = typeof req.body?.mediaData === "string" ? req.body.mediaData.trim() : "";
  const mediaPosition: MediaPosition = req.body?.mediaPosition === "bottom" ? "bottom" : "top";
  const hasMedia = Boolean(mediaType && mediaData);

  if (hasMedia) {
    const validDataUrl = /^data:(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|quicktime));base64,[A-Za-z0-9+/=]+$/i.test(
      mediaData
    );
    const validHttpsUrl = safeExternalUrl(mediaData) !== null;
    if (!validDataUrl && !validHttpsUrl) {
      res.status(422).json({
        ok: false,
        error: "فرمت فایل یا نشانی رسانه معتبر نیست (فرمت‌های مجاز: JPG, PNG, WebP, GIF, MP4).",
      });
      return;
    }
    if (text.length > 4096) {
      res.status(422).json({ ok: false, error: "متن پیام نمی‌تواند بیش از ۴۰۹۶ کاراکتر باشد." });
      return;
    }
  } else if (!text || text.length > 4096) {
    res.status(422).json({ ok: false, error: "متن پیام باید بین ۱ تا ۴۰۹۶ کاراکتر باشد." });
    return;
  }

  const parseMode = req.body?.parseMode === "plain" ? "plain" : "HTML";
  const inlineKeyboard = sanitizeInlineKeyboard(req.body?.inlineKeyboard);

  const runtime = getRuntimeConfig();
  const matchedChannel =
    typeof req.body?.channelId === "string"
      ? runtime.channels.find((c) => c.id === req.body.channelId)
      : undefined;
  const watermarkCfg = sanitizeWatermarkInput(req.body?.watermark) ?? matchedChannel?.watermark;
  const shouldApplyServerWatermark =
    hasMedia &&
    req.body?.applyWatermark === true &&
    req.body?.watermarkApplied !== true &&
    Boolean(watermarkCfg?.enabled);
  const hasEnabledRelays = Boolean(
    matchedChannel &&
      DOMESTIC_MESSENGERS.some(
        (key) => runtime.modules[key] && matchedChannel.relays[key]?.enabled && matchedChannel.relays[key].target.trim()
      )
  );

  let outboundMediaBuffer: MediaBufferAttachment | undefined;
  if (hasMedia && mediaType && (shouldApplyServerWatermark || hasEnabledRelays)) {
    const resolvedInput = mediaData.startsWith("data:")
      ? decodeDataUrlBuffer(mediaData)
      : await resolveMediaBuffer(mediaData);
    if (resolvedInput) {
      if (shouldApplyServerWatermark && watermarkCfg) {
        const wmResult = await applyChannelWatermarkToMedia({
          input: resolvedInput,
          mediaKind: mediaType,
          watermark: watermarkCfg,
          seed: Number.isFinite(Number(req.body?.watermarkSeed))
            ? Number(req.body.watermarkSeed)
            : Date.now(),
        });
        outboundMediaBuffer = {
          buffer: wmResult.buffer,
          filename: `dastyar-media.${wmResult.ext}`,
          mime: wmResult.mime,
        };
      } else {
        outboundMediaBuffer = {
          buffer: resolvedInput.buffer,
          filename: `dastyar-media.${resolvedInput.ext}`,
          mime: resolvedInput.mime,
        };
      }
    }
  }

  const result = hasMedia
    ? await sendTelegramMediaPost({
        chatId,
        mediaType: mediaType!,
        mediaSource: mediaData,
        mediaBuffer: outboundMediaBuffer,
        caption: text,
        parseMode,
        mediaPosition,
        disableNotification: Boolean(req.body?.disableNotification),
        disableWebPagePreview: Boolean(req.body?.disableWebPagePreview),
        inlineKeyboard,
      })
    : await callTelegramApi<{
        message_id: number;
        chat?: { title?: string; username?: string };
      }>("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: parseMode === "plain" ? undefined : "HTML",
        disable_notification: Boolean(req.body?.disableNotification),
        disable_web_page_preview: Boolean(req.body?.disableWebPagePreview),
        reply_markup: inlineKeyboard ? { inline_keyboard: inlineKeyboard } : undefined,
      });

  const previewSummary = (
    text ||
    (typeof req.body?.rawText === "string" ? req.body.rawText : "") ||
    (mediaType === "video" ? "[ویدیو]" : "[تصویر]")
  )
    .replace(/\s+/g, " ")
    .slice(0, 140);

  if (!result.ok || !result.result) {
    recordRuntimePublication({
      source: "web",
      channelId: typeof req.body?.channelId === "string" ? req.body.channelId : chatId,
      channelName: chatId,
      chatId,
      status: "FAILED",
      messageId: 0,
      preview: previewSummary,
      errorMessage: result.description || "ارسال پیام به تلگرام ناموفق بود.",
      relays: [],
    });
    res.status(502).json({
      ok: false,
      error: result.description || "ارسال پیام به تلگرام ناموفق بود.",
    });
    return;
  }

  let relayResults: RuntimeRelayOutcome[] = [];
  const rawForRelay =
    typeof req.body?.rawText === "string" ? req.body.rawText.trim() : text;
  if (matchedChannel && (rawForRelay || hasMedia)) {
    relayResults = await dispatchDomesticRelays({
      rawText: rawForRelay.slice(0, 4096),
      hasMedia,
      channel: matchedChannel,
      defaultSignature: runtime.defaultChannelSignature,
      mediaKind: mediaType,
      mediaBuffer: outboundMediaBuffer,
    });
  }

  const chatLabel = result.result.chat?.title || result.result.chat?.username || matchedChannel?.name || chatId;
  recordRuntimePublication({
    source: "web",
    channelId: matchedChannel?.id || (typeof req.body?.channelId === "string" ? req.body.channelId : chatId),
    channelName: chatLabel,
    chatId,
    status: "PUBLISHED",
    messageId: result.result.message_id,
    preview: previewSummary,
    errorMessage: "",
    relays: relayResults,
  });

  res.json({
    ok: true,
    messageId: result.result.message_id,
    chatLabel,
    sentAt: new Date().toISOString(),
    relays: relayResults,
  });
});

// Edit an already-published Telegram message
studioRouter.post("/telegram/edit-message", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  const messageId = Number(req.body?.messageId);
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";

  if (!isValidTelegramChatId(chatId) || !Number.isInteger(messageId) || messageId <= 0) {
    res.status(422).json({ ok: false, error: "شناسه چت یا شماره پیام نامعتبر است." });
    return;
  }
  if (!text || text.length > 4096) {
    res.status(422).json({ ok: false, error: "متن ویرایش‌شده باید بین ۱ تا ۴۰۹۶ کاراکتر باشد." });
    return;
  }

  const result = await callTelegramApi("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
  });

  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.description });
    return;
  }
  res.json({ ok: true });
});

// Delete an already-published Telegram message
studioRouter.post("/telegram/delete-message", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  const messageId = Number(req.body?.messageId);

  if (!isValidTelegramChatId(chatId) || !Number.isInteger(messageId) || messageId <= 0) {
    res.status(422).json({ ok: false, error: "شناسه چت یا شماره پیام نامعتبر است." });
    return;
  }

  const result = await callTelegramApi("deleteMessage", {
    chat_id: chatId,
    message_id: messageId,
  });

  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.description });
    return;
  }
  res.json({ ok: true });
});

// Sync active live bot webhook config snapshot from the verified admin dashboard
studioRouter.post("/bot-runtime/sync", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const body = req.body;
  if (
    !isPlainObject(body) ||
    typeof body.botName !== "string" ||
    !Array.isArray(body.channels) ||
    !isPlainObject(body.screens) ||
    !isPlainObject(body.modules)
  ) {
    res.status(422).json({ ok: false, error: "ساختار تنظیمات معتبر نیست." });
    return;
  }
  if (body.channels.length > 50) {
    res.status(422).json({ ok: false, error: "تعداد کانال‌ها بیش از حد مجاز است." });
    return;
  }
  setRuntimeConfig(body as unknown as StudioConfig);
  const commandsSynced = settings.telegramBotToken
    ? await syncTelegramBotCommands().catch(() => false)
    : false;
  res.json({ ok: true, commandsSynced, syncedAt: new Date().toISOString() });
});

studioRouter.post("/bot-runtime/reset", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, config: resetRuntimeConfig() });
});

studioRouter.get("/bot-runtime/events", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, events: getRuntimeEvents() });
});

studioRouter.get("/bot-runtime/reports", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const raw = typeof req.query.range === "string" ? req.query.range : "7d";
  const range: ReportRangeKey =
    raw === "today" || raw === "7d" || raw === "30d" || raw === "all" ? raw : "7d";
  res.json({ ok: true, summary: getRuntimeReportSummary(range) });
});

studioRouter.post("/preview/format", (req: Request, res: Response) => {
  const rawText = typeof req.body?.rawText === "string" ? req.body.rawText.slice(0, 8000) : "";
  const channelId = typeof req.body?.channelId === "string" ? req.body.channelId : "";
  const messengerRaw = req.body?.messenger;
  const messenger: MessengerKey = VALID_MESSENGERS.has(messengerRaw) ? messengerRaw : "telegram";
  const hasMedia = Boolean(req.body?.hasMedia);

  const runtime = getRuntimeConfig();
  const channel = runtime.channels.find((c) => c.id === channelId) ?? runtime.channels[0];
  if (!channel) {
    res.status(404).json({ error: "هیچ کانالی تعریف نشده است." });
    return;
  }

  res.json(
    formatCaption({
      rawText,
      channel,
      defaultChannelSignature: runtime.defaultChannelSignature,
      messenger,
      hasMedia,
    })
  );
});
