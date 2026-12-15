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
  SOCIAL_PLATFORMS,
  type DomesticMessengerKey,
  type ExtendedMessengerKey,
  type ForumTopicTargetType,
  type MediaPosition,
  type MessengerKey,
  type RepeatScheduleUnit,
  type ScheduleKind,
  type SocialPlatformKey,
  type StudioConfig,
  type TopicRoutingMode,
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
  createScheduledJob,
  createSingleForumTopic,
  deleteScheduledJob,
  dispatchDomesticRelays,
  dispatchSocialRelays,
  editForumTopicAndBinding,
  editTelegramMessageMedia,
  ensureForumTopicForChannel,
  getDefaultRoutingMode,
  getForumTopicBindings,
  getPollingStatus,
  getRelayCredentialsSummary,
  getRelayTokenConfigured,
  getRuntimeConfig,
  getRuntimeEvents,
  getRuntimeReportSummary,
  getScheduledJobById,
  getSocialCredentialsSummary,
  getSocialTokenConfigured,
  getWebhookSecretInfo,
  getWebhookUrlInfo,
  inspectForumGroup,
  isAuthProtectedPreviewUrl,
  isStoredMediaPath,
  listScheduledJobs,
  notifyReportsTopics,
  readStoredMediaFile,
  recordRuntimePublication,
  resetRuntimeConfig,
  resolvePostMediaFromRef,
  resolveWebhookEndpointUrl,
  resolveWebhookSecret,
  runScheduledJobNow,
  savePostMediaBuffer,
  sendTelegramMediaPost,
  setDefaultRoutingMode,
  setRelayCredentials,
  setRuntimeConfig,
  setSocialCredentials,
  setupGroupForumTopics,
  startTelegramPolling,
  stopTelegramPolling,
  syncTelegramBotCommands,
  testDomesticRelayConnection,
  testForumTopicBinding,
  testSocialConnection,
  toggleScheduledJob,
  updateForumTopicBindings,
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

const VALID_EXTENDED_MESSENGERS = new Set<ExtendedMessengerKey>([
  "telegram",
  "rubika",
  "bale",
  "eitaa",
  "soroush",
  "igap",
  "instagram",
  "youtube",
  "aparat",
  "tiktok",
  "twitter",
  "virasty",
]);

const VALID_SCHEDULE_KINDS = new Set<ScheduleKind>(["delay", "once", "recurring"]);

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

function isValidSocialPlatform(value: unknown): value is SocialPlatformKey {
  return typeof value === "string" && (SOCIAL_PLATFORMS as string[]).includes(value);
}

function buildSocialConfiguredMap(): Record<SocialPlatformKey, boolean> {
  return {
    instagram: getSocialTokenConfigured("instagram"),
    youtube: getSocialTokenConfigured("youtube"),
    aparat: getSocialTokenConfigured("aparat"),
    tiktok: getSocialTokenConfigured("tiktok"),
    twitter: getSocialTokenConfigured("twitter"),
    virasty: getSocialTokenConfigured("virasty"),
  };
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
    forumBindingsCount: getForumTopicBindings().length,
    defaultRoutingMode: getDefaultRoutingMode(),
    polling: getPollingStatus(),
    relaysConfigured: {
      rubika: getRelayTokenConfigured("rubika"),
      bale: getRelayTokenConfigured("bale"),
      eitaa: getRelayTokenConfigured("eitaa"),
      soroush: getRelayTokenConfigured("soroush"),
      igap: getRelayTokenConfigured("igap"),
    },
    socialConfigured: buildSocialConfiguredMap(),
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

// Masked server-side social & video platform credentials (admin only; never leaks raw tokens)
studioRouter.get("/social/credentials", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, credentials: getSocialCredentialsSummary() });
});

studioRouter.post("/social/credentials", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  if (!isValidSocialPlatform(key)) {
    res.status(422).json({ ok: false, error: "پلتفرم انتخاب‌شده معتبر نیست." });
    return;
  }

  const clearToken = req.body?.clearToken === true;
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : undefined;
  const relayUrlRaw = typeof req.body?.relayUrl === "string" ? req.body.relayUrl.trim() : undefined;

  if (token && token.length > 500) {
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

  const credential = setSocialCredentials(key, {
    token,
    clearToken,
    relayUrl: relayUrlRaw,
  });

  res.json({
    ok: true,
    credential,
    socialConfigured: buildSocialConfiguredMap(),
  });
});

studioRouter.post("/social/test", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  const target = typeof req.body?.target === "string" ? req.body.target.trim() : "";
  if (!isValidSocialPlatform(key)) {
    res.status(422).json({ ok: false, error: "پلتفرم انتخاب‌شده معتبر نیست." });
    return;
  }
  if (!target || target.length > 160) {
    res.status(422).json({ ok: false, error: "شناسه مقصد در پلتفرم را وارد کنید." });
    return;
  }

  const outcome = await testSocialConnection({ key, target });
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

// Automated Telegram Group Forum Topics builder (category topics + direct channel topics + reports topic)
studioRouter.post("/telegram/forum/setup-topics", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({
      ok: false,
      error: "شناسه گروه تلگرام نامعتبر است. مثال: -1001234567890 یا @group_username",
    });
    return;
  }

  const onlyMissing = req.body?.onlyMissing !== false;
  const extraGroups = Array.isArray(req.body?.extraGroups)
    ? req.body.extraGroups
        .filter((g: unknown): g is string => typeof g === "string" && g.trim().length > 0)
        .map((g: string) => g.trim().slice(0, 40))
        .slice(0, 30)
    : [];
  const outcome = await setupGroupForumTopics({ targetChatId: chatId, onlyMissing, extraGroups });
  if (!outcome.ok) {
    res.status(outcome.needsForumEnable || outcome.needsManageTopicsPermission ? 409 : 422).json(outcome);
    return;
  }
  res.json(outcome);
});

