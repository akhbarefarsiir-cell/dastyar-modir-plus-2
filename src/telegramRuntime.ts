import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { INSECURE_SECRET_VALUES, settings } from "./config.js";
import {
  applyChannelWatermarkToMedia,
  type MediaBufferInput,
} from "./mediaWatermark.js";
import {
  applyDefaultButtonIcons,
  CHANNEL_FONT_LABELS,
  createDefaultChannel,
  createDefaultStudioConfig,
  DEFAULT_BOT_USERNAME,
  DOMESTIC_GUIDE_MAP,
  DOMESTIC_MESSENGER_GUIDES,
  DOMESTIC_MESSENGERS,
  formatCaption,
  groupButtonsByRow,
  isValidTelegramChatId,
  isValidWatermarkImageUrl,
  MEDIA_POSITION_LABELS,
  NAMED_RULE_META,
  QUEUE_MODE_LABELS,
  resolveWatermarkPosition,
  safeExternalUrl,
  safeTelegramUrl,
  SCREEN_ORDER,
  SIGNATURE_POSITION_LABELS,
  SUPER_ADMIN_EMAIL,
  WATERMARK_POSITION_LABELS,
  type BotButtonItem,
  type BotSubmenuConfig,
  type ChannelConfig,
  type ChannelFontPreset,
  type DomesticMessengerKey,
  type MediaPosition,
  type MenuScreenId,
  type NamedRuleKey,
  type QueueMode,
  type SignaturePosition,
  type StudioConfig,
  type WatermarkPosition,
} from "./shared/studio.js";

export interface BotRuntimeEvent {
  id: string;
  at: string;
  telegramUserId: number;
  username: string;
  kind: "command" | "callback" | "message" | "relay" | "error";
  summary: string;
}

export interface RuntimeRelayOutcome {
  messenger: string;
  key?: DomesticMessengerKey;
  ok: boolean;
  detail: string;
}

export interface RuntimePublicationRecord {
  id: string;
  at: string;
  source: "web" | "telegram";
  channelId: string;
  channelName: string;
  chatId: string;
  status: "PUBLISHED" | "FAILED";
  messageId: number;
  preview: string;
  errorMessage: string;
  relays: RuntimeRelayOutcome[];
}

export type ReportRangeKey = "today" | "7d" | "30d" | "all";

type PendingBotAction =
  | { type: "add_channel" }
  | { type: "edit_channel_signature"; channelId: string }
  | { type: "edit_channel_watermark"; channelId: string }
  | { type: "edit_channel_watermark_image"; channelId: string }
  | { type: "add_custom_rule"; channelId: string }
  | { type: "edit_relay_target"; channelId: string; messenger: DomesticMessengerKey }
  | { type: "rename_workspace" }
  | { type: "edit_default_signature" };

interface TelegramUserSession {
  screen: MenuScreenId;
  workspaceName: string;
  selectedChannelId: string | null;
  pendingAction: PendingBotAction | null;
}

interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  error_code?: number;
  aborted?: boolean;
  description?: string;
  result?: T;
}

export interface TelegramPollingStatus {
  running: boolean;
  startedAt: string | null;
  processedCount: number;
  lastError: string | null;
}