studioRouter.post("/telegram/forum/ensure-channel-topic", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const channelId = typeof req.body?.channelId === "string" ? req.body.channelId.trim().slice(0, 128) : "";
  const channelName = typeof req.body?.channelName === "string" ? req.body.channelName.trim().slice(0, 100) : "";
  const channelChatId = typeof req.body?.channelChatId === "string" ? req.body.channelChatId.trim().slice(0, 64) : "";
  if (!channelId || !channelName) {
    res.status(422).json({
      ok: false,
      error: "شناسه و نام کانال برای ساخت تاپیک اختصاصی الزامی است.",
    });
    return;
  }
  const forumChatIds = Array.isArray(req.body?.forumChatIds)
    ? req.body.forumChatIds
        .filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
        .map((id: string) => id.trim().slice(0, 64))
        .slice(0, 10)
    : undefined;

  const outcome = await ensureForumTopicForChannel({
    channelId,
    channelName,
    channelChatId,
    forumChatIds,
  });
  res.json(outcome);
});

studioRouter.post("/telegram/forum/inspect-group", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({
      ok: false,
      error: "شناسه گروه تلگرام نامعتبر است. مثال: -1001234567890 یا @group_username",
    });
    return;
  }
  const report = await inspectForumGroup(chatId);
  res.status(report.ok ? 200 : 422).json(report);
});

studioRouter.post("/telegram/forum/test-topic", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({ ok: false, error: "شناسه گروه تلگرام نامعتبر است." });
    return;
  }
  const threadNum = Number(req.body?.threadId);
  const threadId = Number.isFinite(threadNum) && threadNum >= 0 ? Math.floor(threadNum) : 0;
  const text = typeof req.body?.text === "string" ? req.body.text.slice(0, 600) : undefined;
  const outcome = await testForumTopicBinding({ chatId, threadId, text });
  res.status(outcome.ok ? 200 : 422).json(outcome);
});

studioRouter.post("/telegram/forum/test-report", requireFirebaseAdmin, async (_req: FirebaseAuthRequest, res: Response) => {
  const outcome = await notifyReportsTopics({
    category: "runtime",
    title: "تست زنده تاپیک گزارشات",
    detail: "ارتباط تاپیک گزارشات و باگ‌های ربات با موفقیت برقرار و تأیید شد.",
    bypassCooldown: true,
  });
  res.status(outcome.sentCount > 0 ? 200 : 422).json({
    ok: outcome.sentCount > 0,
    ...outcome,
  });
});

studioRouter.post("/telegram/forum/create-topic", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({ ok: false, error: "شناسه گروه تلگرام نامعتبر است." });
    return;
  }
  const targetType: ForumTopicTargetType =
    req.body?.targetType === "channel" || req.body?.targetType === "reports"
      ? req.body.targetType
      : "group";
  const topicTitle = typeof req.body?.topicTitle === "string" ? req.body.topicTitle.trim() : "";
  const groupName = typeof req.body?.groupName === "string" ? req.body.groupName.trim() : "";
  const targetChannelId =
    typeof req.body?.targetChannelId === "string" ? req.body.targetChannelId.trim() : undefined;
  const targetChannelIds = Array.isArray(req.body?.targetChannelIds)
    ? req.body.targetChannelIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 30)
    : undefined;

  const outcome = await createSingleForumTopic({
    chatId,
    topicTitle,
    targetType,
    groupName,
    targetChannelId,
    targetChannelIds,
  });
  res.status(outcome.ok ? 200 : 422).json(outcome);
});

studioRouter.post("/telegram/forum/edit-topic", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
  const bindingId = typeof req.body?.bindingId === "string" ? req.body.bindingId.trim() : "";
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  if (!isValidTelegramChatId(chatId)) {
    res.status(422).json({ ok: false, error: "شناسه گروه تلگرام نامعتبر است." });
    return;
  }
  const targetType: ForumTopicTargetType =
    req.body?.targetType === "channel" || req.body?.targetType === "reports"
      ? req.body.targetType
      : "group";
  const threadNum = Number(req.body?.threadId);
  const threadId = Number.isFinite(threadNum) && threadNum >= 0 ? Math.floor(threadNum) : 0;
  const topicTitle = typeof req.body?.topicTitle === "string" ? req.body.topicTitle.trim() : "";
  const chatTitle = typeof req.body?.chatTitle === "string" ? req.body.chatTitle.trim() : "";
  const groupName = typeof req.body?.groupName === "string" ? req.body.groupName.trim() : "";
  const targetChannelId =
    typeof req.body?.targetChannelId === "string" ? req.body.targetChannelId.trim() : undefined;
  const targetChannelIds = Array.isArray(req.body?.targetChannelIds)
    ? req.body.targetChannelIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 30)
    : undefined;
  const renameInTelegram = req.body?.renameInTelegram === true;

  const outcome = await editForumTopicAndBinding({
    bindingId,
    chatId,
    chatTitle,
    threadId,
    topicTitle,
    targetType,
    groupName,
    targetChannelId,
    targetChannelIds,
    renameInTelegram,
  });
  res.status(outcome.ok ? 200 : 422).json(outcome);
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
    const validLocalRef = isStoredMediaPath(mediaData);
    if (!validDataUrl && !validHttpsUrl && !validLocalRef) {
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
      (DOMESTIC_MESSENGERS.some(
        (key) => runtime.modules[key] && matchedChannel.relays[key]?.enabled && matchedChannel.relays[key].target.trim()
      ) ||
        SOCIAL_PLATFORMS.some(
          (key) =>
            runtime.socialModules?.[key] !== false &&
            matchedChannel.socialRelays?.[key]?.enabled &&
            matchedChannel.socialRelays[key].target.trim()
        ))
  );

  let outboundMediaBuffer: MediaBufferAttachment | undefined;
  let storedMediaUrl = "";
  if (hasMedia && mediaType) {
    if (isStoredMediaPath(mediaData)) {
      storedMediaUrl = mediaData;
    } else if (safeExternalUrl(mediaData)) {
      storedMediaUrl = safeExternalUrl(mediaData)!;
    }

    const needResolve =
      shouldApplyServerWatermark ||
      hasEnabledRelays ||
      isStoredMediaPath(mediaData) ||
      mediaData.startsWith("data:");
    if (needResolve) {
      const resolvedInput = await resolvePostMediaFromRef(mediaData);
      if (resolvedInput) {
        if (shouldApplyServerWatermark && watermarkCfg) {
          const wmResult = await applyChannelWatermarkToMedia({
            input: resolvedInput,
            mediaKind: mediaType,
            watermark: watermarkCfg,
            seed: Number.isFinite(Number(req.body?.watermarkSeed))
              ? Number(req.body?.watermarkSeed)
              : Date.now(),
          });
          outboundMediaBuffer = {
            buffer: wmResult.buffer,
            filename: `dastyar-media.${wmResult.ext}`,
            mime: wmResult.mime,
          };
          if (!storedMediaUrl || wmResult.applied) {
            storedMediaUrl = savePostMediaBuffer({
              buffer: wmResult.buffer,
              ext: wmResult.ext,
              mime: wmResult.mime,
            });
          }
        } else {
          outboundMediaBuffer = {
            buffer: resolvedInput.buffer,
            filename: `dastyar-media.${resolvedInput.ext}`,
            mime: resolvedInput.mime,
          };
          if (!storedMediaUrl) {
            storedMediaUrl = savePostMediaBuffer(resolvedInput);
          }
        }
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
    const errMsg = result.description || "ارسال پیام به تلگرام ناموفق بود.";
    recordRuntimePublication({
      source: "web",
      channelId: typeof req.body?.channelId === "string" ? req.body.channelId : chatId,
      channelName: chatId,
      chatId,
      status: "FAILED",
      messageId: 0,
      preview: previewSummary,
      errorMessage: errMsg,
      relays: [],
    });
    void notifyReportsTopics({
      category: "publish",
      title: "خطا در انتشار مستقیم از پنل وب",
      detail: `${matchedChannel?.name || chatId} (${chatId}): ${errMsg}`,
    });
    res.status(502).json({
      ok: false,
      error: errMsg,
    });
    return;
  }

  let relayResults: RuntimeRelayOutcome[] = [];
  const rawForRelay =
    typeof req.body?.rawText === "string" ? req.body.rawText.trim() : text;
  const boldFirstLineOverride =
    typeof req.body?.boldFirstLine === "boolean" ? req.body.boldFirstLine : undefined;
  const externalMediaUrl = hasMedia ? safeExternalUrl(mediaData) ?? undefined : undefined;
  if (matchedChannel && (rawForRelay || hasMedia)) {
    const [domesticOutcomes, socialOutcomes] = await Promise.all([
      dispatchDomesticRelays({
        rawText: rawForRelay.slice(0, 4096),
        hasMedia,
        channel: matchedChannel,
        defaultSignature: runtime.defaultChannelSignature,
        mediaKind: mediaType,
        mediaBuffer: outboundMediaBuffer,
      }),
      dispatchSocialRelays({
        rawText: rawForRelay.slice(0, 4096),
        hasMedia,
        channel: matchedChannel,
        defaultSignature: runtime.defaultChannelSignature,
        mediaKind: mediaType,
        mediaBuffer: outboundMediaBuffer,
        mediaUrl: externalMediaUrl,
        boldFirstLine: boldFirstLineOverride,
      }),
    ]);
    relayResults = [...domesticOutcomes, ...socialOutcomes];
    const failedRelays = relayResults.filter((r) => !r.ok);
    if (failedRelays.length > 0) {
      void notifyReportsTopics({
        category: "relay",
        title: "خطای انتشار در پلتفرم‌های جانبی",
        detail: `${matchedChannel.name}: ${failedRelays.map((r) => `${r.messenger}: ${r.detail}`).join(" | ")}`,
      });
    }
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
    mediaType: hasMedia ? mediaType : "",
    mediaUrl: hasMedia ? storedMediaUrl : "",
    sentAt: new Date().toISOString(),
    relays: relayResults,
  });
});