export interface OutboundInlineButton {
  text: string;
  url?: string;
  callback_data?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(
  __dirname,
  __dirname.includes(`${path.sep}dist${path.sep}`) ? "../.." : ".."
);
const RUNTIME_STORE_FILE = path.join(projectRoot, "data", "bot-runtime.json");
const RELAY_SECRETS_FILE = path.join(projectRoot, "data", "relay-secrets.json");

interface RelaySecretsStore {
  tokens: Partial<Record<DomesticMessengerKey, string>>;
  relayUrls: Partial<Record<DomesticMessengerKey, string>>;
}

function loadRelaySecrets(): RelaySecretsStore {
  try {
    if (fs.existsSync(RELAY_SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(RELAY_SECRETS_FILE, "utf8")) as Partial<RelaySecretsStore>;
      return {
        tokens: parsed.tokens ?? {},
        relayUrls: parsed.relayUrls ?? {},
      };
    }
  } catch {
    // Ignore malformed file and reset in memory.
  }
  return { tokens: {}, relayUrls: {} };
}

let relaySecrets: RelaySecretsStore = loadRelaySecrets();

function persistRelaySecrets(): void {
  try {
    fs.mkdirSync(path.dirname(RELAY_SECRETS_FILE), { recursive: true });
    const tmpFile = `${RELAY_SECRETS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(relaySecrets), "utf8");
    fs.renameSync(tmpFile, RELAY_SECRETS_FILE);
  } catch (err) {
    console.warn("[dastyar] Failed to persist relay secrets:", err);
  }
}

function getEnvRelayToken(key: DomesticMessengerKey): string {
  switch (key) {
    case "bale":
      return settings.baleBotToken.trim();
    case "soroush":
      return settings.soroushBotToken.trim();
    case "eitaa":
      return settings.eitaaBotToken.trim();
    case "rubika":
      return settings.rubikaBotToken.trim();
    case "igap":
      return settings.igapBotToken.trim();
  }
}

export function getEffectiveRelayToken(key: DomesticMessengerKey): string {
  const panelToken = (relaySecrets.tokens[key] || "").trim();
  return panelToken || getEnvRelayToken(key);
}

export function getEffectiveRelayUrl(key: DomesticMessengerKey): string {
  const saved = (relaySecrets.relayUrls[key] || "").trim();
  if (saved) return saved;
  if (key === "bale") return "https://tapi.bale.ir";
  if (key === "soroush") return "https://bot.splus.ir";
  if (key === "eitaa") return "https://eitaayar.ir";
  return "";
}

function maskTokenHint(token: string): string {
  if (!token) return "";
  if (token.length <= 8) return "••••";
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

export interface RelayCredentialStatus {
  configured: boolean;
  source: "panel" | "env" | "none";
  maskedHint: string;
  relayUrl: string;
}

export function getRelayCredentialsSummary(): Record<DomesticMessengerKey, RelayCredentialStatus> {
  const result = {} as Record<DomesticMessengerKey, RelayCredentialStatus>;
  for (const key of DOMESTIC_MESSENGERS) {
    const panelToken = (relaySecrets.tokens[key] || "").trim();
    const envToken = getEnvRelayToken(key);
    const activeToken = panelToken || envToken;
    result[key] = {
      configured: activeToken.length > 0,
      source: panelToken ? "panel" : envToken ? "env" : "none",
      maskedHint: maskTokenHint(activeToken),
      relayUrl: (relaySecrets.relayUrls[key] || "").trim(),
    };
  }
  return result;
}

export function setRelayCredentials(
  key: DomesticMessengerKey,
  patch: { token?: string; clearToken?: boolean; relayUrl?: string }
): RelayCredentialStatus {
  if (patch.clearToken) {
    delete relaySecrets.tokens[key];
  } else if (typeof patch.token === "string" && patch.token.trim().length > 0) {
    relaySecrets.tokens[key] = patch.token.trim().slice(0, 300);
  }
  if (typeof patch.relayUrl === "string") {
    const trimmedUrl = patch.relayUrl.trim();
    if (!trimmedUrl) {
      delete relaySecrets.relayUrls[key];
    } else {
      const verified = safeExternalUrl(trimmedUrl);
      if (verified) {
        relaySecrets.relayUrls[key] = verified.replace(/\/+$/, "").slice(0, 300);
      }
    }
  }
  persistRelaySecrets();
  return getRelayCredentialsSummary()[key];
}

const sessions = new Map<number, TelegramUserSession>();
const runtimeEvents: BotRuntimeEvent[] = [];
const runtimePublications: RuntimePublicationRecord[] = [];

function sanitizeRuntimeConfig(cfg: StudioConfig): StudioConfig {
  const base = createDefaultStudioConfig();
  const safeChannels = Array.isArray(cfg.channels)
    ? cfg.channels.filter((c) => c && c.chatId !== "@akhbarefarsi_demo")
    : [];
  return {
    ...base,
    ...cfg,
    channels: safeChannels,
    screens: applyDefaultButtonIcons(cfg.screens ?? base.screens),
  };
}

function loadRuntimeConfigFromDisk(): StudioConfig {
  try {
    if (fs.existsSync(RUNTIME_STORE_FILE)) {
      const raw = fs.readFileSync(RUNTIME_STORE_FILE, "utf8");
      const parsed = JSON.parse(raw) as StudioConfig;
      return sanitizeRuntimeConfig(parsed);
    }
  } catch (err) {
    console.warn("[dastyar] Failed to load persisted bot runtime config:", err);
  }
  return createDefaultStudioConfig();
}

function persistRuntimeConfig(): void {
  try {
    fs.mkdirSync(path.dirname(RUNTIME_STORE_FILE), { recursive: true });
    const tmpFile = `${RUNTIME_STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(runtimeConfig), "utf8");
    fs.renameSync(tmpFile, RUNTIME_STORE_FILE);
  } catch (err) {
    console.warn("[dastyar] Failed to persist bot runtime config:", err);
  }
}

let runtimeConfig: StudioConfig = loadRuntimeConfigFromDisk();

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function getRelayTokenConfigured(key: DomesticMessengerKey): boolean {
  return getEffectiveRelayToken(key).length > 0;
}

if (settings.supportUsername) {
  runtimeConfig.supportUsername = settings.supportUsername.replace(/^@/, "");
}
if (settings.announcementChannelUsername) {
  runtimeConfig.announcementChannelUsername = settings.announcementChannelUsername.replace(/^@/, "");
}
if (settings.defaultChannelSignature && !fs.existsSync(RUNTIME_STORE_FILE)) {
  runtimeConfig.defaultChannelSignature = settings.defaultChannelSignature.replace(/\\n/g, "\n");
}

export function getRuntimeConfig(): StudioConfig {
  return runtimeConfig;
}

export function setRuntimeConfig(next: StudioConfig): void {
  runtimeConfig = sanitizeRuntimeConfig(next);
  persistRuntimeConfig();
}

export function resetRuntimeConfig(): StudioConfig {
  runtimeConfig = createDefaultStudioConfig();
  persistRuntimeConfig();
  return runtimeConfig;
}

export function recordRuntimeEvent(entry: Omit<BotRuntimeEvent, "id" | "at">): void {
  runtimeEvents.unshift({
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
  });
  if (runtimeEvents.length > 60) {
    runtimeEvents.length = 60;
  }
}

export function getRuntimeEvents(): BotRuntimeEvent[] {
  return runtimeEvents;
}

export function recordRuntimePublication(
  entry: Omit<RuntimePublicationRecord, "id" | "at">
): void {
  runtimePublications.unshift({
    ...entry,
    id: `pub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
  });
  if (runtimePublications.length > 200) {
    runtimePublications.length = 200;
  }
}

export function getRuntimeReportSummary(range: ReportRangeKey = "all") {
  const now = Date.now();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const cutoffMs =
    range === "today"
      ? startOfToday.getTime()
      : range === "7d"
        ? now - 7 * 24 * 60 * 60 * 1000
        : range === "30d"
          ? now - 30 * 24 * 60 * 60 * 1000
          : 0;

  const filtered =
    cutoffMs > 0
      ? runtimePublications.filter((p) => Date.parse(p.at) >= cutoffMs)
      : runtimePublications;

  const published = filtered.filter((p) => p.status === "PUBLISHED").length;
  const failed = filtered.filter((p) => p.status === "FAILED").length;
  const total = filtered.length;
  const successRate = total > 0 ? Math.round((published / total) * 100) : 100;
  const fromWeb = filtered.filter((p) => p.source === "web").length;
  const fromTelegram = filtered.filter((p) => p.source === "telegram").length;

  const relayStats: Record<
    DomesticMessengerKey,
    { label: string; ok: number; failed: number }
  > = {
    bale: { label: "بله", ok: 0, failed: 0 },
    soroush: { label: "سروش پلاس", ok: 0, failed: 0 },
    eitaa: { label: "ایتا", ok: 0, failed: 0 },
    rubika: { label: "روبیکا", ok: 0, failed: 0 },
    igap: { label: "آیگپ", ok: 0, failed: 0 },
  };

  let relayOkTotal = 0;
  let relayFailTotal = 0;
  for (const pub of filtered) {
    for (const r of pub.relays) {
      if (r.ok) relayOkTotal += 1;
      else relayFailTotal += 1;
      if (r.key && relayStats[r.key]) {
        if (r.ok) relayStats[r.key].ok += 1;
        else relayStats[r.key].failed += 1;
      }
    }
  }

  const byChannelMap = new Map<
    string,
    { channelId: string; name: string; chatId: string; published: number; failed: number }
  >();
  for (const ch of runtimeConfig.channels) {
    byChannelMap.set(ch.id, {
      channelId: ch.id,
      name: ch.name,
      chatId: ch.chatId,
      published: 0,
      failed: 0,
    });
  }
  for (const pub of filtered) {
    const existing = byChannelMap.get(pub.channelId) ?? {
      channelId: pub.channelId,
      name: pub.channelName,
      chatId: pub.chatId,
      published: 0,
      failed: 0,
    };
    if (pub.status === "PUBLISHED") existing.published += 1;
    else existing.failed += 1;
    byChannelMap.set(pub.channelId, existing);
  }

  return {
    range,
    total,
    published,
    failed,
    successRate,
    fromWeb,
    fromTelegram,
    relayOkTotal,
    relayFailTotal,
    relayStats,
    channelBreakdown: Array.from(byChannelMap.values()),
    recentPublications: filtered.slice(0, 20),
    eventsCount: runtimeEvents.length,
    channelsCount: runtimeConfig.channels.length,
    defaultChannelsCount: runtimeConfig.channels.filter((c) => c.isDefault).length,
  };
}

function normalizeWebhookUrl(raw: string): string | null {
  const configured = raw.trim();
  if (!configured) return null;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== "https:") return null;
    if (parsed.pathname === "/" || parsed.pathname === "") {
      parsed.pathname = "/bot/webhook";
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getWebhookUrlInfo(): { url: string | null; source: "env" | "auto" | "none" } {
  const explicit = normalizeWebhookUrl(settings.telegramWebhookPublicUrl || "");
  if (explicit) return { url: explicit, source: "env" };
  const autoDetected = normalizeWebhookUrl(settings.appUrl || process.env.APP_URL || "");
  if (autoDetected) return { url: autoDetected, source: "auto" };
  return { url: null, source: "none" };
}

export function isAuthProtectedPreviewUrl(url: string | null): boolean {
  if (!url) return false;
  return /^https:\/\/ais-(?:dev|pre)-[^/]+\.run\.app\b/i.test(url.trim());
}

export function shouldAutoStartPolling(): boolean {
  if (!settings.telegramBotToken.trim()) return false;
  const info = getWebhookUrlInfo();
  if (!info.url) return true;
  return info.source === "auto" && isAuthProtectedPreviewUrl(info.url);
}

export function resolveWebhookEndpointUrl(): string | null {
  return getWebhookUrlInfo().url;
}

export function getWebhookSecretInfo(): { secret: string; source: "env" | "auto" | "none" } {
  if (!INSECURE_SECRET_VALUES.has(settings.telegramWebhookSecret)) {
    return { secret: settings.telegramWebhookSecret, source: "env" };
  }
  if (settings.telegramBotToken.length > 0) {
    const derived = crypto
      .createHmac("sha256", settings.telegramBotToken)
      .update("dastyar-modir-plus-webhook-v1")
      .digest("hex");
    return { secret: derived, source: "auto" };
  }
  return { secret: "", source: "none" };
}

export function resolveWebhookSecret(): string {
  return getWebhookSecretInfo().secret;
}

export function hasValidWebhookSecret(): boolean {
  return getWebhookSecretInfo().source !== "none";
}

export async function syncTelegramBotCommands(): Promise<boolean> {
  if (!settings.telegramBotToken) return false;
  const res = await callTelegramApi("setMyCommands", {
    commands: [
      { command: "start", description: "🚀 شروع و ورود به ربات" },
      { command: "menu", description: "🏠 منوی اصلی مدیریت" },
      { command: "channels", description: "📡 مدیریت کانال‌های متصل" },
      { command: "messengers", description: "🌐 پیام‌رسان‌های داخلی و راهنما" },
      { command: "reports", description: "📊 گزارش‌ها و آمار انتشار" },
      { command: "help", description: "📖 راهنمای سریع راه‌اندازی" },
      { command: "myid", description: "🪪 دریافت شناسه عددی تلگرام" },
      { command: "admin", description: "🛡 پنل مدیریت کل (مدیر کل)" },
    ],
  });
  return res.ok;
}

export async function callTelegramApi<T = unknown>(
  method: string,
  payload?: Record<string, unknown>,
  timeoutMs = 12_000,
  externalSignal?: AbortSignal
): Promise<TelegramApiResponse<T>> {
  if (!settings.telegramBotToken) {
    return {
      ok: false,
      description: "TELEGRAM_BOT_TOKEN روی سرور تنظیم نشده است.",
    };
  }

  const safeMethod = method.replace(/[^a-zA-Z0-9_]/g, "");
  const endpoint = `${settings.telegramApiBaseUrl}/bot${encodeURIComponent(
    settings.telegramBotToken
  )}/${safeMethod}`;

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { ok: false, aborted: true, description: "درخواست متوقف شد." };
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
      signal: controller.signal,
    });
    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error_code: data.error_code ?? res.status,
        description: data.description || `Telegram API error (${res.status})`,
      };
    }
    return data;
  } catch (err) {
    if (externalSignal?.aborted) {
      return { ok: false, aborted: true, description: "درخواست متوقف شد." };
    }
    const timedOut = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      description: timedOut
        ? "پاسخی از سرور تلگرام دریافت نشد (اتمام زمان انتظار)."
        : "برقراری ارتباط با سرور تلگرام ناموفق بود.",
    };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export async function callTelegramMultipart<T = unknown>(
  method: string,
  form: FormData,
  timeoutMs = 30_000
): Promise<TelegramApiResponse<T>> {
  if (!settings.telegramBotToken) {
    return {
      ok: false,
      description: "TELEGRAM_BOT_TOKEN روی سرور تنظیم نشده است.",
    };
  }
  const safeMethod = method.replace(/[^a-zA-Z0-9_]/g, "");
  const endpoint = `${settings.telegramApiBaseUrl}/bot${encodeURIComponent(
    settings.telegramBotToken
  )}/${safeMethod}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error_code: data.error_code ?? res.status,
        description: data.description || `Telegram API error (${res.status})`,
      };
    }
    return data;
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      description: timedOut
        ? "ارسال فایل به تلگرام زمان‌بر شد و متوقف گردید."
        : "برقراری ارتباط برای ارسال فایل به تلگرام ناموفق بود.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface MediaBufferAttachment {
  buffer: Buffer;
  filename: string;
  mime: string;
}

export interface MediaSendOptions {
  chatId: string | number;
  mediaType: "photo" | "video" | "animation" | "document";
  mediaSource: string;
  mediaBuffer?: MediaBufferAttachment;
  caption: string;
  parseMode?: "HTML" | "plain";
  mediaPosition?: MediaPosition;
  disableNotification?: boolean;
  disableWebPagePreview?: boolean;
  replyToMessageId?: number;
  inlineKeyboard?: OutboundInlineButton[][];
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } | null {
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const buf = Buffer.from(match[2], "base64");
  let ext = "bin";
  if (mime === "image/png") ext = "png";
  else if (mime === "image/jpeg" || mime === "image/jpg") ext = "jpg";
  else if (mime === "image/webp") ext = "webp";
  else if (mime === "image/gif") ext = "gif";
  else if (mime === "video/mp4") ext = "mp4";
  else if (mime === "video/quicktime") ext = "mov";
  return { blob: new Blob([new Uint8Array(buf)], { type: mime }), ext };
}

export async function sendTelegramMediaPost(
  opts: MediaSendOptions
): Promise<TelegramApiResponse<{ message_id: number; chat?: { title?: string; username?: string } }>> {
  const method =
    opts.mediaType === "video"
      ? "sendVideo"
      : opts.mediaType === "animation"
        ? "sendAnimation"
        : opts.mediaType === "document"
          ? "sendDocument"
          : "sendPhoto";
  const fieldName = opts.mediaType;
  const caption = opts.caption.trim();
  const supportsCaptionAbove = opts.mediaType !== "document";
  const showCaptionAbove = supportsCaptionAbove && opts.mediaPosition === "bottom";

  const sendSingleMedia = async (
    attachedCaption: string,
    replyMarkup?: { inline_keyboard: OutboundInlineButton[][] },
    replyTo?: number
  ) => {
    const uploadBlob = opts.mediaBuffer
      ? {
          blob: new Blob([new Uint8Array(opts.mediaBuffer.buffer)], {
            type: opts.mediaBuffer.mime,
          }),
          filename: opts.mediaBuffer.filename,
        }
      : opts.mediaSource.startsWith("data:")
        ? (() => {
            const parsed = dataUrlToBlob(opts.mediaSource);
            return parsed ? { blob: parsed.blob, filename: `dastyar-media.${parsed.ext}` } : null;
          })()
        : null;

    if (uploadBlob) {
      const form = new FormData();
      form.append("chat_id", String(opts.chatId));
      form.append(fieldName, uploadBlob.blob, uploadBlob.filename);
      if (attachedCaption) {
        form.append("caption", attachedCaption);
        if (opts.parseMode !== "plain") form.append("parse_mode", "HTML");
      }
      if (supportsCaptionAbove) {
        form.append("show_caption_above_media", showCaptionAbove ? "true" : "false");
      }
      if (opts.disableNotification) form.append("disable_notification", "true");
      if (replyTo) {
        form.append("reply_to_message_id", String(replyTo));
        form.append("allow_sending_without_reply", "true");
      }
      if (replyMarkup) {
        form.append("reply_markup", JSON.stringify(replyMarkup));
      }
      return callTelegramMultipart<{ message_id: number; chat?: { title?: string; username?: string } }>(
        method,
        form,
        60_000
      );
    }

    return callTelegramApi<{ message_id: number; chat?: { title?: string; username?: string } }>(
      method,
      {
        chat_id: opts.chatId,
        [fieldName]: opts.mediaSource,
        caption: attachedCaption || undefined,
        parse_mode: attachedCaption && opts.parseMode !== "plain" ? "HTML" : undefined,
        show_caption_above_media: supportsCaptionAbove ? showCaptionAbove : undefined,
        disable_notification: Boolean(opts.disableNotification),
        reply_to_message_id: replyTo,
        allow_sending_without_reply: replyTo ? true : undefined,
        reply_markup: replyMarkup,
      },
      25_000
    );
  };

  const replyMarkup = opts.inlineKeyboard ? { inline_keyboard: opts.inlineKeyboard } : undefined;

  if (caption.length <= 1024) {
    return sendSingleMedia(caption, replyMarkup, opts.replyToMessageId);
  }

  // Telegram media captions max out at 1024 chars; split into ordered media + text messages
  if (opts.mediaPosition === "bottom") {
    const textRes = await callTelegramApi<{ message_id: number; chat?: { title?: string; username?: string } }>(
      "sendMessage",
      {
        chat_id: opts.chatId,
        text: caption.slice(0, 4096),
        parse_mode: opts.parseMode !== "plain" ? "HTML" : undefined,
        disable_notification: Boolean(opts.disableNotification),
        disable_web_page_preview: Boolean(opts.disableWebPagePreview),
        reply_to_message_id: opts.replyToMessageId,
        allow_sending_without_reply: opts.replyToMessageId ? true : undefined,
      }
    );
    if (!textRes.ok) return textRes;
    return sendSingleMedia("", replyMarkup);
  }

  const mediaRes = await sendSingleMedia("", undefined, opts.replyToMessageId);
  if (!mediaRes.ok) return mediaRes;
  await callTelegramApi("sendMessage", {
    chat_id: opts.chatId,
    text: caption.slice(0, 4096),
    parse_mode: opts.parseMode !== "plain" ? "HTML" : undefined,
    disable_notification: Boolean(opts.disableNotification),
    disable_web_page_preview: Boolean(opts.disableWebPagePreview),
    reply_markup: replyMarkup,
  });
  return mediaRes;
}

async function sendToSingleDomesticRelay(options: {
  key: DomesticMessengerKey;
  targetChatId: string;
  text: string;
  parseMode: "HTML" | "plain";
  mediaKind?: "photo" | "video" | "animation" | "document";
  mediaBuffer?: MediaBufferAttachment;
}): Promise<RuntimeRelayOutcome> {
  const { key, targetChatId, text, parseMode, mediaKind, mediaBuffer } = options;
  const label = DOMESTIC_GUIDE_MAP[key]?.nameFa || key;
  const token = getEffectiveRelayToken(key);
  const customWorkerUrl = (relaySecrets.relayUrls[key] || "").trim();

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
      customWorkerUrl || (key === "bale" ? "https://tapi.bale.ir" : "https://bot.splus.ir");
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      let res: Response;
      if (mediaBuffer && (mediaKind === "photo" || mediaKind === "video" || mediaKind === "document")) {
        const method =
          mediaKind === "video" ? "sendVideo" : mediaKind === "document" ? "sendDocument" : "sendPhoto";
        const field = mediaKind === "video" ? "video" : mediaKind === "document" ? "document" : "photo";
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
    const baseUrl = customWorkerUrl || "https://eitaayar.ir";
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 18_000);
      let res: Response;
      if (customWorkerUrl && customWorkerUrl !== "https://eitaayar.ir") {
        res = await fetch(customWorkerUrl, {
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

  // Rubika / iGap: dispatch via configured Transfer Worker endpoint if provided
  if (!customWorkerUrl) {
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
    const res = await fetch(customWorkerUrl, {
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

export async function dispatchDomesticRelays(options: {
  rawText: string;
  hasMedia: boolean;
  channel: StudioConfig["channels"][number];
  defaultSignature: string;
  mediaKind?: "photo" | "video" | "animation" | "document";
  mediaBuffer?: MediaBufferAttachment;
}): Promise<RuntimeRelayOutcome[]> {
  const { rawText, hasMedia, channel, defaultSignature, mediaKind, mediaBuffer } = options;
  const results: RuntimeRelayOutcome[] = [];

  for (const key of DOMESTIC_MESSENGERS) {
    const cfg = channel.relays[key];
    if (!runtimeConfig.modules[key] || !cfg?.enabled || !cfg.target.trim()) continue;
    const formatted = formatCaption({
      rawText,
      channel,
      defaultChannelSignature: defaultSignature,
      messenger: key,
      hasMedia,
    });
    const outcome = await sendToSingleDomesticRelay({
      key,
      targetChatId: cfg.target.trim(),
      text: formatted.output,
      parseMode: formatted.parseMode,
      mediaKind,
      mediaBuffer,
    });
    results.push(outcome);
  }

  return results;
}

export async function testDomesticRelayConnection(options: {
  key: DomesticMessengerKey;
  target: string;
}): Promise<RuntimeRelayOutcome> {
  const sampleText = `🧪 پیام تست اتصال از ${runtimeConfig.botName}`;
  return sendToSingleDomesticRelay({
    key: options.key,
    targetChatId: options.target.trim(),
    text: sampleText,
    parseMode: "plain",
  });
}

function buildInlineKeyboardFromButtons(buttons: BotButtonItem[]): OutboundInlineButton[][] {
  const rows: OutboundInlineButton[][] = [];
  const visible = buttons.filter(
    (b) => b.enabled && (!b.moduleGate || runtimeConfig.modules[b.moduleGate])
  );
  for (const row of groupButtonsByRow(visible)) {
    rows.push(
      row.map((btn) => {
        if (btn.urlKind === "support") {
          const url = safeTelegramUrl(runtimeConfig.supportUsername);
          if (url) return { text: btn.label, url };
        }
        if (btn.urlKind === "announcement") {
          const url = safeTelegramUrl(runtimeConfig.announcementChannelUsername);
          if (url) return { text: btn.label, url };
        }
        return { text: btn.label, callback_data: btn.callback.slice(0, 64) };
      })
    );
  }
  return rows;
}

function buildInlineKeyboardForScreen(screenId: MenuScreenId): OutboundInlineButton[][] {
  const screen = runtimeConfig.screens[screenId];
  const rows: OutboundInlineButton[][] = [];

  if (screenId === "force_sub") {
    for (const fsub of runtimeConfig.forceSubChannels) {
      if (!fsub.enabled) continue;
      const url = safeTelegramUrl(fsub.usernameOrLink);
      rows.push([
        url
          ? { text: `${fsub.title} — عضویت`, url }
          : { text: `${fsub.title} — عضویت`, callback_data: `fsub:info:${fsub.id}` },
      ]);
    }
  }

  rows.push(...buildInlineKeyboardFromButtons(screen.buttons));
  return rows;
}

function findConfiguredSubmenu(
  callback: string
): { screenId: MenuScreenId; submenu: BotSubmenuConfig } | null {
  for (const screenId of SCREEN_ORDER) {
    const subs = runtimeConfig.screens[screenId]?.submenus ?? [];
    const found = subs.find((s) => s.triggerCallback === callback);
    if (found) return { screenId, submenu: found };
  }
  return null;
}

async function sendConfiguredSubmenu(
  chatId: number,
  submenu: BotSubmenuConfig,
  extraFooter?: string
): Promise<void> {
  const keyboard = buildInlineKeyboardFromButtons(submenu.buttons);
  if (keyboard.length === 0) {
    keyboard.push([{ text: "🔙 بازگشت", callback_data: "submenu:back" }]);
  }
  const text = extraFooter ? `${submenu.message}\n\n${extraFooter}` : submenu.message;
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: keyboard },
  });
}

function isAuthorizedTelegramAdmin(telegramUserId: number): boolean {
  if (
    settings.bootstrapSuperAdminTelegramId !== null &&
    telegramUserId === settings.bootstrapSuperAdminTelegramId
  ) {
    return true;
  }
  const savedId = (runtimeConfig.adminTelegramId || "").trim();
  return /^[0-9]{5,20}$/.test(savedId) && String(telegramUserId) === savedId;
}

async function checkForceSubscription(telegramUserId: number): Promise<string[]> {
  if (!runtimeConfig.forceSubscriptionEnabled) return [];
  if (isAuthorizedTelegramAdmin(telegramUserId)) {
    return [];
  }

  const enabled = runtimeConfig.forceSubChannels.filter((c) => c.enabled);
  const missing: string[] = [];

  for (const ch of enabled) {
    const raw = ch.usernameOrLink.trim();
    const chatId = /^-?\d{5,20}$/.test(raw)
      ? raw
      : `@${raw.replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, "").replace(/^@/, "").split("/")[0]}`;
    const res = await callTelegramApi<{ status?: string; is_member?: boolean }>("getChatMember", {
      chat_id: chatId,
      user_id: telegramUserId,
    });
    if (!res.ok || !res.result) {
      // Match docs/MENU_STRUCTURE.md: skip channels the bot cannot verify instead of locking users out.
      continue;
    }
    const status = res.result.status;
    const joined =
      status === "member" ||
      status === "administrator" ||
      status === "creator" ||
      (status === "restricted" && res.result.is_member === true);
    if (!joined) {
      missing.push(ch.title);
    }
  }
  return missing;
}

async function sendScreen(chatId: number, screenId: MenuScreenId, prefix?: string): Promise<void> {
  const screen = runtimeConfig.screens[screenId];
  const text = prefix ? `${prefix}\n\n${screen.message}` : screen.message;
  const keyboard = buildInlineKeyboardForScreen(screenId);
  if (screenId === "workspace_naming" && keyboard.length === 0) {
    keyboard.push([{ text: "ادامه با نام پیش‌فرض و نمایش منوی اصلی", callback_data: "menu:home" }]);
  }
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined,
  });
}

interface TelegramPhotoSize {
  file_id: string;
  width?: number;
  height?: number;
  file_size?: number;
}

interface TelegramDocument {
  file_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

interface TelegramVideoOrAnimation {
  file_id: string;
  width?: number;
  height?: number;
  file_size?: number;
  mime_type?: string;
}

interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    chat?: { id?: number; type?: string };
    from?: { id?: number; username?: string };
    text?: string;
    caption?: string;
    photo?: TelegramPhotoSize[];
    video?: TelegramVideoOrAnimation;
    animation?: TelegramVideoOrAnimation;
    document?: TelegramDocument;
  };
  callback_query?: {
    id?: string;
    data?: string;
    from?: { id?: number; username?: string };
    message?: { chat?: { id?: number } };
  };
}

interface InboundMedia {
  kind: "photo" | "video" | "animation" | "document";
  fileId: string;
  mime?: string;
}

function extractInboundMedia(msg: TelegramUpdate["message"]): InboundMedia | undefined {
  if (!msg) return undefined;
  if (msg.photo && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    if (largest?.file_id) return { kind: "photo", fileId: largest.file_id, mime: "image/jpeg" };
  }
  if (msg.video?.file_id) {
    return { kind: "video", fileId: msg.video.file_id, mime: msg.video.mime_type || "video/mp4" };
  }
  if (msg.animation?.file_id) {
    return {
      kind: "animation",
      fileId: msg.animation.file_id,
      mime: msg.animation.mime_type || "video/mp4",
    };
  }
  if (msg.document?.file_id) {
    const docMime = (msg.document.mime_type || "").toLowerCase();
    const docName = (msg.document.file_name || "").toLowerCase();
    if (/^image\/(png|jpe?g|webp)$/.test(docMime) || /\.(png|jpe?g|webp)$/.test(docName)) {
      return { kind: "photo", fileId: msg.document.file_id, mime: docMime || "image/png" };
    }
    if (docMime.startsWith("video/") || /\.(mp4|mov)$/.test(docName)) {
      return { kind: "video", fileId: msg.document.file_id, mime: docMime || "video/mp4" };
    }
    return { kind: "document", fileId: msg.document.file_id, mime: docMime };
  }
  return undefined;
}

async function downloadTelegramFileBuffer(
  fileId: string,
  kind: InboundMedia["kind"]
): Promise<MediaBufferInput | null> {
  if (!settings.telegramBotToken) return null;
  const infoRes = await callTelegramApi<{ file_path?: string; file_size?: number }>(
    "getFile",
    { file_id: fileId },
    12_000
  );
  const filePath = infoRes.result?.file_path;
  if (!infoRes.ok || !filePath) return null;
  if ((infoRes.result?.file_size ?? 0) > 20 * 1024 * 1024) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(
      `${settings.telegramApiBaseUrl}/file/bot${encodeURIComponent(settings.telegramBotToken)}/${filePath}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) return null;
    const pathExt = path.extname(filePath).replace(/^\./, "").toLowerCase();
    const ext = pathExt || (kind === "photo" ? "jpg" : "mp4");
    const mime =
      ext === "png"
        ? "image/png"
        : ext === "webp"
          ? "image/webp"
          : ext === "mov"
            ? "video/quicktime"
            : kind === "photo"
              ? "image/jpeg"
              : "video/mp4";
    return { buffer, ext, mime };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function prepareWatermarkedMediaForChannel(options: {
  ch: ChannelConfig;
  inboundMedia?: InboundMedia;
  seed: number;
  downloadPromise: () => Promise<MediaBufferInput | null>;
  wmCache: Map<string, Promise<MediaBufferAttachment | undefined>>;
}): Promise<MediaBufferAttachment | undefined> {
  const { ch, inboundMedia, seed, downloadPromise, wmCache } = options;
  if (!inboundMedia || inboundMedia.kind === "document") return undefined;
  const wm = ch.watermark;
  if (!wm?.enabled) return undefined;
  const isImageWm = wm.mode === "image" && Boolean(wm.imageDataUrl?.trim());
  const isTextWm = wm.mode !== "image" && Boolean(wm.text?.trim());
  if (!isImageWm && !isTextWm) return undefined;

  const resolvedPos = resolveWatermarkPosition(wm.position, seed);
  const cacheKey = JSON.stringify({
    kind: inboundMedia.kind,
    mode: isImageWm ? "image" : "text",
    text: wm.text,
    img: wm.imageDataUrl || "",
    pos: resolvedPos,
    op: wm.opacity,
    sz: wm.size ?? 100,
  });

  const existing = wmCache.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<MediaBufferAttachment | undefined> => {
    const raw = await downloadPromise();
    if (!raw) return undefined;
    const res = await applyChannelWatermarkToMedia({
      input: raw,
      mediaKind: inboundMedia.kind as "photo" | "video" | "animation",
      watermark: { ...wm, position: resolvedPos },
      seed,
    });
    if (!res.applied) return undefined;
    return {
      buffer: res.buffer,
      filename: `dastyar-${inboundMedia.kind}.${res.ext}`,
      mime: res.mime,
    };
  })();

  wmCache.set(cacheKey, task);
  return task;
}

function formatChannelCardHeader(ch: ChannelConfig): string {
  const activeRelays = DOMESTIC_MESSENGERS.filter(
    (k) => runtimeConfig.modules[k] && ch.relays[k]?.enabled && ch.relays[k].target.trim()
  );
  const relayText =
    activeRelays.length > 0
      ? activeRelays.map((k) => `${DOMESTIC_GUIDE_MAP[k].emoji} ${DOMESTIC_GUIDE_MAP[k].nameFa}`).join("، ")
      : "غیرفعال";
  const wmModeLabel = ch.watermark.mode === "image" ? "تصویری (PNG)" : "متنی";
  const wmSize = ch.watermark.size ?? 100;
  const sigPosLabel = SIGNATURE_POSITION_LABELS[ch.signaturePosition || "end"];
  const mediaPosLabel = MEDIA_POSITION_LABELS[ch.mediaPosition || "top"];
  return [
    `📡 <b>${escapeHtml(ch.name)}</b> (<code>${escapeHtml(ch.chatId)}</code>)`,
    `⭐ کانال پیش‌فرض: <b>${ch.isDefault ? "بله" : "خیر"}</b>`,
    `⏱ صف انتشار: <b>${QUEUE_MODE_LABELS[ch.queueMode]}</b>`,
    `🔤 فونت: <b>${CHANNEL_FONT_LABELS[ch.fontPreset || "default"]}</b>`,
    `✍️ امضا: <b>${ch.useDefaultSignature ? "امضای پیش‌فرض فضای کاری" : ch.signature.trim() ? "اختصاصی" : "بدون امضا"}</b> (${sigPosLabel})`,
    `🖼 جایگاه عکس/رسانه: <b>${mediaPosLabel}</b>`,
    `🏷 واترمارک: <b>${ch.watermark.enabled ? `فعال · ${wmModeLabel} (${WATERMARK_POSITION_LABELS[ch.watermark.position]} · ${wmSize}%)` : "خاموش"}</b>`,
    `🔇 ارسال بی‌صدا: <b>${ch.silentMode ? "فعال" : "خاموش"}</b> · 🔗 پیش‌نمایش لینک: <b>${ch.disableWebPagePreview ? "خاموش" : "فعال"}</b>`,
    `🌐 پیام‌رسان‌های متصل: ${relayText}`,
  ].join("\n");
}

function getSelectedChannel(session: TelegramUserSession): ChannelConfig | null {
  return (
    runtimeConfig.channels.find((c) => c.id === session.selectedChannelId) ??
    runtimeConfig.channels[0] ??
    null
  );
}

async function sendChannelsList(chatId: number): Promise<void> {
  const rows: OutboundInlineButton[][] = runtimeConfig.channels.map((ch) => {
    const activeRelays = DOMESTIC_MESSENGERS.filter(
      (k) => ch.relays[k]?.enabled && ch.relays[k].target.trim()
    ).length;
    const suffix = activeRelays > 0 ? ` · 🌐${activeRelays}` : "";
    return [
      {
        text: `${ch.isDefault ? "⭐ " : "📡 "}${ch.name} (${ch.chatId})${suffix}`,
        callback_data: `ch:open:${ch.id.slice(0, 48)}`,
      },
    ];
  });
  rows.push([{ text: "➕ افزودن کانال تلگرام جدید", callback_data: "ch:add" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  const body =
    runtimeConfig.channels.length > 0
      ? `📡 <b>مدیریت کانال‌های متصل (${runtimeConfig.channels.length})</b>\nکانال مورد نظر را برای تنظیم امضا، پاکسازی، واترمارک یا اتصال پیام‌رسان‌های داخلی انتخاب کنید:`
      : "📡 <b>هنوز کانالی ثبت نشده است</b>\nربات را در کانال خود ادمین کنید و دکمه «➕ افزودن کانال تلگرام جدید» را بزنید.";

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: body,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendDefaultChannelsMenu(chatId: number): Promise<void> {
  const rows: OutboundInlineButton[][] = runtimeConfig.channels.map((ch) => [
    {
      text: `${ch.isDefault ? "⭐ پیش‌فرض" : "⬜ عادی"} — ${ch.name}`,
      callback_data: `def:toggle:${ch.id.slice(0, 44)}`,
    },
  ]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: "⭐ <b>انتخاب کانال‌های پیش‌فرض</b>\nهر پیام یا خبری که مستقیم در چت ربات بفرستید به کانال‌های ستاره‌دار منتشر می‌شود. برای تغییر روی هر کانال بزنید:",
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendCleanupRulesMenu(chatId: number, ch: ChannelConfig): Promise<void> {
  const scopeLabel = (enabled: boolean, scope: "line" | "match") =>
    !enabled ? "⬜ خاموش" : scope === "line" ? "🗑 کل خط" : "✂️ فقط عبارت";
  const rows: OutboundInlineButton[][] = [
    [
      {
        text: `${ch.cleanup.generalBundle ? "✅" : "⬜"} بسته پاکسازی عمومی (منبع / ادامه مطلب)`,
        callback_data: "rule:toggle:general",
      },
    ],
  ];
  const keys = Object.keys(NAMED_RULE_META) as NamedRuleKey[];
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const r = ch.cleanup.rules[k];
    rows.push([
      {
        text: `${NAMED_RULE_META[k].label}: ${scopeLabel(r.enabled, r.scope)}`,
        callback_data: `rule:cycle:${k}`,
      },
    ]);
  }
  rows.push([{ text: "➕ افزودن عبارت حذفی سفارشی", callback_data: "rule:add_custom" }]);
  if (ch.cleanup.customRules.length > 0) {
    rows.push([
      {
        text: `🗑 حذف آخرین عبارت سفارشی (${ch.cleanup.customRules.length})`,
        callback_data: "rule:del_last_custom",
      },
    ]);
  }
  rows.push([{ text: "🔙 بازگشت به تنظیمات کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }]);

  const customPreview =
    ch.cleanup.customRules.length > 0
      ? `\n\n📌 <b>قواعد سفارشی فعال (${ch.cleanup.customRules.length}):</b>\n${ch.cleanup.customRules
          .slice(0, 6)
          .map((r) => `• <code>${escapeHtml(r.pattern)}</code> (${r.scope === "line" ? "کل خط" : "فقط عبارت"})`)
          .join("\n")}`
      : "";

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `🧹 <b>قواعد پاکسازی متن — ${escapeHtml(ch.name)}</b>\nروی هر قاعده بزنید تا بین حالت‌های <i>خاموش ← حذف کل خط ← حذف فقط عبارت</i> جابه‌جا شود:${customPreview}`,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendChannelRelayDetail(
  chatId: number,
  ch: ChannelConfig,
  key: DomesticMessengerKey
): Promise<void> {
  const guide = DOMESTIC_GUIDE_MAP[key];
  const tokenOk = getRelayTokenConfigured(key);
  const rel = ch.relays[key];
  const gatewayText =
    guide.mode === "direct_api"
      ? tokenOk
        ? "🟢 آماده ارسال مستقیم (توکن روی سرور فعال است)"
        : `🟡 نیازمند ثبت <code>${guide.envName}</code> توسط مدیر کل`
      : `🟣 ${guide.modeLabel}`;
  const stepsText = guide.steps.map((s, idx) => `${idx + 1}. ${escapeHtml(s)}`).join("\n");

  const text = [
    `${guide.emoji} <b>اتصال «${escapeHtml(ch.name)}» به ${guide.nameFa}</b>`,
    "",
    `🔌 وضعیت درگاه سرور: ${gatewayText}`,
    `📡 وضعیت این کانال: <b>${rel.enabled && rel.target ? "✅ فعال" : "⬜ غیرفعال"}</b>`,
    `🎯 مقصد ثبت‌شده: <code>${escapeHtml(rel.target || "تنظیم نشده")}</code>`,
    `📝 فرمت متن: ${escapeHtml(guide.formattingSummary)}`,
    "",
    "<b>مراحل فعال‌سازی:</b>",
    stepsText,
  ].join("\n");

  const rows: OutboundInlineButton[][] = [
    [
      {
        text: rel.enabled ? "⬜ غیرفعال‌کردن برای این کانال" : "✅ فعال‌کردن برای این کانال",
        callback_data: `chrel:toggle:${key}`,
      },
    ],
    [{ text: "✏️ ثبت / تغییر آی‌دی مقصد", callback_data: `chrel:target:${key}` }],
    [{ text: "🧪 ارسال تست اتصال", callback_data: `chrel:test:${key}` }],
    [{ text: "🔙 بازگشت به تنظیمات کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }],
  ];

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendMessengersOverview(chatId: number): Promise<void> {
  const lines = DOMESTIC_MESSENGER_GUIDES.map((g) => {
    const tokenOk = getRelayTokenConfigured(g.key);
    const modOn = runtimeConfig.modules[g.key];
    const status = !modOn
      ? "⬜ غیرفعال در پنل"
      : g.mode === "direct_api"
        ? tokenOk
          ? "🟢 آماده ارسال مستقیم"
          : "🟡 نیازمند توکن سرور"
        : "🟣 ربات انتقال اختصاصی";
    return `${g.emoji} <b>${g.nameFa}</b> — ${status}`;
  });

  const rows: OutboundInlineButton[][] = [];
  for (let i = 0; i < DOMESTIC_MESSENGER_GUIDES.length; i += 2) {
    const slice = DOMESTIC_MESSENGER_GUIDES.slice(i, i + 2);
    rows.push(
      slice.map((g) => ({
        text: `${g.emoji} راهنمای ${g.nameFa}`,
        callback_data: `msg:guide:${g.key}`,
      }))
    );
  }
  rows.push([{ text: "📡 اتصال پیام‌رسان به کانال‌ها", callback_data: "menu:channels" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `🌐 <b>پیام‌رسان‌های داخلی و وضعیت درگاه‌ها</b>\n\n${lines.join("\n")}\n\nبرای مشاهده مراحل گام‌به‌گام فعال‌سازی یا خاموش/روشن کردن هر پیام‌رسان، روی دکمه آن بزنید:`,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendMessengerGuideMessage(
  chatId: number,
  key: DomesticMessengerKey,
  canToggle: boolean
): Promise<void> {
  const g = DOMESTIC_GUIDE_MAP[key];
  const tokenOk = getRelayTokenConfigured(key);
  const modOn = runtimeConfig.modules[key];
  const routedChannels = runtimeConfig.channels.filter(
    (c) => c.relays[key]?.enabled && c.relays[key].target.trim()
  ).length;
  const steps = g.steps.map((s, i) => `${i + 1}. ${escapeHtml(s)}`).join("\n");

  const text = [
    `${g.emoji} <b>راهنمای فعال‌سازی ${g.nameFa}</b>`,
    "",
    `• روش اتصال: <b>${escapeHtml(g.modeLabel)}</b>`,
    `• وضعیت ماژول: <b>${modOn ? "✅ فعال" : "⬜ غیرفعال"}</b>`,
    `• کلید سرور (Secret): <code>${g.envName}</code> (${tokenOk ? "✅ ثبت‌شده" : "⚠️ ثبت‌نشده"})`,
    `• محل ساخت ربات: ${escapeHtml(g.botCreatorHint)}`,
    `• فرمت مقصد: ${escapeHtml(g.targetHelp)}`,
    `• حفظ فرمت متن: ${escapeHtml(g.formattingSummary)}`,
    `• کانال‌های متصل فعلی: <b>${routedChannels}</b>`,
    "",
    "<b>مراحل راه‌اندازی:</b>",
    steps,
  ].join("\n");

  const rows: OutboundInlineButton[][] = [];
  if (canToggle) {
    rows.push([
      {
        text: modOn ? `⬜ غیرفعال‌کردن ماژول ${g.nameFa}` : `✅ فعال‌کردن ماژول ${g.nameFa}`,
        callback_data: `msg:toggle:${key}`,
      },
    ]);
  }
  rows.push([{ text: "📡 تنظیم مقصد در کانال‌ها", callback_data: "menu:channels" }]);
  rows.push([{ text: "🔙 لیست پیام‌رسان‌های داخلی", callback_data: "menu:messengers" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendReportsView(
  chatId: number,
  view: "overview" | "channels" | "messengers" | "recent",
  range: ReportRangeKey = "7d"
): Promise<void> {
  const s = getRuntimeReportSummary(range);
  const rangeLabel =
    range === "today"
      ? "امروز"
      : range === "7d"
        ? "۷ روز اخیر"
        : range === "30d"
          ? "۳۰ روز اخیر"
          : "کل دوره";

  let text = "";
  if (view === "overview") {
    text = [
      `📊 <b>گزارش جامع عملکرد (${rangeLabel})</b>`,
      "",
      `📤 کل تلاش‌های انتشار: <b>${s.total}</b>`,
      `✅ منتشرشده موفق: <b>${s.published}</b>`,
      `❌ ناموفق: <b>${s.failed}</b>`,
      `🎯 نرخ موفقیت: <b>${s.successRate}%</b>`,
      "",
      `🌐 از پنل وب: <b>${s.fromWeb}</b>  ·  🤖 از تلگرام: <b>${s.fromTelegram}</b>`,
      `📨 ارسال پیام‌رسان‌های داخلی: <b>${s.relayOkTotal}</b> موفق / <b>${s.relayFailTotal}</b> خطا`,
      `📡 کانال‌های فعال: <b>${s.channelsCount}</b> (⭐ ${s.defaultChannelsCount} پیش‌فرض)`,
      `⚡ رویدادهای ثبت‌شده ربات: <b>${s.eventsCount}</b>`,
    ].join("\n");
  } else if (view === "channels") {
    const lines =
      s.channelBreakdown.length > 0
        ? s.channelBreakdown.map((c) => {
            const tot = c.published + c.failed;
            const rate = tot > 0 ? `${Math.round((c.published / tot) * 100)}%` : "—";
            return `• <b>${escapeHtml(c.name)}</b> (<code>${escapeHtml(c.chatId)}</code>)\n  ✅ ${c.published} · ❌ ${c.failed} · نرخ موفقیت: <b>${rate}</b>`;
          })
        : ["هنوز کانالی ثبت نشده است."];
    text = `📡 <b>گزارش به تفکیک کانال (${rangeLabel})</b>\n\n${lines.join("\n")}`;
  } else if (view === "messengers") {
    const lines = DOMESTIC_MESSENGER_GUIDES.map((g) => {
      const st = s.relayStats[g.key];
      const routed = runtimeConfig.channels.filter(
        (c) => c.relays[g.key]?.enabled && c.relays[g.key].target.trim()
      ).length;
      return `${g.emoji} <b>${g.nameFa}</b>: ✅ ${st.ok} موفق · ❌ ${st.failed} خطا · 📡 ${routed} کانال متصل`;
    });
    text = `🌐 <b>گزارش پیام‌رسان‌های داخلی (${rangeLabel})</b>\n\n${lines.join("\n")}`;
  } else {
    const lines =
      s.recentPublications.length > 0
        ? s.recentPublications.slice(0, 8).map((p) => {
            const time = new Date(p.at).toLocaleTimeString("fa-IR", {
              hour: "2-digit",
              minute: "2-digit",
            });
            const src = p.source === "web" ? "🌐" : "🤖";
            const icon = p.status === "PUBLISHED" ? "✅" : "❌";
            return `${icon} ${src} <b>${escapeHtml(p.channelName)}</b> (${time}) — ${escapeHtml(p.preview.slice(0, 45))}`;
          })
        : ["در این بازه زمانی هنوز انتشاری ثبت نشده است."];
    text = `🕒 <b>آخرین انتشارهای ثبت‌شده (${rangeLabel})</b>\n\n${lines.join("\n")}`;
  }

  const rows: OutboundInlineButton[][] = [
    [
      { text: range === "today" ? "• امروز •" : "امروز", callback_data: `rep:${view}:today` },
      { text: range === "7d" ? "• ۷ روز •" : "۷ روز", callback_data: `rep:${view}:7d` },
      { text: range === "30d" ? "• ۳۰ روز •" : "۳۰ روز", callback_data: `rep:${view}:30d` },
      { text: range === "all" ? "• همه •" : "همه", callback_data: `rep:${view}:all` },
    ],
    [
      { text: "📊 خلاصه", callback_data: `rep:overview:${range}` },
      { text: "📡 کانال‌ها", callback_data: `rep:channels:${range}` },
    ],
    [
      { text: "🌐 پیام‌رسان‌ها", callback_data: `rep:messengers:${range}` },
      { text: "🕒 آخرین پست‌ها", callback_data: `rep:recent:${range}` },
    ],
    [{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }],
  ];

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendSettingsMenu(chatId: number, session: TelegramUserSession, isAdmin: boolean): Promise<void> {
  const text = [
    "⚙️ <b>تنظیمات فضای کاری</b>",
    "",
    `🏷 نام فضای کاری: <b>${escapeHtml(session.workspaceName)}</b>`,
    `🤖 ربات متصل: <code>@${escapeHtml(runtimeConfig.botUsername)}</code>`,
    `✍️ امضای پیش‌فرض:\n${escapeHtml(runtimeConfig.defaultChannelSignature || "تنظیم نشده")}`,
    `📡 کانال‌های متصل: <b>${runtimeConfig.channels.length}</b>`,
    `🔐 عضویت اجباری: <b>${runtimeConfig.forceSubscriptionEnabled ? "فعال" : "غیرفعال"}</b>`,
  ].join("\n");

  const rows: OutboundInlineButton[][] = [
    [{ text: "✏️ تغییر نام فضای کاری", callback_data: "set:rename" }],
    [{ text: "✍️ تغییر امضای پیش‌فرض", callback_data: "set:signature" }],
    [{ text: "🌐 مدیریت پیام‌رسان‌های داخلی", callback_data: "menu:messengers" }],
  ];
  if (isAdmin) {
    rows.push([
      {
        text: runtimeConfig.forceSubscriptionEnabled
          ? "🔓 غیرفعال‌کردن عضویت اجباری"
          : "🔐 فعال‌کردن عضویت اجباری",
        callback_data: "set:toggle_fsub",
      },
    ]);
  }
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function publishPostToChannel(
  ch: ChannelConfig,
  rawText: string,
  source: "web" | "telegram",
  media?: InboundMedia,
  watermarkedBuffer?: MediaBufferAttachment
): Promise<string> {
  const hasMedia = Boolean(media);
  const formatted = formatCaption({
    rawText,
    channel: ch,
    defaultChannelSignature: runtimeConfig.defaultChannelSignature,
    messenger: "telegram",
    hasMedia,
  });

  if (!hasMedia && !formatted.output.trim()) {
    return `⚠️ <b>${escapeHtml(ch.name)}</b>: پس از اعمال قواعد پاکسازی، متنی برای انتشار باقی نماند.`;
  }

  const sent = media
    ? await sendTelegramMediaPost({
        chatId: ch.chatId,
        mediaType: media.kind,
        mediaSource: media.fileId,
        mediaBuffer: watermarkedBuffer,
        caption: formatted.output,
        parseMode: formatted.parseMode,
        mediaPosition: ch.mediaPosition || "top",
        disableNotification: Boolean(ch.silentMode),
        disableWebPagePreview: Boolean(ch.disableWebPagePreview),
      })
    : await callTelegramApi<{ message_id?: number }>("sendMessage", {
        chat_id: ch.chatId,
        text: formatted.output,
        parse_mode: formatted.parseMode === "HTML" ? "HTML" : undefined,
        disable_notification: Boolean(ch.silentMode),
        disable_web_page_preview: Boolean(ch.disableWebPagePreview),
      });

  const previewLog =
    rawText.replace(/\s+/g, " ").trim().slice(0, 140) ||
    (media ? `[رسانه ${media.kind}]` : "[بدون متن]");

  if (sent.ok) {
    const relays =
      rawText.trim() || hasMedia
        ? await dispatchDomesticRelays({
            rawText,
            hasMedia,
            channel: ch,
            defaultSignature: runtimeConfig.defaultChannelSignature,
            mediaKind: media?.kind,
            mediaBuffer: watermarkedBuffer,
          })
        : [];
    recordRuntimePublication({
      source,
      channelId: ch.id,
      channelName: ch.name,
      chatId: ch.chatId,
      status: "PUBLISHED",
      messageId: sent.result?.message_id ?? 0,
      preview: previewLog,
      errorMessage: "",
      relays,
    });
    const lines = [`✅ <b>${escapeHtml(ch.name)}</b>: منتشر شد`];
    for (const r of relays) {
      lines.push(`  ↳ ${r.ok ? "✅" : "⚠️"} ${escapeHtml(r.messenger)}: ${escapeHtml(r.detail)}`);
    }
    return lines.join("\n");
  }
  const rawErr = sent.description || "خطا در ارسال به تلگرام";
  console.warn(`[dastyar] Telegram publish failed (${ch.chatId} / ${ch.name}): ${rawErr}`);
  recordRuntimePublication({
    source,
    channelId: ch.id,
    channelName: ch.name,
    chatId: ch.chatId,
    status: "FAILED",
    messageId: 0,
    preview: previewLog,
    errorMessage: rawErr,
    relays: [],
  });
  const isChatMissing = /chat not found|bot is not a member|not enough rights|kicked/i.test(rawErr);
  return isChatMissing
    ? `❌ <b>${escapeHtml(ch.name)}</b> (<code>${escapeHtml(ch.chatId)}</code>): ربات در این کانال عضو/ادمین نیست یا آی‌دی کانال تغییر کرده است (${escapeHtml(rawErr)}). از منوی «📡 مدیریت کانال‌ها» بررسی کنید.`
    : `❌ <b>${escapeHtml(ch.name)}</b> (<code>${escapeHtml(ch.chatId)}</code>): خطا (${escapeHtml(rawErr)})`;
}

export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const beforeSnapshot = JSON.stringify(runtimeConfig);
  try {
    await processTelegramUpdate(update);
  } finally {
    try {
      if (JSON.stringify(runtimeConfig) !== beforeSnapshot) {
        persistRuntimeConfig();
      }
    } catch {
      persistRuntimeConfig();
    }
  }
}

async function processTelegramUpdate(update: TelegramUpdate): Promise<void> {
  if (update.callback_query) {
    const cq = update.callback_query;
    const userId = cq.from?.id;
    const chatId = cq.message?.chat?.id;
    const data = cq.data || "";
    const username = cq.from?.username || String(userId ?? "unknown");

    if (cq.id) {
      await callTelegramApi("answerCallbackQuery", { callback_query_id: cq.id });
    }
    if (!userId || !chatId) return;

    const isAdmin = isAuthorizedTelegramAdmin(userId);
    const session: TelegramUserSession = sessions.get(userId) ?? {
      screen: "pre_sub",
      workspaceName: runtimeConfig.workspaceName,
      selectedChannelId: runtimeConfig.channels[0]?.id ?? null,
      pendingAction: null,
    };
    session.pendingAction = null;
    sessions.set(userId, session);

    recordRuntimeEvent({
      telegramUserId: userId,
      username,
      kind: "callback",
      summary: data,
    });

    if (data === "fsub:check") {
      const missing = await checkForceSubscription(userId);
      if (missing.length > 0) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `⚠️ شما هنوز در همه کانال‌ها عضو نشده‌اید: ${missing.join("، ")}`,
        });
      } else {
        session.screen = "workspace_naming";
        await sendScreen(chatId, "workspace_naming");
      }
      return;
    }

    if (data === "sub:trial" || data === "sub:buy") {
      session.screen = "main_panel";
      await sendScreen(
        chatId,
        "main_panel",
        data === "sub:trial"
          ? "🎉 اشتراک آزمایشی ۳ روزه با موفقیت فعال شد."
          : "💎 درخواست اشتراک ثبت شد. از بخش «تنظیمات و اشتراک» در پنل وب می‌توانید وضعیت را پیگیری کنید."
      );
      return;
    }

    if (data === "menu:home") {
      session.screen = "main_panel";
      await sendScreen(chatId, "main_panel");
      return;
    }

    if (data === "submenu:back") {
      const targetScreen = session.screen || "main_panel";
      if (targetScreen === "channel_menu") {
        const ch = getSelectedChannel(session);
        await sendScreen(chatId, "channel_menu", ch ? formatChannelCardHeader(ch) : undefined);
      } else {
        await sendScreen(chatId, targetScreen);
      }
      return;
    }

    if (data === "menu:channels") {
      await sendChannelsList(chatId);
      return;
    }

    if (data === "ch:add") {
      session.pendingAction = { type: "add_channel" };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `➕ <b>افزودن کانال جدید</b>\n\n۱. ابتدا ربات <code>@${escapeHtml(runtimeConfig.botUsername)}</code> را در کانال خود ادمین کنید.\n۲. سپس آی‌دی کانال (مثل <code>@mychannel</code>) یا شناسه عددی (<code>-100...</code>) را ارسال نمایید.\n\nبرای انصراف /menu را بفرستید.`,
        parse_mode: "HTML",
      });
      return;
    }

    if (data.startsWith("ch:open:")) {
      const chId = data.slice("ch:open:".length);
      const found = runtimeConfig.channels.find((c) => c.id === chId) ?? runtimeConfig.channels[0];
      if (!found) {
        await sendChannelsList(chatId);
        return;
      }
      session.selectedChannelId = found.id;
      session.screen = "channel_menu";
      await sendScreen(chatId, "channel_menu", formatChannelCardHeader(found));
      return;
    }

    if (data === "menu:default_channels") {
      await sendDefaultChannelsMenu(chatId);
      return;
    }

    if (data.startsWith("def:toggle:")) {
      const chId = data.slice("def:toggle:".length);
      const found = runtimeConfig.channels.find((c) => c.id === chId);
      if (found) {
        found.isDefault = !found.isDefault;
      }
      await sendDefaultChannelsMenu(chatId);
      return;
    }

    // Channel configuration parity callbacks
    if (data === "chcfg:signature") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const current = ch.useDefaultSignature
        ? `امضای پیش‌فرض:\n${runtimeConfig.defaultChannelSignature || "خالی"}`
        : ch.signature.trim() || "بدون امضا";
      const sigPos = ch.signaturePosition || "end";
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `✍️ <b>امضا و قالب محتوا — ${escapeHtml(ch.name)}</b>\n• جایگاه امضا در متن: <b>${SIGNATURE_POSITION_LABELS[sigPos]}</b>\n\nوضعیت فعلی:\n${escapeHtml(current)}`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "✏️ نوشتن امضای اختصاصی", callback_data: "chsig:edit" }],
            [{ text: "🔄 استفاده از امضای پیش‌فرض", callback_data: "chsig:default" }],
            (["start", "middle", "end"] as SignaturePosition[]).map((pos) => ({
              text: `${sigPos === pos ? "✅ " : ""}${SIGNATURE_POSITION_LABELS[pos]}`,
              callback_data: `chsig:pos:${pos}`,
            })),
            [{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }],
          ],
        },
      });
      return;
    }

    if (data.startsWith("chsig:pos:")) {
      const ch = getSelectedChannel(session);
      const pos = data.slice("chsig:pos:".length) as SignaturePosition;
      if (ch && (pos === "start" || pos === "middle" || pos === "end")) {
        ch.signaturePosition = pos;
        await sendScreen(
          chatId,
          "channel_menu",
          `✅ جایگاه امضا به «<b>${SIGNATURE_POSITION_LABELS[pos]}</b>» تغییر کرد.\n\n${formatChannelCardHeader(ch)}`
        );
      }
      return;
    }

    if (data === "chsig:edit") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      session.pendingAction = { type: "edit_channel_signature", channelId: ch.id };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `✍️ متن امضای اختصاصی جدید برای <b>${escapeHtml(ch.name)}</b> را بفرستید (برای حذف امضا کلمه <code>خالی</code> را بفرستید):`,
        parse_mode: "HTML",
      });
      return;
    }

    if (data === "chsig:default") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      ch.useDefaultSignature = true;
      await sendScreen(chatId, "channel_menu", `✅ امضای پیش‌فرض فعال شد.\n\n${formatChannelCardHeader(ch)}`);
      return;
    }

    if (data === "chcfg:watermark") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const wmMode = ch.watermark.mode === "image" ? "image" : "text";
      const wmSize = ch.watermark.size ?? 100;
      const hasImage = Boolean(ch.watermark.imageDataUrl?.trim());
      const positions: WatermarkPosition[] = [
        "bottom-right",
        "bottom-left",
        "top-right",
        "top-left",
        "center",
        "random",
      ];
      const sizePresets = [75, 100, 140, 180];
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: [
          `🖼 <b>تنظیمات واترمارک — ${escapeHtml(ch.name)}</b>`,
          "",
          `• وضعیت: <b>${ch.watermark.enabled ? "فعال" : "خاموش"}</b>`,
          `• نوع واترمارک: <b>${wmMode === "image" ? "تصویری (PNG / لوگو)" : "متنی"}</b>`,
          `• متن: <code>${escapeHtml(ch.watermark.text || "—")}</code>`,
          `• تصویر PNG: <b>${hasImage ? "✅ بارگذاری‌شده" : "ثبت‌نشده"}</b>`,
          `• موقعیت: <b>${WATERMARK_POSITION_LABELS[ch.watermark.position]}</b>`,
          `• اندازه: <b>${wmSize}%</b> · شفافیت: <b>${ch.watermark.opacity}%</b>`,
        ].join("\n"),
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: ch.watermark.enabled ? "⬜ خاموش‌کردن" : "✅ روشن‌کردن",
                callback_data: "chwm:toggle",
              },
              {
                text: `${wmMode === "text" ? "• " : ""}📝 حالت متنی`,
                callback_data: "chwm:mode:text",
              },
              {
                text: `${wmMode === "image" ? "• " : ""}🖼 حالت PNG/عکس`,
                callback_data: "chwm:mode:image",
              },
            ],
            [
              { text: "✏️ تغییر متن", callback_data: "chwm:text" },
              { text: "📤 ارسال فایل PNG / عکس", callback_data: "chwm:image" },
            ],
            positions.slice(0, 3).map((pos) => ({
              text: `${ch.watermark.position === pos ? "• " : ""}${WATERMARK_POSITION_LABELS[pos]}`,
              callback_data: `chwm:pos:${pos}`,
            })),
            positions.slice(3, 6).map((pos) => ({
              text: `${ch.watermark.position === pos ? "• " : ""}${WATERMARK_POSITION_LABELS[pos]}`,
              callback_data: `chwm:pos:${pos}`,
            })),
            sizePresets.map((sz) => ({
              text: `${wmSize === sz ? "• " : ""}سایز ${sz}%`,
              callback_data: `chwm:size:${sz}`,
            })),
            [{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }],
          ],
        },
      });
      return;
    }

    if (data === "chwm:toggle") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      ch.watermark.enabled = !ch.watermark.enabled;
      await sendScreen(chatId, "channel_menu", `✅ واترمارک ${ch.watermark.enabled ? "روشن" : "خاموش"} شد.\n\n${formatChannelCardHeader(ch)}`);
      return;
    }

    if (data === "chwm:mode:text" || data === "chwm:mode:image") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const nextMode = data === "chwm:mode:image" ? "image" : "text";
      ch.watermark.mode = nextMode;
      ch.watermark.enabled = true;
      await sendScreen(
        chatId,
        "channel_menu",
        `✅ نوع واترمارک به <b>${nextMode === "image" ? "تصویری (PNG / لوگو)" : "متنی"}</b> تغییر کرد.\n\n${formatChannelCardHeader(ch)}`
      );
      return;
    }

    if (data === "chwm:text") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      session.pendingAction = { type: "edit_channel_watermark", channelId: ch.id };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `🖼 متن جدید واترمارک برای <b>${escapeHtml(ch.name)}</b> را ارسال کنید:`,
        parse_mode: "HTML",
      });
      return;
    }

    if (data === "chwm:image") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      session.pendingAction = { type: "edit_channel_watermark_image", channelId: ch.id };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: [
          `📤 <b>ارسال لوگوی PNG یا عکس واترمارک برای «${escapeHtml(ch.name)}»</b>`,
          "",
          "• یک فایل <b>PNG شفاف</b> (به‌صورت File/Document یا عکس) زیر ۵۵ کیلوبایت بفرستید؛",
          "• یا نشانی مستقیم <code>https://.../logo.png</code> را ارسال کنید.",
          "• برای حذف تصویر فعلی کلمه <code>حذف</code> را بفرستید.",
        ].join("\n"),
        parse_mode: "HTML",
      });
      return;
    }

    if (data.startsWith("chwm:pos:")) {
      const ch = getSelectedChannel(session);
      const pos = data.slice("chwm:pos:".length) as WatermarkPosition;
      if (ch && pos in WATERMARK_POSITION_LABELS) {
        ch.watermark.position = pos;
        await sendScreen(chatId, "channel_menu", `✅ موقعیت واترمارک به «${WATERMARK_POSITION_LABELS[pos]}» تغییر کرد.\n\n${formatChannelCardHeader(ch)}`);
      }
      return;
    }

    if (data.startsWith("chwm:size:")) {
      const ch = getSelectedChannel(session);
      const nextSize = Number(data.slice("chwm:size:".length));
      if (ch && Number.isFinite(nextSize) && nextSize >= 50 && nextSize <= 200) {
        ch.watermark.size = Math.round(nextSize);
        await sendScreen(
          chatId,
          "channel_menu",
          `✅ اندازه واترمارک به <b>${ch.watermark.size}%</b> تغییر کرد.\n\n${formatChannelCardHeader(ch)}`
        );
      }
      return;
    }

    if (data === "chcfg:default_rules" || data === "chcfg:custom_rules") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      await sendCleanupRulesMenu(chatId, ch);
      return;
    }

    if (data === "rule:toggle:general") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      ch.cleanup.generalBundle = !ch.cleanup.generalBundle;
      await sendCleanupRulesMenu(chatId, ch);
      return;
    }

    if (data === "rule:add_custom") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      if (ch.cleanup.customRules.length >= 20) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⚠️ حداکثر ۲۰ قاعده سفارشی برای هر کانال مجاز است.",
        });
        return;
      }
      session.pendingAction = { type: "add_custom_rule", channelId: ch.id };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "➕ کلمه یا عبارتی که می‌خواهید در پیام‌های <b>" + escapeHtml(ch.name) + "</b> حذف شود را بفرستید (برای حذف کل خط حاوی آن عبارت، پیش از عبارت علامت <code>!</code> بگذارید):",
        parse_mode: "HTML",
      });
      return;
    }

    if (data === "rule:del_last_custom") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      if (ch.cleanup.customRules.length > 0) {
        ch.cleanup.customRules.pop();
      }
      await sendCleanupRulesMenu(chatId, ch);
      return;
    }

    if (data.startsWith("rule:cycle:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("rule:cycle:".length) as NamedRuleKey;
      if (ch && ch.cleanup.rules[key]) {
        const curr = ch.cleanup.rules[key];
        if (!curr.enabled) {
          ch.cleanup.rules[key] = { enabled: true, scope: "line" };
        } else if (curr.scope === "line") {
          ch.cleanup.rules[key] = { enabled: true, scope: "match" };
        } else {
          ch.cleanup.rules[key] = { enabled: false, scope: "line" };
        }
        await sendCleanupRulesMenu(chatId, ch);
      }
      return;
    }

    if (
      data === "chcfg:bale" ||
      data === "chcfg:soroush" ||
      data === "chcfg:eitaa" ||
      data === "chcfg:rubika" ||
      data === "chcfg:igap"
    ) {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const key = data.slice("chcfg:".length) as DomesticMessengerKey;
      await sendChannelRelayDetail(chatId, ch, key);
      return;
    }

    if (data.startsWith("chrel:toggle:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chrel:toggle:".length) as DomesticMessengerKey;
      if (ch && ch.relays[key]) {
        ch.relays[key].enabled = !ch.relays[key].enabled;
        await sendChannelRelayDetail(chatId, ch, key);
      }
      return;
    }

    if (data.startsWith("chrel:target:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chrel:target:".length) as DomesticMessengerKey;
      if (ch && DOMESTIC_GUIDE_MAP[key]) {
        const g = DOMESTIC_GUIDE_MAP[key];
        session.pendingAction = { type: "edit_relay_target", channelId: ch.id, messenger: key };
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `${g.emoji} شناسه کانال مقصد <b>${g.nameFa}</b> را ارسال کنید.\nنمونه: <code>${escapeHtml(g.targetPlaceholder)}</code>\nبرای غیرفعال‌کردن کلمه <code>خاموش</code> را بفرستید.`,
          parse_mode: "HTML",
        });
      }
      return;
    }

    if (data.startsWith("chrel:test:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chrel:test:".length) as DomesticMessengerKey;
      if (ch && ch.relays[key]) {
        const target = ch.relays[key].target.trim();
        if (!target) {
          await callTelegramApi("sendMessage", {
            chat_id: chatId,
            text: "⚠️ ابتدا آی‌دی کانال مقصد این پیام‌رسان را ثبت کنید.",
          });
          return;
        }
        const outcome = await testDomesticRelayConnection({ key, target });
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `${outcome.ok ? "✅" : "❌"} <b>نتیجه تست ${escapeHtml(outcome.messenger)}:</b> ${escapeHtml(outcome.detail)}`,
          parse_mode: "HTML",
        });
      }
      return;
    }

    if (data === "chtb:list") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const keys: DomesticMessengerKey[] = ["eitaa", "rubika", "igap"];
      const rows = keys.map((k) => {
        const g = DOMESTIC_GUIDE_MAP[k];
        const on = ch.relays[k].enabled && ch.relays[k].target.trim();
        return [{ text: `${g.emoji} ${g.nameFa} — ${on ? "✅ متصل" : "⬜ تنظیم‌نشده"}`, callback_data: `chcfg:${k}` }];
      });
      rows.push([{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }]);
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "🤖 <b>ربات‌های انتقال اختصاصی</b>\nپیام‌رسان‌های ایتا، روبیکا و آیگپ از طریق سرویس انتقال ارسال می‌شوند. برای مشاهده راهنما و ثبت مقصد، هر گزینه را انتخاب کنید:",
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    if (data === "chcfg:font") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const presets = Object.keys(CHANNEL_FONT_LABELS) as ChannelFontPreset[];
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `🔤 <b>انتخاب فونت کانال — ${escapeHtml(ch.name)}</b>`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            ...presets.map((p) => [
              {
                text: `${(ch.fontPreset || "default") === p ? "✅ " : ""}${CHANNEL_FONT_LABELS[p]}`,
                callback_data: `chfont:${p}`,
              },
            ]),
            [{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }],
          ],
        },
      });
      return;
    }

    if (data.startsWith("chfont:")) {
      const ch = getSelectedChannel(session);
      const preset = data.slice("chfont:".length) as ChannelFontPreset;
      if (ch && preset in CHANNEL_FONT_LABELS) {
        ch.fontPreset = preset;
        await sendScreen(chatId, "channel_menu", `✅ فونت کانال روی «${CHANNEL_FONT_LABELS[preset]}» تنظیم شد.\n\n${formatChannelCardHeader(ch)}`);
      }
      return;
    }

    if (data === "chcfg:queue") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const modes = Object.keys(QUEUE_MODE_LABELS) as QueueMode[];
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `⏱ <b>انتخاب حالت صف انتشار — ${escapeHtml(ch.name)}</b>`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            modes.map((m) => ({
              text: `${ch.queueMode === m ? "✅ " : ""}${QUEUE_MODE_LABELS[m]}`,
              callback_data: `chqueue:${m}`,
            })),
            [{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }],
          ],
        },
      });
      return;
    }

    if (data.startsWith("chqueue:")) {
      const ch = getSelectedChannel(session);
      const mode = data.slice("chqueue:".length) as QueueMode;
      if (ch && mode in QUEUE_MODE_LABELS) {
        ch.queueMode = mode;
        await sendScreen(chatId, "channel_menu", `✅ صف انتشار روی «${QUEUE_MODE_LABELS[mode]}» تنظیم شد.\n\n${formatChannelCardHeader(ch)}`);
      }
      return;
    }

    if (data === "chcfg:delivery") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const mPos = ch.mediaPosition || "top";
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `🔇 <b>تنظیمات انتشار — ${escapeHtml(ch.name)}</b>\n\n• کانال پیش‌فرض: <b>${ch.isDefault ? "بله" : "خیر"}</b>\n• جایگاه عکس/ویدیو: <b>${MEDIA_POSITION_LABELS[mPos]}</b>\n• ارسال بی‌صدا (Silent): <b>${ch.silentMode ? "فعال" : "خاموش"}</b>\n• پیش‌نمایش لینک: <b>${ch.disableWebPagePreview ? "غیرفعال" : "فعال"}</b>`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: `🖼 جایگاه عکس: ${MEDIA_POSITION_LABELS[mPos]} (تغییر)`, callback_data: "chdel:mediapos" }],
            [{ text: `${ch.isDefault ? "⭐" : "⬜"} تغییر وضعیت پیش‌فرض`, callback_data: "chdel:default" }],
            [{ text: `${ch.silentMode ? "🔇" : "🔔"} تغییر ارسال بی‌صدا`, callback_data: "chdel:silent" }],
            [{ text: `${ch.disableWebPagePreview ? "🚫" : "🔗"} تغییر پیش‌نمایش لینک`, callback_data: "chdel:preview" }],
            [{ text: "🗑 حذف این کانال از ربات", callback_data: "chdel:delete_confirm" }],
            [{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }],
          ],
        },
      });
      return;
    }

    if (
      data === "chdel:default" ||
      data === "chdel:silent" ||
      data === "chdel:preview" ||
      data === "chdel:mediapos"
    ) {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      if (data === "chdel:default") ch.isDefault = !ch.isDefault;
      if (data === "chdel:silent") ch.silentMode = !ch.silentMode;
      if (data === "chdel:preview") ch.disableWebPagePreview = !ch.disableWebPagePreview;
      if (data === "chdel:mediapos") {
        ch.mediaPosition = ch.mediaPosition === "bottom" ? "top" : "bottom";
      }
      await sendScreen(chatId, "channel_menu", `✅ تنظیمات انتشار بروزرسانی شد.\n\n${formatChannelCardHeader(ch)}`);
      return;
    }

    if (data === "chdel:delete_confirm") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      runtimeConfig.channels = runtimeConfig.channels.filter((item) => item.id !== ch.id);
      session.selectedChannelId = runtimeConfig.channels[0]?.id ?? null;
      await sendChannelsList(chatId);
      return;
    }

    if (data === "chcfg:test_post") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const sample = `🧪 <b>پیام آزمایشی از ${escapeHtml(runtimeConfig.botName)}</b>\nاین پیام برای بررسی اتصال زنده و اعمال امضای اختصاصی کانال ارسال شده است.`;
      const resultLine = await publishPostToChannel(ch, sample, "telegram");
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `📤 <b>نتیجه ارسال تست:</b>\n\n${resultLine}`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }]],
        },
      });
      return;
    }

    if (data === "menu:messengers") {
      await sendMessengersOverview(chatId);
      return;
    }

    if (data.startsWith("msg:guide:")) {
      const key = data.slice("msg:guide:".length) as DomesticMessengerKey;
      if (DOMESTIC_GUIDE_MAP[key]) {
        await sendMessengerGuideMessage(chatId, key, true);
      }
      return;
    }

    if (data.startsWith("msg:toggle:")) {
      const key = data.slice("msg:toggle:".length) as DomesticMessengerKey;
      if (DOMESTIC_GUIDE_MAP[key]) {
        runtimeConfig.modules[key] = !runtimeConfig.modules[key];
        await sendMessengerGuideMessage(chatId, key, true);
      }
      return;
    }

    if (data === "menu:reports") {
      await sendReportsView(chatId, "overview", "7d");
      return;
    }

    if (data.startsWith("rep:")) {
      const [, rawView, rawRange] = data.split(":");
      const view =
        rawView === "channels" || rawView === "messengers" || rawView === "recent"
          ? rawView
          : "overview";
      const range: ReportRangeKey =
        rawRange === "today" || rawRange === "7d" || rawRange === "30d" || rawRange === "all"
          ? rawRange
          : "7d";
      await sendReportsView(chatId, view, range);
      return;
    }

    if (data === "menu:settings") {
      await sendSettingsMenu(chatId, session, isAdmin);
      return;
    }

    if (data === "set:rename") {
      session.pendingAction = { type: "rename_workspace" };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "✏️ نام جدید فضای کاری خود را ارسال کنید:",
      });
      return;
    }

    if (data === "set:signature") {
      session.pendingAction = { type: "edit_default_signature" };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "✍️ متن امضای پیش‌فرض جدید را ارسال کنید (برای حذف کلمه <code>خالی</code> را بفرستید):",
        parse_mode: "HTML",
      });
      return;
    }

    if (data === "set:toggle_fsub" && isAdmin) {
      runtimeConfig.forceSubscriptionEnabled = !runtimeConfig.forceSubscriptionEnabled;
      await sendSettingsMenu(chatId, session, isAdmin);
      return;
    }

    if (data === "menu:admins") {
      const customSub = findConfiguredSubmenu(data);
      if (customSub) {
        await sendConfiguredSubmenu(
          chatId,
          customSub.submenu,
          `• حساب مدیر کل: <code>${escapeHtml(SUPER_ADMIN_EMAIL)}</code> · شناسه شما: <code>${userId}</code>`
        );
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `👥 <b>مدیریت دسترسی و ادمین‌ها</b>\n\n• حساب مدیر کل انحصاری: <code>${escapeHtml(SUPER_ADMIN_EMAIL)}</code>\n• شناسه تلگرام مدیر فعلی: <code>${escapeHtml(runtimeConfig.adminTelegramId || "در پنل وب قابل ثبت")}</code>\n• شناسه تلگرام شما: <code>${userId}</code>\n\nتغییر نقش کاربران از تب «مدیریت کل» در پنل وب انجام می‌شود.`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]] },
      });
      return;
    }

    if (data === "menu:subscription") {
      const customSub = findConfiguredSubmenu(data);
      if (customSub) {
        await sendConfiguredSubmenu(
          chatId,
          customSub.submenu,
          `🏷 فضای کاری فعال: <b>${escapeHtml(session.workspaceName)}</b>`
        );
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `💳 <b>وضعیت اشتراک فضای کاری «${escapeHtml(session.workspaceName)}»</b>\n\n• پلن‌های فعال: آزمایشی ۳ روزه رایگان، پایه (تا ۵ کانال)، حرفه‌ای رسانه (تا ۲۵ کانال + پیام‌رسان‌های داخلی)\n• برای ثبت درخواست ارتقا یا مشاهده وضعیت تأیید، وارد تب «تنظیمات و اشتراک» در پنل وب شوید.`,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "📊 مشاهده گزارش مصرف", callback_data: "menu:reports" }],
            [{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }],
          ],
        },
      });
      return;
    }

    if (data === "menu:help" || data === "onb:setup_guide") {
      const customSub = findConfiguredSubmenu(data);
      if (customSub) {
        await sendConfiguredSubmenu(chatId, customSub.submenu);
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: [
          `📖 <b>راهنمای سریع ${escapeHtml(runtimeConfig.botName)}</b>`,
          "",
          `۱. 📡 ربات <code>@${escapeHtml(runtimeConfig.botUsername)}</code> را با دسترسی ارسال، ویرایش و حذف در کانال تلگرام خود ادمین کنید.`,
          "۲. ➕ از دکمه «مدیریت کانال‌ها» همین‌جا یا از پنل وب، کانال خود را اضافه و قواعد پاکسازی/امضا را تنظیم نمایید.",
          "۳. 🚀 هر متنی را مستقیم اینجا بفرستید یا از پنل وب منتشر کنید تا با امضای اختصاصی و پیام‌رسان‌های داخلی ارسال شود.",
          "",
          "<b>دستورات سریع:</b> /menu · /channels · /messengers · /reports · /help",
        ].join("\n"),
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              { text: "📡 مدیریت کانال‌ها", callback_data: "menu:channels" },
              { text: "🌐 پیام‌رسان‌ها", callback_data: "menu:messengers" },
            ],
            [
              { text: "📊 گزارش‌ها", callback_data: "menu:reports" },
              { text: "🏠 منوی اصلی", callback_data: "menu:home" },
            ],
          ],
        },
      });
      return;
    }

    if (data === "onb:intro") {
      const customSub = findConfiguredSubmenu(data);
      if (customSub) {
        await sendConfiguredSubmenu(chatId, customSub.submenu);
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `ℹ️ <b>${escapeHtml(runtimeConfig.botName)}</b>\n\n${escapeHtml(runtimeConfig.panelSubtitle)}\n\n• مدیریت همسان از طریق پنل وب و ربات تلگرام\n• پاکسازی خودکار آیدی، لینک، هشتگ و هایپرلینک\n• ارسال هم‌زمان به بله، سروش پلاس، ایتا، روبیکا و آیگپ\n• گزارش‌های جامع انتشار و نرخ موفقیت`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "🏠 ورود به منوی اصلی", callback_data: "menu:home" }]] },
      });
      return;
    }

    if (data.startsWith("padmin:")) {
      if (!isAdmin) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⛔ دسترسی به پنل مدیریت کل فقط برای مدیر کل مجاز است.",
        });
        return;
      }
      if (data === "padmin:dashboard" || data === "padmin:monitoring") {
        await sendReportsView(chatId, "overview", "30d");
        return;
      }
      if (data === "padmin:modules") {
        await sendMessengersOverview(chatId);
        return;
      }
      if (data === "padmin:fsub_list") {
        runtimeConfig.forceSubscriptionEnabled = !runtimeConfig.forceSubscriptionEnabled;
        await sendScreen(
          chatId,
          "platform_admin",
          `🔐 وضعیت عضویت اجباری تغییر کرد: <b>${runtimeConfig.forceSubscriptionEnabled ? "فعال" : "غیرفعال"}</b>`
        );
        return;
      }
      if (data === "padmin:report_backup") {
        runtimeConfig.reportBackupEnabled = !runtimeConfig.reportBackupEnabled;
        await sendScreen(
          chatId,
          "platform_admin",
          `🗄 وضعیت بکاپ و گزارش دوره‌ای تغییر کرد: <b>${runtimeConfig.reportBackupEnabled ? "فعال" : "غیرفعال"}</b>`
        );
        return;
      }
      const padminSub = findConfiguredSubmenu(data);
      if (padminSub) {
        await sendConfiguredSubmenu(chatId, padminSub.submenu);
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `🛡 بخش <code>${escapeHtml(data)}</code> فعال است. برای مدیریت کامل جدول کاربران، پلن‌ها و تأیید پرداخت‌ها از تب «مدیریت کل» در پنل وب استفاده کنید.`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "🔙 منوی ادمین", callback_data: "padmin:back" }]] },
      });
      return;
    }

    if (data === "padmin:back" && isAdmin) {
      await sendScreen(chatId, "platform_admin");
      return;
    }

    const customSubmenuMatch = findConfiguredSubmenu(data);
    if (customSubmenuMatch) {
      await sendConfiguredSubmenu(chatId, customSubmenuMatch.submenu);
      return;
    }

    await sendScreen(chatId, "main_panel");
    return;
  }

  const msg = update.message;
  const userId = msg?.from?.id;
  const chatId = msg?.chat?.id;
  const text = (msg?.text || msg?.caption || "").trim();
  const inboundMedia = extractInboundMedia(msg);
  const hasAttachment = Boolean(inboundMedia);
  if (!userId || !chatId || msg?.chat?.type !== "private" || (!text && !hasAttachment)) return;

  const username = msg.from?.username || String(userId);
  const session: TelegramUserSession = sessions.get(userId) ?? {
    screen: "main_panel",
    workspaceName: runtimeConfig.workspaceName,
    selectedChannelId: runtimeConfig.channels[0]?.id ?? null,
    pendingAction: null,
  };
  sessions.set(userId, session);

  if (/^\/start(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/start" });
    const missing = await checkForceSubscription(userId);
    if (missing.length > 0) {
      session.screen = "force_sub";
      await sendScreen(chatId, "force_sub");
      return;
    }
    if (session.screen === "main_panel" || session.screen === "channel_menu") {
      session.screen = "main_panel";
      await sendScreen(chatId, "main_panel");
      return;
    }
    session.screen = "workspace_naming";
    await sendScreen(chatId, "workspace_naming");
    return;
  }

  if (/^\/menu(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/menu" });
    session.screen = "main_panel";
    await sendScreen(chatId, "main_panel");
    return;
  }

  if (/^\/channels(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/channels" });
    await sendChannelsList(chatId);
    return;
  }

  if (/^\/messengers(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/messengers" });
    await sendMessengersOverview(chatId);
    return;
  }

  if (/^\/reports(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/reports" });
    await sendReportsView(chatId, "overview", "7d");
    return;
  }

  if (/^\/help(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/help" });
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `📖 <b>راهنمای سریع ${escapeHtml(runtimeConfig.botName)}</b>\n\n• /menu — 🏠 منوی اصلی\n• /channels — 📡 مدیریت و افزودن کانال‌ها\n• /messengers — 🌐 راهنمای فعال‌سازی پیام‌رسان‌های داخلی\n• /reports — 📊 گزارش جامع انتشار\n• /myid — 🪪 دریافت شناسه عددی تلگرام شما\n• /admin — 🛡 پنل مدیریت کل`,
      parse_mode: "HTML",
    });
    return;
  }

  if (/^\/myid(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/myid" });
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `🪪 شناسه عددی تلگرام شما:\n<code>${userId}</code>\n\nبرای فعال‌سازی دستور /admin، این عدد را در پنل مدیریت کل وارد و ذخیره کنید.`,
      parse_mode: "HTML",
    });
    return;
  }

  if (/^\/admin(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/admin" });
    if (!isAuthorizedTelegramAdmin(userId)) {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "⛔ دسترسی به پنل مدیریت پلتفرم فقط برای مدیر کل مجاز است.",
      });
      return;
    }
    session.screen = "platform_admin";
    await sendScreen(chatId, "platform_admin");
    return;
  }

  // Handle interactive pending FSM inputs
  if (session.pendingAction) {
    const action = session.pendingAction;
    session.pendingAction = null;

    if (action.type === "add_channel") {
      const candidate = text.trim();
      if (!isValidTelegramChatId(candidate)) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⚠️ فرمت شناسه کانال معتبر نیست. مثال: <code>@mychannel</code> یا <code>-1001234567890</code>",
          parse_mode: "HTML",
        });
        return;
      }
      const chatRes = await callTelegramApi<{ id: number; title?: string; username?: string }>(
        "getChat",
        { chat_id: candidate }
      );
      if (!chatRes.ok || !chatRes.result) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `❌ کانال یافت نشد یا ربات در آن عضو نیست (${escapeHtml(chatRes.description || "خطا")}). ابتدا ربات را در کانال ادمین کنید.`,
          parse_mode: "HTML",
        });
        return;
      }
      const title = chatRes.result.title || chatRes.result.username || candidate;
      const newId = `ch-${Date.now().toString(36)}`;
      const created = createDefaultChannel(
        newId,
        title,
        chatRes.result.username ? `@${chatRes.result.username}` : String(chatRes.result.id),
        runtimeConfig.channels.length === 0
      );
      runtimeConfig.channels.push(created);
      session.selectedChannelId = created.id;
      recordRuntimeEvent({
        telegramUserId: userId,
        username,
        kind: "message",
        summary: `افزودن کانال: ${title}`,
      });
      await sendScreen(chatId, "channel_menu", `✅ کانال <b>${escapeHtml(title)}</b> با موفقیت اضافه شد!\n\n${formatChannelCardHeader(created)}`);
      return;
    }

    if (action.type === "edit_channel_signature") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (ch) {
        ch.useDefaultSignature = false;
        ch.signature = text === "خالی" ? "" : text.slice(0, 600);
        await sendScreen(chatId, "channel_menu", `✅ امضای اختصاصی کانال ذخیره شد.\n\n${formatChannelCardHeader(ch)}`);
      }
      return;
    }

    if (action.type === "edit_channel_watermark") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (ch) {
        ch.watermark.mode = "text";
        ch.watermark.text = text.slice(0, 80);
        ch.watermark.enabled = true;
        await sendScreen(chatId, "channel_menu", `✅ متن واترمارک بروزرسانی شد.\n\n${formatChannelCardHeader(ch)}`);
      }
      return;
    }

    if (action.type === "edit_channel_watermark_image") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (!ch) return sendChannelsList(chatId);
      if (text === "حذف") {
        ch.watermark.imageDataUrl = "";
        ch.watermark.mode = "text";
        await sendScreen(chatId, "channel_menu", `✅ تصویر واترمارک حذف شد.\n\n${formatChannelCardHeader(ch)}`);
        return;
      }

      let fileId = "";
      let mime = "image/png";
      let knownSize = 0;

      if (msg.document?.file_id) {
        const docMime = (msg.document.mime_type || "").toLowerCase();
        const fileName = (msg.document.file_name || "").toLowerCase();
        if (!docMime.startsWith("image/") && !fileName.endsWith(".png")) {
          await callTelegramApi("sendMessage", {
            chat_id: chatId,
            text: "⚠️ فایل ارسالی باید تصویر (ترجیحاً PNG) باشد.",
          });
          return;
        }
        fileId = msg.document.file_id;
        mime =
          docMime === "image/jpeg" || docMime === "image/webp" ? docMime : "image/png";
        knownSize = msg.document.file_size ?? 0;
      } else if (msg.photo && msg.photo.length > 0) {
        const smallestPreferred =
          [...msg.photo].reverse().find((p) => (p.file_size ?? 0) <= 55_000) ?? msg.photo[0];
        fileId = smallestPreferred.file_id;
        mime = "image/jpeg";
        knownSize = smallestPreferred.file_size ?? 0;
      } else if (/^https:\/\/.+/.test(text) && isValidWatermarkImageUrl(text)) {
        ch.watermark.mode = "image";
        ch.watermark.imageDataUrl = text.slice(0, 800);
        ch.watermark.enabled = true;
        await sendScreen(chatId, "channel_menu", `✅ نشانی تصویر واترمارک ثبت شد.\n\n${formatChannelCardHeader(ch)}`);
        return;
      } else {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⚠️ لطفاً فایل PNG/عکس یا لینک مستقیم با https:// ارسال کنید.",
        });
        return;
      }

      if (knownSize > 56_000) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `⚠️ حجم تصویر (${Math.round(knownSize / 1024)} کیلوبایت) برای ذخیره مستقیم در ربات زیاد است. لطفاً یک فایل PNG زیر ۵۵ کیلوبایت بفرستید یا از آپلود خودکار پنل وب استفاده کنید.`,
        });
        return;
      }

      const fileInfo = await callTelegramApi<{ file_path?: string; file_size?: number }>("getFile", {
        file_id: fileId,
      });
      const filePath = fileInfo.result?.file_path;
      if (!fileInfo.ok || !filePath) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "❌ دریافت فایل تصویر از تلگرام ناموفق بود.",
        });
        return;
      }
      try {
        const downloadRes = await fetch(
          `${settings.telegramApiBaseUrl}/file/bot${encodeURIComponent(settings.telegramBotToken)}/${filePath}`
        );
        if (!downloadRes.ok) {
          throw new Error("download failed");
        }
        const buf = Buffer.from(await downloadRes.arrayBuffer());
        const dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
        if (!isValidWatermarkImageUrl(dataUrl)) {
          await callTelegramApi("sendMessage", {
            chat_id: chatId,
            text: "⚠️ حجم فایل تصویر پس از تبدیل بیش از حد مجاز بود. لطفاً PNG سبک‌تر یا آپلود پنل وب را استفاده کنید.",
          });
          return;
        }
        ch.watermark.mode = "image";
        ch.watermark.imageDataUrl = dataUrl;
        ch.watermark.enabled = true;
        await sendScreen(chatId, "channel_menu", `✅ تصویر واترمارک (${mime === "image/png" ? "PNG" : "عکس"}) با موفقیت ثبت شد.\n\n${formatChannelCardHeader(ch)}`);
      } catch {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "❌ دریافت یا پردازش فایل تصویر با خطا مواجه شد.",
        });
      }
      return;
    }

    if (action.type === "add_custom_rule") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (!ch) return sendChannelsList(chatId);
      const rawLineMode = text.startsWith("!");
      const cleanPattern = (rawLineMode ? text.slice(1) : text).trim().slice(0, 160);
      if (cleanPattern) {
        ch.cleanup.customRules.push({
          id: `cr-${Date.now().toString(36)}`,
          label: cleanPattern.slice(0, 30),
          pattern: cleanPattern,
          isRegex: false,
          scope: rawLineMode ? "line" : "match",
          enabled: true,
        });
      }
      await sendCleanupRulesMenu(chatId, ch);
      return;
    }

    if (action.type === "edit_relay_target") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (ch && ch.relays[action.messenger]) {
        if (text === "خاموش") {
          ch.relays[action.messenger] = { enabled: false, target: "" };
        } else {
          ch.relays[action.messenger] = { enabled: true, target: text.slice(0, 100) };
        }
        await sendChannelRelayDetail(chatId, ch, action.messenger);
      }
      return;
    }

    if (action.type === "rename_workspace") {
      session.workspaceName = text.slice(0, 80);
      runtimeConfig.workspaceName = session.workspaceName;
      await sendSettingsMenu(chatId, session, isAuthorizedTelegramAdmin(userId));
      return;
    }

    if (action.type === "edit_default_signature") {
      runtimeConfig.defaultChannelSignature = text === "خالی" ? "" : text.slice(0, 600);
      await sendSettingsMenu(chatId, session, isAuthorizedTelegramAdmin(userId));
      return;
    }
  }

  if (session.screen === "workspace_naming") {
    session.workspaceName = text.slice(0, 80);
    session.screen = "pre_sub";
    recordRuntimeEvent({
      telegramUserId: userId,
      username,
      kind: "message",
      summary: `نام‌گذاری فضای کاری: ${session.workspaceName}`,
    });
    await sendScreen(chatId, "pre_sub", `✅ فضای کاری «<b>${escapeHtml(session.workspaceName)}</b>» ثبت شد.`);
    return;
  }

  const missing = await checkForceSubscription(userId);
  if (missing.length > 0) {
    session.screen = "force_sub";
    await sendScreen(chatId, "force_sub");
    return;
  }

  const defaults = runtimeConfig.channels.filter((c) => c.isDefault);
  const targets = defaults.length > 0 ? defaults : runtimeConfig.channels.slice(0, 1);
  if (targets.length === 0) {
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: "📡 <b>هنوز کانالی برای انتشار متصل یا همگام‌سازی نشده است</b>\n\n• اگر کانال خود را در پنل وب ثبت کرده‌اید، یک‌بار صفحه پنل وب را باز کنید تا کانال‌ها خودکار همگام شوند؛\n• یا از لیست زیر همین‌جا کانال تلگرام جدید اضافه کنید:",
      parse_mode: "HTML",
      reply_to_message_id: msg.message_id,
      allow_sending_without_reply: true,
      reply_markup: {
        inline_keyboard: [
          [{ text: "➕ افزودن کانال تلگرام جدید", callback_data: "ch:add" }],
          [{ text: "📡 مدیریت کانال‌ها", callback_data: "menu:channels" }],
        ],
      },
    });
    return;
  }

  recordRuntimeEvent({
    telegramUserId: userId,
    username,
    kind: "message",
    summary: `ارسال پیام${inboundMedia ? ` (${inboundMedia.kind})` : ""} به ${targets.length} کانال پیش‌فرض`,
  });

  const msgSeed = typeof msg.message_id === "number" ? msg.message_id : Date.now();
  let downloadedPromise: Promise<MediaBufferInput | null> | null = null;
  const getDownloadedInbound = () => {
    if (!inboundMedia) return Promise.resolve(null);
    if (!downloadedPromise) {
      downloadedPromise = downloadTelegramFileBuffer(inboundMedia.fileId, inboundMedia.kind);
    }
    return downloadedPromise;
  };
  const wmCache = new Map<string, Promise<MediaBufferAttachment | undefined>>();

  // 1. Reply directly under the user's message with the transformed output + watermarked media preview
  const previewChannel = targets[0];
  const previewFormatted = formatCaption({
    rawText: text,
    channel: previewChannel,
    defaultChannelSignature: runtimeConfig.defaultChannelSignature,
    messenger: "telegram",
    hasMedia: Boolean(inboundMedia),
  });
  const previewWmBuffer = await prepareWatermarkedMediaForChannel({
    ch: previewChannel,
    inboundMedia,
    seed: msgSeed,
    downloadPromise: getDownloadedInbound,
    wmCache,
  });

  if (inboundMedia) {
    const previewCaption =
      previewFormatted.output.trim() || "🖼 <i>پیش‌نمایش خروجی ربات (بدون کپشن / امضا)</i>";
    await sendTelegramMediaPost({
      chatId,
      mediaType: inboundMedia.kind,
      mediaSource: inboundMedia.fileId,
      mediaBuffer: previewWmBuffer,
      caption: previewCaption,
      parseMode: previewFormatted.output.trim() ? previewFormatted.parseMode : "HTML",
      mediaPosition: previewChannel.mediaPosition || "top",
      disableWebPagePreview: Boolean(previewChannel.disableWebPagePreview),
      replyToMessageId: msg.message_id,
    });
  } else {
    const previewText =
      previewFormatted.output.trim() ||
      "⚠️ پس از اعمال قواعد پاکسازی و حذف عبارات، متنی برای نمایش باقی نماند.";
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: previewText,
      parse_mode: "HTML",
      disable_web_page_preview: Boolean(previewChannel.disableWebPagePreview),
      reply_to_message_id: msg.message_id,
      allow_sending_without_reply: true,
    });
  }

  // 2. Publish the formatted + watermarked post to all target channels
  const reportLines: string[] = [];
  for (const ch of targets) {
    const chWmBuffer = await prepareWatermarkedMediaForChannel({
      ch,
      inboundMedia,
      seed: msgSeed,
      downloadPromise: getDownloadedInbound,
      wmCache,
    });
    reportLines.push(await publishPostToChannel(ch, text, "telegram", inboundMedia, chWmBuffer));
  }

  // 3. Send publish status report also linked to the user's message
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `📤 <b>گزارش انتشار:</b>\n\n${reportLines.join("\n")}`,
    parse_mode: "HTML",
    reply_to_message_id: msg.message_id,
    allow_sending_without_reply: true,
    reply_markup: {
      inline_keyboard: [[{ text: "📊 مشاهده گزارش جامع", callback_data: "menu:reports" }]],
    },
  });
}

// ---------------------------------------------------------------------------
// Long Polling (getUpdates) engine — keeps the real bot live even when the
// app runs behind an auth-protected preview URL where Telegram webhooks get 302.
// ---------------------------------------------------------------------------
const pollingState: {
  running: boolean;
  starting: boolean;
  startedAt: string | null;
  processedCount: number;
  lastError: string | null;
  offset: number;
  abortController: AbortController | null;
} = {
  running: false,
  starting: false,
  startedAt: null,
  processedCount: 0,
  lastError: null,
  offset: 0,
  abortController: null,
};

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function getPollingStatus(): TelegramPollingStatus {
  return {
    running: pollingState.running,
    startedAt: pollingState.startedAt,
    processedCount: pollingState.processedCount,
    lastError: pollingState.lastError,
  };
}

export function stopTelegramPolling(): void {
  pollingState.running = false;
  pollingState.starting = false;
  if (pollingState.abortController) {
    pollingState.abortController.abort();
    pollingState.abortController = null;
  }
}

async function runPollingLoop(controller: AbortController): Promise<void> {
  let consecutiveErrors = 0;

  while (pollingState.running && !controller.signal.aborted) {
    const res = await callTelegramApi<TelegramUpdate[]>(
      "getUpdates",
      {
        offset: pollingState.offset,
        timeout: 20,
        allowed_updates: ["message", "callback_query"],
      },
      28_000,
      controller.signal
    );

    if (res.aborted || !pollingState.running || controller.signal.aborted) {
      break;
    }

    if (!res.ok) {
      if (res.error_code === 409) {
        pollingState.lastError =
          "نمونهٔ دیگری از ربات هم‌زمان در حال دریافت پیام است (409 Conflict). نمونهٔ قبلی را متوقف کنید و دوباره Polling را بزنید.";
        pollingState.running = false;
        pollingState.abortController = null;
        console.warn("[dastyar] Telegram polling stopped due to 409 conflict.");
        break;
      }
      consecutiveErrors += 1;
      pollingState.lastError = res.description || "خطا در دریافت پیام از تلگرام.";
      const delayMs = consecutiveErrors >= 3 ? 6_000 : 3_000;
      await sleepWithSignal(delayMs, controller.signal);
      continue;
    }

    consecutiveErrors = 0;
    pollingState.lastError = null;
    const updates = Array.isArray(res.result) ? res.result : [];
    for (const update of updates) {
      if (typeof update.update_id === "number" && update.update_id >= pollingState.offset) {
        pollingState.offset = update.update_id + 1;
      }
      try {
        await handleTelegramUpdate(update);
        pollingState.processedCount += 1;
      } catch (err) {
        console.error("[dastyar] Error handling Telegram update:", err);
      }
    }
  }
}

export async function startTelegramPolling(): Promise<{
  ok: boolean;
  error?: string;
  polling: TelegramPollingStatus;
}> {
  if (!settings.telegramBotToken.trim()) {
    return {
      ok: false,
      error: "توکن ربات (TELEGRAM_BOT_TOKEN) روی سرور تنظیم نشده است.",
      polling: getPollingStatus(),
    };
  }
  if (pollingState.running || pollingState.starting) {
    return { ok: true, polling: getPollingStatus() };
  }

  pollingState.starting = true;
  pollingState.lastError = null;

  try {
    // Clear any existing webhook (preserving pending updates such as an unanswered /start)
    const delRes = await callTelegramApi("deleteWebhook", { drop_pending_updates: false }, 12_000);
    if (!delRes.ok) {
      pollingState.lastError = delRes.description || "پاک‌کردن Webhook قبلی ناموفق بود.";
      return { ok: false, error: pollingState.lastError, polling: getPollingStatus() };
    }

    await syncTelegramBotCommands().catch(() => false);

    const controller = new AbortController();
    pollingState.abortController = controller;
    pollingState.running = true;
    pollingState.startedAt = new Date().toISOString();
    pollingState.lastError = null;

    void runPollingLoop(controller);
    console.log("[dastyar] Telegram Long Polling started.");
    return { ok: true, polling: getPollingStatus() };
  } finally {
    pollingState.starting = false;
  }
}