// Publish a single post/media batch to multiple Telegram channels (and their domestic relays) in one request
studioRouter.post("/telegram/publish-batch", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const uid = req.firebaseUser!.uid;
  if (!checkSendRateLimit(uid)) {
    res.status(429).json({
      ok: false,
      error: "تعداد ارسال‌ها در دقیقه به سقف مجاز رسید. کمی صبر کنید.",
    });
    return;
  }

  const rawTargets = req.body?.targets;
  if (!Array.isArray(rawTargets) || rawTargets.length === 0 || rawTargets.length > 25) {
    res.status(422).json({
      ok: false,
      error: "حداقل ۱ و حداکثر ۲۵ کانال مقصد برای ارسال هم‌زمان مجاز است.",
    });
    return;
  }

  const rawMediaType = req.body?.mediaType;
  const mediaType =
    rawMediaType === "photo" || rawMediaType === "video" ? rawMediaType : undefined;
  const mediaData = typeof req.body?.mediaData === "string" ? req.body.mediaData.trim() : "";
  const hasMedia = Boolean(mediaType && mediaData);

  if (hasMedia) {
    const validDataUrl = /^data:(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|quicktime));base64,[A-Za-z0-9+/=]+$/i.test(
      mediaData
    );
    const validHttpsUrl = safeExternalUrl(mediaData) !== null;
    const validLocalRef = isStoredMediaPath(mediaData);
    if (!validDataUrl && !validHttpsUrl && !validLocalRef) {
      res.status(422).json({
        ok: false,
        error: "فرمت فایل یا نشانی رسانه معتبر نیست (فرمت‌های مجاز: JPG, PNG, WebP, GIF, MP4).",
      });
      return;
    }
  }

  interface NormalizedTarget {
    channelId: string;
    chatId: string;
    text: string;
    rawText: string;
    parseMode: "HTML" | "plain";
    mediaPosition: MediaPosition;
    boldFirstLine?: boolean;
    disableNotification: boolean;
    disableWebPagePreview: boolean;
    watermark?: WatermarkConfig;
  }

  const targets: NormalizedTarget[] = [];
  for (const item of rawTargets) {
    if (!isPlainObject(item)) {
      res.status(422).json({ ok: false, error: "ساختار یکی از کانال‌های مقصد معتبر نیست." });
      return;
    }
    const chatId = typeof item.chatId === "string" ? item.chatId.trim() : "";
    if (!isValidTelegramChatId(chatId)) {
      res.status(422).json({
        ok: false,
        error: `شناسه چت نامعتبر است: ${chatId || "(خالی)"}`,
      });
      return;
    }
    const text = typeof item.text === "string" ? item.text.trim() : "";
    if (text.length > 4096 || (!hasMedia && !text)) {
      res.status(422).json({
        ok: false,
        error: "متن پیام برای هر کانال باید بین ۱ تا ۴۰۹۶ کاراکتر باشد (یا رسانه ضمیمه شود).",
      });
      return;
    }
    targets.push({
      channelId: typeof item.channelId === "string" ? item.channelId.trim() : "",
      chatId,
      text,
      rawText: typeof item.rawText === "string" ? item.rawText.trim() : text,
      parseMode: item.parseMode === "plain" ? "plain" : "HTML",
      mediaPosition: item.mediaPosition === "bottom" ? "bottom" : "top",
      boldFirstLine: typeof item.boldFirstLine === "boolean" ? item.boldFirstLine : undefined,
      disableNotification: Boolean(item.disableNotification),
      disableWebPagePreview: Boolean(item.disableWebPagePreview),
      watermark: sanitizeWatermarkInput(item.watermark) ?? undefined,
    });
  }

  const runtime = getRuntimeConfig();
  const applyWatermarkFlag = req.body?.applyWatermark === true;
  const watermarkSeed = Number.isFinite(Number(req.body?.watermarkSeed))
    ? Number(req.body?.watermarkSeed)
    : Date.now();
  const batchMediaUrl = hasMedia ? safeExternalUrl(mediaData) ?? undefined : undefined;
  let storedBatchMediaUrl = batchMediaUrl || (isStoredMediaPath(mediaData) ? mediaData : "");

  let resolvedInput: Awaited<ReturnType<typeof resolveMediaBuffer>> = null;
  if (hasMedia && mediaType) {
    const anyNeedsBuffer = targets.some((t) => {
      const matched = t.channelId ? runtime.channels.find((c) => c.id === t.channelId) : undefined;
      const wm = t.watermark ?? matched?.watermark;
      const needsWm = applyWatermarkFlag && Boolean(wm?.enabled);
      const hasRelays = Boolean(
        matched &&
          (DOMESTIC_MESSENGERS.some(
            (key) => runtime.modules[key] && matched.relays[key]?.enabled && matched.relays[key].target.trim()
          ) ||
            SOCIAL_PLATFORMS.some(
              (key) =>
                runtime.socialModules?.[key] !== false &&
                matched.socialRelays?.[key]?.enabled &&
                matched.socialRelays[key].target.trim()
            ))
      );
      return needsWm || hasRelays;
    });
    if (anyNeedsBuffer || mediaData.startsWith("data:") || isStoredMediaPath(mediaData)) {
      resolvedInput = await resolvePostMediaFromRef(mediaData);
      if (resolvedInput && !storedBatchMediaUrl) {
        storedBatchMediaUrl = savePostMediaBuffer(resolvedInput);
      }
    }
  }

  const wmBufferCache = new Map<string, MediaBufferAttachment>();
  const rawBufferAttachment: MediaBufferAttachment | undefined = resolvedInput
    ? {
        buffer: resolvedInput.buffer,
        filename: `dastyar-media.${resolvedInput.ext}`,
        mime: resolvedInput.mime,
      }
    : undefined;

  const results: Array<{
    channelId: string;
    chatId: string;
    ok: boolean;
    messageId: number;
    chatLabel: string;
    error: string;
    relays: RuntimeRelayOutcome[];
  }> = [];

  for (const target of targets) {
    const matchedChannel = target.channelId
      ? runtime.channels.find((c) => c.id === target.channelId)
      : undefined;
    const wmCfg = target.watermark ?? matchedChannel?.watermark;
    const shouldWm = Boolean(hasMedia && mediaType && applyWatermarkFlag && wmCfg?.enabled);

    let outboundMediaBuffer = rawBufferAttachment;
    if (shouldWm && resolvedInput && mediaType && wmCfg) {
      const cacheKey = `${mediaType}:${wmCfg.mode}:${wmCfg.text}:${wmCfg.imageDataUrl ?? ""}:${wmCfg.position}:${wmCfg.opacity}:${wmCfg.size ?? 100}:${wmCfg.position === "random" ? watermarkSeed : 0}`;
      let cached = wmBufferCache.get(cacheKey);
      if (!cached) {
        const wmRes = await applyChannelWatermarkToMedia({
          input: resolvedInput,
          mediaKind: mediaType,
          watermark: wmCfg,
          seed: watermarkSeed,
        });
        cached = {
          buffer: wmRes.buffer,
          filename: `dastyar-media.${wmRes.ext}`,
          mime: wmRes.mime,
        };
        wmBufferCache.set(cacheKey, cached);
      }
      outboundMediaBuffer = cached;
    }

    const sendRes = hasMedia
      ? await sendTelegramMediaPost({
          chatId: target.chatId,
          mediaType: mediaType!,
          mediaSource: mediaData,
          mediaBuffer: outboundMediaBuffer,
          caption: target.text,
          parseMode: target.parseMode,
          mediaPosition: target.mediaPosition,
          disableNotification: target.disableNotification,
          disableWebPagePreview: target.disableWebPagePreview,
        })
      : await callTelegramApi<{
          message_id: number;
          chat?: { title?: string; username?: string };
        }>("sendMessage", {
          chat_id: target.chatId,
          text: target.text,
          parse_mode: target.parseMode === "plain" ? undefined : "HTML",
          disable_notification: target.disableNotification,
          disable_web_page_preview: target.disableWebPagePreview,
        });

    const previewSummary = (
      target.text ||
      target.rawText ||
      (mediaType === "video" ? "[ویدیو]" : "[تصویر]")
    )
      .replace(/\s+/g, " ")
      .slice(0, 140);

    if (!sendRes.ok || !sendRes.result) {
      const errMsg = sendRes.description || "ارسال پیام به تلگرام ناموفق بود.";
      recordRuntimePublication({
        source: "web",
        channelId: matchedChannel?.id || target.channelId || target.chatId,
        channelName: matchedChannel?.name || target.chatId,
        chatId: target.chatId,
        status: "FAILED",
        messageId: 0,
        preview: previewSummary,
        errorMessage: errMsg,
        relays: [],
      });
      void notifyReportsTopics({
        category: "publish",
        title: "خطای ارسال گروهی از وب",
        detail: `${matchedChannel?.name || target.chatId}: ${errMsg}`,
      });
      results.push({
        channelId: target.channelId,
        chatId: target.chatId,
        ok: false,
        messageId: 0,
        chatLabel: matchedChannel?.name || target.chatId,
        error: errMsg,
        relays: [],
      });
      continue;
    }

    let relayResults: RuntimeRelayOutcome[] = [];
    if (matchedChannel && (target.rawText || hasMedia)) {
      const [domesticOutcomes, socialOutcomes] = await Promise.all([
        dispatchDomesticRelays({
          rawText: target.rawText.slice(0, 4096),
          hasMedia,
          channel: matchedChannel,
          defaultSignature: runtime.defaultChannelSignature,
          mediaKind: mediaType,
          mediaBuffer: outboundMediaBuffer,
        }),
        dispatchSocialRelays({
          rawText: target.rawText.slice(0, 4096),
          hasMedia,
          channel: matchedChannel,
          defaultSignature: runtime.defaultChannelSignature,
          mediaKind: mediaType,
          mediaBuffer: outboundMediaBuffer,
          mediaUrl: batchMediaUrl,
          boldFirstLine: target.boldFirstLine,
        }),
      ]);
      relayResults = [...domesticOutcomes, ...socialOutcomes];
      const failedRelays = relayResults.filter((r) => !r.ok);
      if (failedRelays.length > 0) {
        void notifyReportsTopics({
          category: "relay",
          title: "خطای انتشار گروهی در پلتفرم‌های جانبی",
          detail: `${matchedChannel.name}: ${failedRelays.map((r) => `${r.messenger}: ${r.detail}`).join(" | ")}`,
        });
      }
    }

    const chatLabel =
      sendRes.result.chat?.title ||
      sendRes.result.chat?.username ||
      matchedChannel?.name ||
      target.chatId;

    recordRuntimePublication({
      source: "web",
      channelId: matchedChannel?.id || target.channelId || target.chatId,
      channelName: chatLabel,
      chatId: target.chatId,
      status: "PUBLISHED",
      messageId: sendRes.result.message_id,
      preview: previewSummary,
      errorMessage: "",
      relays: relayResults,
    });

    results.push({
      channelId: target.channelId,
      chatId: target.chatId,
      ok: true,
      messageId: sendRes.result.message_id,
      chatLabel,
      error: "",
      relays: relayResults,
    });
  }

  const anySucceeded = results.some((r) => r.ok);
  res.status(anySucceeded ? 200 : 502).json({
    ok: anySucceeded,
    mediaType: hasMedia ? mediaType : "",
    mediaUrl: hasMedia ? storedBatchMediaUrl : "",
    results,
  });
});

// Upload post media for drafts/schedules and serve saved preview files safely
studioRouter.post("/media/upload", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const rawMediaType = req.body?.mediaType;
  const mediaType =
    rawMediaType === "photo" || rawMediaType === "video" ? rawMediaType : undefined;
  const mediaData = typeof req.body?.mediaData === "string" ? req.body.mediaData.trim() : "";
  if (!mediaType || !mediaData) {
    res.status(422).json({ ok: false, error: "فایل یا نشانی رسانه معتبر نیست." });
    return;
  }
  const external = safeExternalUrl(mediaData);
  if (external) {
    res.json({ ok: true, mediaType, mediaUrl: external });
    return;
  }
  if (isStoredMediaPath(mediaData)) {
    res.json({ ok: true, mediaType, mediaUrl: mediaData });
    return;
  }
  const decoded = decodeDataUrlBuffer(mediaData);
  if (!decoded) {
    res.status(422).json({ ok: false, error: "فرمت فایل رسانه پشتیبانی نمی‌شود." });
    return;
  }
  const mediaUrl = savePostMediaBuffer(decoded);
  res.json({ ok: true, mediaType, mediaUrl });
});

studioRouter.get("/media/:filename", (req: Request, res: Response) => {
  const filename = String(req.params.filename || "").trim();
  const file = readStoredMediaFile(filename);
  if (!file) {
    res.status(404).end();
    return;
  }
  res.setHeader("Content-Type", file.mime);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(file.buffer);
});

// Edit an already-published Telegram message (text, caption, or photo/video media)
studioRouter.post("/telegram/edit-message", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
  const messageId = Number(req.body?.messageId);
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const prevTypeRaw = req.body?.previousMediaType;
  const previousMediaType: "photo" | "video" | null =
    prevTypeRaw === "photo" || prevTypeRaw === "video" ? prevTypeRaw : null;
  const nextTypeRaw = req.body?.mediaType;
  const nextMediaType: "photo" | "video" | null =
    nextTypeRaw === "photo" || nextTypeRaw === "video" ? nextTypeRaw : null;
  const nextMediaData = typeof req.body?.mediaData === "string" ? req.body.mediaData.trim() : "";
  const mediaChanged = req.body?.mediaChanged === true;
  const removeMedia = req.body?.removeMedia === true;
  const mediaPosition: MediaPosition = req.body?.mediaPosition === "bottom" ? "bottom" : "top";

  if (!isValidTelegramChatId(chatId) || !Number.isInteger(messageId) || messageId <= 0) {
    res.status(422).json({ ok: false, error: "شناسه چت یا شماره پیام نامعتبر است." });
    return;
  }

  const hasNewMedia = mediaChanged && !removeMedia && Boolean(nextMediaType && nextMediaData);
  const finalHasMedia = hasNewMedia || (!removeMedia && Boolean(previousMediaType));

  if (finalHasMedia) {
    if (text.length > 1024 && !hasNewMedia) {
      res.status(422).json({
        ok: false,
        error: "کپشن پیام عکس یا ویدیو در تلگرام حداکثر ۱۰۲۴ کاراکتر است.",
      });
      return;
    }
    if (text.length > 4096) {
      res.status(422).json({ ok: false, error: "متن پیام نمی‌تواند بیش از ۴۰۹۶ کاراکتر باشد." });
      return;
    }
  } else if (!text || text.length > 4096) {
    res.status(422).json({ ok: false, error: "متن ویرایش‌شده باید بین ۱ تا ۴۰۹۶ کاراکتر باشد." });
    return;
  }

  if (hasNewMedia && nextMediaData) {
    const validDataUrl = /^data:(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|quicktime));base64,[A-Za-z0-9+/=]+$/i.test(
      nextMediaData
    );
    const validHttpsUrl = safeExternalUrl(nextMediaData) !== null;
    const validLocalRef = isStoredMediaPath(nextMediaData);
    if (!validDataUrl && !validHttpsUrl && !validLocalRef) {
      res.status(422).json({
        ok: false,
        error: "فرمت فایل یا نشانی رسانه معتبر نیست (فرمت‌های مجاز: JPG, PNG, WebP, GIF, MP4).",
      });
      return;
    }
  }

  // Case 1: Explicitly removing media from a media post -> replace with a text message
  if (removeMedia && previousMediaType) {
    const sendText = await callTelegramApi<{ message_id: number }>("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
    });
    if (!sendText.ok || !sendText.result) {
      res.status(502).json({ ok: false, error: sendText.description || "بروزرسانی پیام ناموفق بود." });
      return;
    }
    await callTelegramApi("deleteMessage", { chat_id: chatId, message_id: messageId }).catch(() => null);
    res.json({
      ok: true,
      messageId: sendText.result.message_id,
      mediaType: "",
      mediaUrl: "",
    });
    return;
  }

  // Case 2: Replacing or attaching photo/video during edit
  if (hasNewMedia && nextMediaType && nextMediaData) {
    const runtime = getRuntimeConfig();
    const matchedChannel =
      typeof req.body?.channelId === "string"
        ? runtime.channels.find((c) => c.id === req.body.channelId)
        : undefined;
    const watermarkCfg = matchedChannel?.watermark;
    const shouldWm = Boolean(req.body?.applyWatermark && watermarkCfg?.enabled);

    let outboundMediaBuffer: MediaBufferAttachment | undefined;
    let storedMediaUrl = safeExternalUrl(nextMediaData) ?? (isStoredMediaPath(nextMediaData) ? nextMediaData : "");
    const resolvedInput = await resolvePostMediaFromRef(nextMediaData);
    if (resolvedInput) {
      if (shouldWm && watermarkCfg) {
        const wmResult = await applyChannelWatermarkToMedia({
          input: resolvedInput,
          mediaKind: nextMediaType,
          watermark: watermarkCfg,
          seed: Date.now(),
        });
        outboundMediaBuffer = {
          buffer: wmResult.buffer,
          filename: `dastyar-media.${wmResult.ext}`,
          mime: wmResult.mime,
        };
        if (!storedMediaUrl || wmResult.applied) {
          storedMediaUrl = savePostMediaBuffer({
            buffer: wmResult.buffer,
            ext: wmResult.ext,
            mime: wmResult.mime,
          });
        }
      } else {
        outboundMediaBuffer = {
          buffer: resolvedInput.buffer,
          filename: `dastyar-media.${resolvedInput.ext}`,
          mime: resolvedInput.mime,
        };
        if (!storedMediaUrl) {
          storedMediaUrl = savePostMediaBuffer(resolvedInput);
        }
      }
    }

    if (previousMediaType && text.length <= 1024) {
      const editMediaRes = await editTelegramMessageMedia({
        chatId,
        messageId,
        mediaType: nextMediaType,
        mediaSource: nextMediaData,
        mediaBuffer: outboundMediaBuffer,
        caption: text,
        parseMode: "HTML",
      });
      if (editMediaRes.ok) {
        res.json({
          ok: true,
          messageId,
          mediaType: nextMediaType,
          mediaUrl: storedMediaUrl,
        });
        return;
      }
    }

    // Old post was text-only or Telegram cannot convert in-place: send replacement & delete old message
    const replacement = await sendTelegramMediaPost({
      chatId,
      mediaType: nextMediaType,
      mediaSource: nextMediaData,
      mediaBuffer: outboundMediaBuffer,
      caption: text,
      parseMode: "HTML",
      mediaPosition,
    });
    if (!replacement.ok || !replacement.result) {
      res.status(502).json({
        ok: false,
        error: replacement.description || "بروزرسانی رسانه پیام در تلگرام ناموفق بود.",
      });
      return;
    }
    await callTelegramApi("deleteMessage", { chat_id: chatId, message_id: messageId }).catch(() => null);
    res.json({
      ok: true,
      messageId: replacement.result.message_id,
      mediaType: nextMediaType,
      mediaUrl: storedMediaUrl,
    });
    return;
  }

  // Case 3: Keeping existing photo/video and updating caption only
  if (previousMediaType && !removeMedia) {
    const captionRes = await callTelegramApi("editMessageCaption", {
      chat_id: chatId,
      message_id: messageId,
      caption: text,
      parse_mode: "HTML",
    });
    if (!captionRes.ok) {
      if (captionRes.description?.toLowerCase().includes("message is not modified")) {
        res.json({ ok: true, messageId, mediaType: previousMediaType });
        return;
      }
      res.status(502).json({ ok: false, error: captionRes.description });
      return;
    }
    res.json({ ok: true, messageId, mediaType: previousMediaType });
    return;
  }

  // Case 4: Text-only edit (with automatic fallback to editMessageCaption for legacy media posts)
  const result = await callTelegramApi("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
  });

  if (!result.ok) {
    const desc = (result.description || "").toLowerCase();
    if (desc.includes("message is not modified")) {
      res.json({ ok: true, messageId });
      return;
    }
    if (desc.includes("there is no text in the message to edit")) {
      const capFallback = await callTelegramApi("editMessageCaption", {
        chat_id: chatId,
        message_id: messageId,
        caption: text.slice(0, 1024),
        parse_mode: "HTML",
      });
      if (capFallback.ok || capFallback.description?.toLowerCase().includes("message is not modified")) {
        res.json({ ok: true, messageId });
        return;
      }
      res.status(502).json({ ok: false, error: capFallback.description || result.description });
      return;
    }
    res.status(502).json({ ok: false, error: result.description });
    return;
  }
  res.json({ ok: true, messageId });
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

// Delayed, scheduled & recurring publish job queue
studioRouter.get("/scheduler/jobs", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const jobs = listScheduledJobs({
    ownerUid: req.firebaseUser!.uid,
    isAdmin: req.firebaseUser!.isAdmin,
  });
  res.json({ ok: true, jobs });
});

studioRouter.post("/scheduler/jobs", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const kindRaw = req.body?.kind;
  const kind: ScheduleKind = VALID_SCHEDULE_KINDS.has(kindRaw) ? kindRaw : "delay";
  const channelIds = Array.isArray(req.body?.channelIds)
    ? req.body.channelIds.filter((id: unknown): id is string => typeof id === "string").slice(0, 25)
    : [];
  const rawText = typeof req.body?.rawText === "string" ? req.body.rawText : "";
  const mediaTypeRaw = req.body?.mediaType;
  const mediaType =
    mediaTypeRaw === "photo" || mediaTypeRaw === "video" || mediaTypeRaw === "document"
      ? mediaTypeRaw
      : undefined;
  const mediaUrl = typeof req.body?.mediaUrl === "string" ? req.body.mediaUrl.trim() : undefined;
  if (mediaUrl) {
    const validDataUrl = /^data:(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|quicktime));base64,[A-Za-z0-9+/=]+$/i.test(
      mediaUrl
    );
    if (!validDataUrl && safeExternalUrl(mediaUrl) === null && !isStoredMediaPath(mediaUrl)) {
      res.status(422).json({ ok: false, error: "نشانی یا فرمت فایل رسانه معتبر نیست." });
      return;
    }
  }

  const delayNum = Number(req.body?.delayMinutes);
  const repeatNum = Number(req.body?.repeatIntervalMinutes);
  const repeatEveryNum = Number(req.body?.repeatEvery);
  const weekdayNum = Number(req.body?.scheduledWeekday);
  const tzOffsetNum = Number(req.body?.timezoneOffsetMinutes);
  const maxRunsNum = Number(req.body?.maxRuns);

  const rawRepeatUnit = req.body?.repeatUnit;
  const repeatUnit: RepeatScheduleUnit | undefined =
    rawRepeatUnit === "minutes" ||
    rawRepeatUnit === "hours" ||
    rawRepeatUnit === "days" ||
    rawRepeatUnit === "weeks" ||
    rawRepeatUnit === "daily_time" ||
    rawRepeatUnit === "weekly_time"
      ? rawRepeatUnit
      : undefined;

  const created = createScheduledJob({
    workspaceId: typeof req.body?.workspaceId === "string" ? req.body.workspaceId.trim().slice(0, 64) : "default",
    ownerUid: req.firebaseUser!.uid,
    channelIds,
    rawText,
    mediaType,
    mediaUrl,
    boldFirstLine: typeof req.body?.boldFirstLine === "boolean" ? req.body.boldFirstLine : undefined,
    kind,
    delayMinutes: Number.isFinite(delayNum) ? delayNum : undefined,
    runAt: typeof req.body?.runAt === "string" ? req.body.runAt : undefined,
    repeatIntervalMinutes: Number.isFinite(repeatNum) ? repeatNum : undefined,
    repeatUnit,
    repeatEvery: Number.isFinite(repeatEveryNum) ? repeatEveryNum : undefined,
    scheduledTime: typeof req.body?.scheduledTime === "string" ? req.body.scheduledTime.trim().slice(0, 8) : undefined,
    scheduledWeekday: Number.isFinite(weekdayNum) ? weekdayNum : undefined,
    timezoneOffsetMinutes: Number.isFinite(tzOffsetNum) ? tzOffsetNum : undefined,
    maxRuns: Number.isFinite(maxRunsNum) && maxRunsNum > 0 ? maxRunsNum : null,
  });

  if (!created.ok || !created.job) {
    res.status(422).json({ ok: false, error: created.error || "ثبت زمان‌بندی ناموفق بود." });
    return;
  }

  res.status(201).json({ ok: true, job: created.job });
});

studioRouter.patch("/scheduler/jobs/:id", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const id = String(req.params.id || "").trim();
  const existing = getScheduledJobById(id);
  if (!existing) {
    res.status(404).json({ ok: false, error: "کار زمان‌بندی‌شده یافت نشد." });
    return;
  }
  if (!req.firebaseUser!.isAdmin && existing.ownerUid !== req.firebaseUser!.uid) {
    res.status(403).json({ ok: false, error: "شما مجاز به تغییر این کار زمان‌بندی‌شده نیستید." });
    return;
  }
  const paused = typeof req.body?.paused === "boolean" ? req.body.paused : undefined;
  const updated = toggleScheduledJob(id, paused);
  res.json({ ok: true, job: updated });
});

studioRouter.post("/scheduler/jobs/:id/run", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const id = String(req.params.id || "").trim();
  const existing = getScheduledJobById(id);
  if (!existing) {
    res.status(404).json({ ok: false, error: "کار زمان‌بندی‌شده یافت نشد." });
    return;
  }
  if (!req.firebaseUser!.isAdmin && existing.ownerUid !== req.firebaseUser!.uid) {
    res.status(403).json({ ok: false, error: "شما مجاز به اجرای این کار زمان‌بندی‌شده نیستید." });
    return;
  }
  const updated = await runScheduledJobNow(id);
  res.json({ ok: true, job: updated });
});

studioRouter.delete("/scheduler/jobs/:id", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const id = String(req.params.id || "").trim();
  const existing = getScheduledJobById(id);
  if (!existing) {
    res.status(404).json({ ok: false, error: "کار زمان‌بندی‌شده یافت نشد." });
    return;
  }
  if (!req.firebaseUser!.isAdmin && existing.ownerUid !== req.firebaseUser!.uid) {
    res.status(403).json({ ok: false, error: "شما مجاز به حذف این کار زمان‌بندی‌شده نیستید." });
    return;
  }
  deleteScheduledJob(id);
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
  setRuntimeConfig(body as unknown as StudioConfig, {
    replaceForumBindings: body.replaceForumBindings === true,
  });
  const commandsSynced = settings.telegramBotToken
    ? await syncTelegramBotCommands().catch(() => false)
    : false;
  res.json({
    ok: true,
    commandsSynced,
    syncedAt: new Date().toISOString(),
    topicForumBindings: getForumTopicBindings(),
  });
});

studioRouter.get("/bot-runtime/forum-bindings", requireFirebaseAuth, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, bindings: getForumTopicBindings() });
});

studioRouter.put("/bot-runtime/forum-bindings", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
  if (!Array.isArray(req.body?.bindings) || req.body.bindings.length > 80) {
    res.status(422).json({ ok: false, error: "لیست اتصالات تاپیک معتبر نیست (حداکثر ۸۰ مورد)." });
    return;
  }
  const saved = updateForumTopicBindings(req.body.bindings);
  res.json({ ok: true, bindings: saved });
});

studioRouter.post("/bot-runtime/routing-mode", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
  const rawMode = req.body?.mode;
  if (rawMode !== "auto" && rawMode !== "ask" && rawMode !== "defaults" && rawMode !== "group") {
    res.status(422).json({ ok: false, error: "حالت هدایت پیام معتبر نیست." });
    return;
  }
  const saved = setDefaultRoutingMode(rawMode as TopicRoutingMode);
  res.json({ ok: true, mode: saved });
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
  const messenger: ExtendedMessengerKey = VALID_EXTENDED_MESSENGERS.has(messengerRaw)
    ? messengerRaw
    : "telegram";
  const hasMedia = Boolean(req.body?.hasMedia);
  const boldFirstLine =
    typeof req.body?.boldFirstLine === "boolean" ? req.body.boldFirstLine : undefined;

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
      boldFirstLine,
    })
  );
});
