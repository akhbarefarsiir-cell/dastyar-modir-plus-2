import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { INSECURE_SECRET_VALUES, settings } from "./config.js";
import {
  applyChannelWatermarkToMedia,
  decodeDataUrlBuffer,
  resolveMediaBuffer,
  type MediaBufferInput,
} from "./mediaWatermark.js";
import {
  applyDefaultButtonIcons,
  CHANNEL_FONT_LABELS,
  collectChannelGroups,
  computeNextRecurringRunMs,
  createDefaultChannel,
  createDefaultStudioConfig,
  DEFAULT_BOT_USERNAME,
  DEFAULT_TOPIC_GROUP_PRESETS,
  DOMESTIC_GUIDE_MAP,
  DOMESTIC_MESSENGER_GUIDES,
  DOMESTIC_MESSENGERS,
  formatCaption,
  formatScheduleRecurrenceLabel,
  getChannelsForGroup,
  groupButtonsByRow,
  isValidTelegramChatId,
  isValidWatermarkImageUrl,
  matchTopicRouting,
  MEDIA_POSITION_LABELS,
  NAMED_RULE_META,
  normalizeRoutingKeywordList,
  normalizeTopicCategoryRegistry,
  normalizeTopicGroupList,
  normalizeTopicGroupName,
  parseClockTime,
  QUEUE_MODE_LABELS,
  resolveWatermarkPosition,
  safeExternalUrl,
  safeTelegramUrl,
  SCREEN_ORDER,
  SIGNATURE_POSITION_LABELS,
  SOCIAL_GUIDE_MAP,
  SOCIAL_PLATFORM_GUIDES,
  SOCIAL_PLATFORMS,
  SUPER_ADMIN_EMAIL,
  TOPIC_ROUTING_MODE_LABELS,
  WATERMARK_POSITION_LABELS,
  type BotButtonItem,
  type BotSubmenuConfig,
  type ChannelConfig,
  type ChannelFontPreset,
  type DomesticMessengerKey,
  type ForumTopicBinding,
  type ForumTopicTargetType,
  type MediaPosition,
  type MenuScreenId,
  type NamedRuleKey,
  type QueueMode,
  type RepeatScheduleUnit,
  type ScheduleKind,
  type ScheduledPublishJobSummary,
  type SignaturePosition,
  type SocialPlatformKey,
  type StudioConfig,
  type TopicRoutingMode,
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
  key?: DomesticMessengerKey | SocialPlatformKey;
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
  | { type: "add_channel_group"; channelId: string }
  | { type: "edit_channel_keywords"; channelId: string }
  | { type: "edit_channel_signature"; channelId: string }
  | { type: "edit_channel_watermark"; channelId: string }
  | { type: "edit_channel_watermark_image"; channelId: string }
  | { type: "add_custom_rule"; channelId: string }
  | { type: "edit_relay_target"; channelId: string; messenger: DomesticMessengerKey }
  | { type: "edit_social_target"; channelId: string; platform: SocialPlatformKey }
  | { type: "setup_forum_group" }
  | { type: "create_delayed_post"; kind: "delay" | "recurring" }
  | { type: "rename_workspace" }
  | { type: "edit_default_signature" };

interface TelegramUserSession {
  screen: MenuScreenId;
  workspaceName: string;
  selectedChannelId: string | null;
  pendingAction: PendingBotAction | null;
  routingMode?: TopicRoutingMode;
  activeGroupName?: string;
}

interface PendingPublishPick {
  id: string;
  userId: number;
  chatId: number;
  messageId: number;
  rawText: string;
  inboundMedia?: InboundMedia;
  createdAt: number;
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
const SOCIAL_SECRETS_FILE = path.join(projectRoot, "data", "social-secrets.json");
const SCHEDULER_FILE = path.join(projectRoot, "data", "scheduled-jobs.json");
const POST_MEDIA_DIR = path.join(projectRoot, "data", "post-media");
const LOCAL_MEDIA_FILENAME_RE = /^pm_[a-zA-Z0-9_-]{8,64}\.(jpg|jpeg|png|webp|gif|mp4|mov)$/;
const LOCAL_MEDIA_PATH_RE = /^\/api\/media\/(pm_[a-zA-Z0-9_-]{8,64}\.(jpg|jpeg|png|webp|gif|mp4|mov))$/;

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

export function isStoredMediaPath(raw: string): boolean {
  return LOCAL_MEDIA_PATH_RE.test(raw.trim());
}

export function savePostMediaBuffer(input: {
  buffer: Buffer;
  mime: string;
  ext: string;
}): string {
  const rawExt = input.ext.toLowerCase().replace(/[^a-z0-9]/g, "");
  const safeExt = EXT_TO_MIME[rawExt] ? rawExt : input.mime.includes("video") ? "mp4" : "jpg";
  fs.mkdirSync(POST_MEDIA_DIR, { recursive: true });
  const filename = `pm_${Date.now().toString(36)}_${crypto.randomBytes(8).toString("hex")}.${safeExt}`;
  const fullPath = path.join(POST_MEDIA_DIR, filename);
  fs.writeFileSync(fullPath, input.buffer);

  try {
    const entries = fs.readdirSync(POST_MEDIA_DIR)
      .filter((name) => LOCAL_MEDIA_FILENAME_RE.test(name))
      .map((name) => {
        const p = path.join(POST_MEDIA_DIR, name);
        return { name, p, mtime: fs.statSync(p).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of entries.slice(160)) {
      fs.unlinkSync(stale.p);
    }
  } catch {
    // Non-fatal cleanup failure
  }

  return `/api/media/${filename}`;
}

export function readStoredMediaFile(
  filenameOrPath: string
): { buffer: Buffer; mime: string; ext: string } | null {
  const trimmed = filenameOrPath.trim();
  const filename = trimmed.startsWith("/api/media/")
    ? trimmed.slice("/api/media/".length)
    : trimmed;
  if (!LOCAL_MEDIA_FILENAME_RE.test(filename)) return null;
  const resolved = path.resolve(POST_MEDIA_DIR, filename);
  if (!resolved.startsWith(path.resolve(POST_MEDIA_DIR) + path.sep)) return null;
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

export async function resolvePostMediaFromRef(
  mediaRef: string
): Promise<MediaBufferInput | null> {
  const trimmed = mediaRef.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:")) {
    return decodeDataUrlBuffer(trimmed);
  }
  if (isStoredMediaPath(trimmed)) {
    return readStoredMediaFile(trimmed);
  }
  return resolveMediaBuffer(trimmed);
}

interface RelaySecretsStore {
  tokens: Partial<Record<DomesticMessengerKey, string>>;
  relayUrls: Partial<Record<DomesticMessengerKey, string>>;
}

interface SocialSecretsStore {
  tokens: Partial<Record<SocialPlatformKey, string>>;
  relayUrls: Partial<Record<SocialPlatformKey, string>>;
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

function loadSocialSecrets(): SocialSecretsStore {
  try {
    if (fs.existsSync(SOCIAL_SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SOCIAL_SECRETS_FILE, "utf8")) as Partial<SocialSecretsStore>;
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
let socialSecrets: SocialSecretsStore = loadSocialSecrets();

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

function persistSocialSecrets(): void {
  try {
    fs.mkdirSync(path.dirname(SOCIAL_SECRETS_FILE), { recursive: true });
    const tmpFile = `${SOCIAL_SECRETS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(socialSecrets), "utf8");
    fs.renameSync(tmpFile, SOCIAL_SECRETS_FILE);
  } catch (err) {
    console.warn("[dastyar] Failed to persist social secrets:", err);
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

function getEnvSocialToken(key: SocialPlatformKey): string {
  switch (key) {
    case "instagram":
      return settings.instagramAccessToken.trim();
    case "youtube":
      return settings.youtubeAccessToken.trim();
    case "aparat":
      return settings.aparatApiToken.trim();
    case "tiktok":
      return settings.tiktokAccessToken.trim();
    case "twitter":
      return settings.twitterBearerToken.trim();
    case "virasty":
      return settings.virastyApiToken.trim();
  }
}

export function getEffectiveRelayToken(key: DomesticMessengerKey): string {
  const panelToken = (relaySecrets.tokens[key] || "").trim();
  return panelToken || getEnvRelayToken(key);
}

export function getEffectiveSocialToken(key: SocialPlatformKey): string {
  const panelToken = (socialSecrets.tokens[key] || "").trim();
  return panelToken || getEnvSocialToken(key);
}

export function getSocialTokenConfigured(key: SocialPlatformKey): boolean {
  return getEffectiveSocialToken(key).length > 0;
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

export function getSocialCredentialsSummary(): Record<SocialPlatformKey, RelayCredentialStatus> {
  const result = {} as Record<SocialPlatformKey, RelayCredentialStatus>;
  for (const key of SOCIAL_PLATFORMS) {
    const panelToken = (socialSecrets.tokens[key] || "").trim();
    const envToken = getEnvSocialToken(key);
    const activeToken = panelToken || envToken;
    result[key] = {
      configured: activeToken.length > 0,
      source: panelToken ? "panel" : envToken ? "env" : "none",
      maskedHint: maskTokenHint(activeToken),
      relayUrl: (socialSecrets.relayUrls[key] || "").trim(),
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

export function setSocialCredentials(
  key: SocialPlatformKey,
  patch: { token?: string; clearToken?: boolean; relayUrl?: string }
): RelayCredentialStatus {
  if (patch.clearToken) {
    delete socialSecrets.tokens[key];
  } else if (typeof patch.token === "string" && patch.token.trim().length > 0) {
    socialSecrets.tokens[key] = patch.token.trim().slice(0, 500);
  }
  if (typeof patch.relayUrl === "string") {
    const trimmedUrl = patch.relayUrl.trim();
    if (!trimmedUrl) {
      delete socialSecrets.relayUrls[key];
    } else {
      const verified = safeExternalUrl(trimmedUrl);
      if (verified) {
        socialSecrets.relayUrls[key] = verified.replace(/\/+$/, "").slice(0, 300);
      }
    }
  }
  persistSocialSecrets();
  return getSocialCredentialsSummary()[key];
}

const sessions = new Map<number, TelegramUserSession>();
const pendingPublishPicks = new Map<string, PendingPublishPick>();
const PENDING_PICK_TTL_MS = 10 * 60 * 1000;
const runtimeEvents: BotRuntimeEvent[] = [];
const runtimePublications: RuntimePublicationRecord[] = [];

function sanitizeForumBindings(list: unknown): ForumTopicBinding[] {
  if (!Array.isArray(list)) return [];
  const out: ForumTopicBinding[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const chatId = typeof item.chatId === "string" ? item.chatId.trim().slice(0, 64) : "";
    const groupName =
      typeof item.groupName === "string" ? normalizeTopicGroupName(item.groupName) : "";
    if (!chatId || !groupName) continue;
    const threadId = Number.isFinite(Number(item.threadId))
      ? Math.max(0, Math.floor(Number(item.threadId)))
      : 0;
    const key = `${chatId}:${threadId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const targetType: ForumTopicTargetType =
      item.targetType === "channel" || item.targetType === "reports" ? item.targetType : "group";
    const targetChannelIds: string[] = [];
    if (Array.isArray(item.targetChannelIds)) {
      for (const cidVal of item.targetChannelIds) {
        if (typeof cidVal === "string" && cidVal.trim()) {
          const clean = cidVal.trim().slice(0, 128);
          if (!targetChannelIds.includes(clean)) {
            targetChannelIds.push(clean);
            if (targetChannelIds.length >= 30) break;
          }
        }
      }
    }
    const legacyId =
      typeof item.targetChannelId === "string" && item.targetChannelId.trim()
        ? item.targetChannelId.trim().slice(0, 128)
        : undefined;
    if (legacyId && !targetChannelIds.includes(legacyId)) {
      targetChannelIds.unshift(legacyId);
    }
    const targetChannelId = targetChannelIds[0];
    out.push({
      id:
        typeof item.id === "string" && item.id.trim()
          ? item.id.trim().slice(0, 48)
          : `ft-${Date.now().toString(36)}-${out.length}`,
      chatId,
      chatTitle:
        typeof item.chatTitle === "string" && item.chatTitle.trim()
          ? item.chatTitle.trim().slice(0, 100)
          : chatId,
      threadId,
      topicTitle:
        typeof item.topicTitle === "string" && item.topicTitle.trim()
          ? item.topicTitle.trim().slice(0, 80)
          : `تاپیک ${threadId}`,
      groupName,
      targetType,
      ...(targetChannelId ? { targetChannelId } : {}),
      ...(targetChannelIds.length > 0 ? { targetChannelIds } : {}),
    });
    if (out.length >= 80) break;
  }
  return out;
}

function sanitizeRuntimeConfig(cfg: StudioConfig): StudioConfig {
  const base = createDefaultStudioConfig();
  const safeChannels = Array.isArray(cfg.channels)
    ? cfg.channels
        .filter((c) => c && c.chatId !== "@akhbarefarsi_demo")
        .map((c) => {
          const def = createDefaultChannel(c.id, c.name, c.chatId, c.isDefault);
          return {
            ...def,
            ...c,
            boldFirstLine: c.boldFirstLine !== false,
            topicGroups: normalizeTopicGroupList(c.topicGroups),
            routingKeywords: normalizeRoutingKeywordList(c.routingKeywords),
            socialRelays: {
              ...def.socialRelays!,
              ...(c.socialRelays ?? {}),
            },
          };
        })
    : [];
  const defaultRoutingMode: TopicRoutingMode =
    cfg.defaultRoutingMode === "ask" ||
    cfg.defaultRoutingMode === "defaults" ||
    cfg.defaultRoutingMode === "group" ||
    cfg.defaultRoutingMode === "auto"
      ? cfg.defaultRoutingMode
      : base.defaultRoutingMode ?? "auto";
  const topicCategories = Array.isArray(cfg.topicCategories)
    ? normalizeTopicCategoryRegistry(cfg.topicCategories)
    : [...DEFAULT_TOPIC_GROUP_PRESETS];
  return {
    ...base,
    ...cfg,
    defaultRoutingMode,
    topicCategories,
    socialModules: {
      ...base.socialModules!,
      ...(cfg.socialModules ?? {}),
    },
    channels: safeChannels,
    topicForumBindings: sanitizeForumBindings(cfg.topicForumBindings),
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

export function setRuntimeConfig(
  next: StudioConfig,
  options?: { replaceForumBindings?: boolean }
): void {
  const sanitized = sanitizeRuntimeConfig(next);
  if (!options?.replaceForumBindings) {
    const merged = sanitizeForumBindings([
      ...(runtimeConfig.topicForumBindings ?? []),
      ...(sanitized.topicForumBindings ?? []),
    ]);
    sanitized.topicForumBindings = merged;
  }
  runtimeConfig = sanitized;
  persistRuntimeConfig();
}

export function getForumTopicBindings(): ForumTopicBinding[] {
  return runtimeConfig.topicForumBindings ?? [];
}

export function updateForumTopicBindings(next: ForumTopicBinding[]): ForumTopicBinding[] {
  runtimeConfig.topicForumBindings = sanitizeForumBindings(next);
  persistRuntimeConfig();
  return runtimeConfig.topicForumBindings;
}

export function getDefaultRoutingMode(): TopicRoutingMode {
  return runtimeConfig.defaultRoutingMode || "auto";
}

export function setDefaultRoutingMode(mode: TopicRoutingMode): TopicRoutingMode {
  const valid: TopicRoutingMode =
    mode === "ask" || mode === "defaults" || mode === "group" || mode === "auto"
      ? mode
      : "auto";
  runtimeConfig.defaultRoutingMode = valid;
  persistRuntimeConfig();
  return valid;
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
      if (r.key && (DOMESTIC_MESSENGERS as readonly string[]).includes(r.key)) {
        const dmKey = r.key as DomesticMessengerKey;
        if (r.ok) relayStats[dmKey].ok += 1;
        else relayStats[dmKey].failed += 1;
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
      { command: "mode", description: "🎯 تغییر حالت ارسال چندکاناله و موضوعی" },
      { command: "topics", description: "💬 تاپیک‌های گروه متصل (Forum)" },
      { command: "setupgroup", description: "🪄 ساخت خودکار همه تاپیک‌ها در گروه" },
      { command: "bindtopic", description: "🔗 اتصال تاپیک گروه به دسته موضوعی" },
      { command: "unbindtopic", description: "🔓 قطع اتصال تاپیک فعلی" },
      { command: "schedule", description: "⏰ صف پیام‌های زمان‌دار و تکرارشونده" },
      { command: "delay", description: "⏱ ارسال پیام با تاخیر (دقیقه | متن)" },
      { command: "repeat", description: "🔁 ایجاد پیام تکرارشونده (دقیقه | متن)" },
      { command: "messengers", description: "🌐 پیام‌رسان‌های داخلی و شبکه‌ها" },
      { command: "reports", description: "📊 گزارش‌ها و آمار انتشار" },
      { command: "status", description: "🩺 وضعیت سلامت ربات (در تاپیک گزارش)" },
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
  messageThreadId?: number;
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
  const threadId =
    typeof opts.messageThreadId === "number" && opts.messageThreadId > 0
      ? opts.messageThreadId
      : undefined;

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
      if (threadId) form.append("message_thread_id", String(threadId));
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
        message_thread_id: threadId,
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
        message_thread_id: threadId,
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
    message_thread_id: threadId,
    text: caption.slice(0, 4096),
    parse_mode: opts.parseMode !== "plain" ? "HTML" : undefined,
    disable_notification: Boolean(opts.disableNotification),
    disable_web_page_preview: Boolean(opts.disableWebPagePreview),
    reply_markup: replyMarkup,
  });
  return mediaRes;
}

export async function editTelegramMessageMedia(opts: {
  chatId: string | number;
  messageId: number;
  mediaType: "photo" | "video";
  mediaSource: string;
  mediaBuffer?: MediaBufferAttachment;
  caption?: string;
  parseMode?: "HTML" | "plain";
}): Promise<TelegramApiResponse<unknown>> {
  const caption = (opts.caption ?? "").trim().slice(0, 1024);
  const parseMode = caption && opts.parseMode !== "plain" ? "HTML" : undefined;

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
    form.append("message_id", String(opts.messageId));
    form.append(
      "media",
      JSON.stringify({
        type: opts.mediaType,
        media: "attach://dastyar_media",
        ...(caption ? { caption } : { caption: "" }),
        ...(parseMode ? { parse_mode: parseMode } : {}),
      })
    );
    form.append("dastyar_media", uploadBlob.blob, uploadBlob.filename);
    return callTelegramMultipart("editMessageMedia", form, 60_000);
  }

  return callTelegramApi(
    "editMessageMedia",
    {
      chat_id: opts.chatId,
      message_id: opts.messageId,
      media: {
        type: opts.mediaType,
        media: opts.mediaSource,
        caption,
        ...(parseMode ? { parse_mode: parseMode } : {}),
      },
    },
    25_000
  );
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

// ---------------------------------------------------------------------------
// Social & Video Platform Connectors (Instagram, YouTube, Aparat, TikTok, X, Virasty)
// ---------------------------------------------------------------------------
function truncateForTwitter(rawPlain: string): string {
  const normalized = rawPlain.replace(/\n{3,}/g, "\n\n").trim();
  if (normalized.length <= 280) return normalized;
  return `${normalized.slice(0, 277).trimEnd()}…`;
}

async function sendToSingleSocialPlatform(options: {
  key: SocialPlatformKey;
  target: string;
  text: string;
  titleLine: string;
  mediaKind?: "photo" | "video" | "animation" | "document";
  mediaBuffer?: MediaBufferAttachment;
  mediaUrl?: string;
}): Promise<RuntimeRelayOutcome> {
  const { key, target, text, titleLine, mediaKind, mediaBuffer, mediaUrl } = options;
  const guide = SOCIAL_GUIDE_MAP[key];
  const label = guide?.nameFa || key;
  const token = getEffectiveSocialToken(key);
  const customWorkerUrl = (socialSecrets.relayUrls[key] || "").trim();

  if (guide.requiresMedia === "video" && mediaKind !== "video") {
    return {
      key,
      messenger: label,
      ok: false,
      detail: `${label} فقط محتوای ویدیویی می‌پذیرد (ویدیو ضمیمه نشده است).`,
    };
  }
  if (guide.requiresMedia === "photo_or_video" && mediaKind !== "photo" && mediaKind !== "video") {
    return {
      key,
      messenger: label,
      ok: false,
      detail: `${label} بدون عکس یا ویدیو امکان انتشار متن خالی ندارد.`,
    };
  }

  if (customWorkerUrl) {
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
      const createData = (await createRes.json()) as { id?: string; error?: { message?: string } };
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

  // YouTube / Aparat / TikTok / Virasty require an upload Worker URL alongside token for multipart/OAuth upload orchestration
  return {
    key,
    messenger: label,
    ok: false,
    detail: `برای آپلود ${mediaKind === "video" ? "ویدیو" : "پست"} به ${label}، آدرس Worker واسط را هم ثبت کنید.`,
  };
}

export async function dispatchSocialRelays(options: {
  rawText: string;
  hasMedia: boolean;
  channel: StudioConfig["channels"][number];
  defaultSignature: string;
  mediaKind?: "photo" | "video" | "animation" | "document";
  mediaBuffer?: MediaBufferAttachment;
  mediaUrl?: string;
  boldFirstLine?: boolean;
}): Promise<RuntimeRelayOutcome[]> {
  const { rawText, hasMedia, channel, defaultSignature, mediaKind, mediaBuffer, mediaUrl, boldFirstLine } =
    options;
  const results: RuntimeRelayOutcome[] = [];
  const socialMods = runtimeConfig.socialModules ?? createDefaultStudioConfig().socialModules!;
  const relays = channel.socialRelays;
  if (!relays) return results;

  for (const key of SOCIAL_PLATFORMS) {
    const cfg = relays[key];
    if (!socialMods[key] || !cfg?.enabled || !cfg.target.trim()) continue;
    const formatted = formatCaption({
      rawText,
      channel,
      defaultChannelSignature: defaultSignature,
      messenger: key,
      hasMedia,
      boldFirstLine,
    });
    const firstNonEmpty =
      formatted.output
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.length > 0) || channel.name;
    const outcome = await sendToSingleSocialPlatform({
      key,
      target: cfg.target.trim(),
      text: formatted.output,
      titleLine: firstNonEmpty.slice(0, 100),
      mediaKind,
      mediaBuffer,
      mediaUrl,
    });
    results.push(outcome);
  }

  return results;
}

export async function testSocialConnection(options: {
  key: SocialPlatformKey;
  target: string;
}): Promise<RuntimeRelayOutcome> {
  const { key, target } = options;
  const guide = SOCIAL_GUIDE_MAP[key];
  const token = getEffectiveSocialToken(key);
  const customWorkerUrl = (socialSecrets.relayUrls[key] || "").trim();

  if (!token && !customWorkerUrl) {
    return {
      key,
      messenger: guide.nameFa,
      ok: false,
      detail: `توکن (${guide.envName}) یا Worker URL تنظیم نشده است.`,
    };
  }

  if (customWorkerUrl) {
    try {
      const res = await fetch(customWorkerUrl, {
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
      const data = (await res.json()) as { id?: string; username?: string; error?: { message?: string } };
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

// ---------------------------------------------------------------------------
// Automated Reports Topic Notifier + Group Forum Topics Auto-Builder
// ---------------------------------------------------------------------------
const reportNotifyCooldowns = new Map<string, number>();
const REPORT_ERROR_COOLDOWN_MS = 2 * 60 * 1000;
const REPORT_ACTIVITY_COOLDOWN_MS = 3_000;

export type ReportNotifyCategory =
  | "activity"
  | "routing"
  | "channel"
  | "forum"
  | "publish"
  | "relay"
  | "polling"
  | "scheduler"
  | "runtime";

export type ReportNotifyLevel = "info" | "warn" | "error";

export interface ReportNotifyResult {
  targets: number;
  sentCount: number;
  errors: string[];
}

export async function notifyReportsTopics(options: {
  category: ReportNotifyCategory;
  title: string;
  detail: string;
  level?: ReportNotifyLevel;
  bypassCooldown?: boolean;
}): Promise<ReportNotifyResult> {
  const { category, title, detail, bypassCooldown = false } = options;
  const level: ReportNotifyLevel =
    options.level ??
    (category === "activity" || category === "routing" || category === "channel" || category === "forum"
      ? "info"
      : "error");

  const reportBindings = getForumTopicBindings().filter((b) => b.targetType === "reports");
  if (reportBindings.length === 0) {
    return {
      targets: 0,
      sentCount: 0,
      errors: ["هیچ تاپیکی با نوع «گزارشات ربات» در اتصالات گروه ثبت نشده است."],
    };
  }
  if (!settings.telegramBotToken.trim()) {
    return {
      targets: reportBindings.length,
      sentCount: 0,
      errors: ["توکن ربات تلگرام (TELEGRAM_BOT_TOKEN) روی سرور تنظیم نشده است."],
    };
  }

  const dedupeKey = `${level}:${category}:${title}:${detail.slice(0, 80)}`;
  const now = Date.now();
  if (!bypassCooldown) {
    const cooldownMs = level === "info" ? REPORT_ACTIVITY_COOLDOWN_MS : REPORT_ERROR_COOLDOWN_MS;
    const lastAt = reportNotifyCooldowns.get(dedupeKey) ?? 0;
    if (now - lastAt < cooldownMs) {
      return { targets: reportBindings.length, sentCount: 0, errors: [] };
    }
    reportNotifyCooldowns.set(dedupeKey, now);
    if (reportNotifyCooldowns.size > 180) {
      const firstKey = reportNotifyCooldowns.keys().next().value;
      if (firstKey) reportNotifyCooldowns.delete(firstKey);
    }
  }

  const timeStr = new Date().toLocaleString("fa-IR", {
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    day: "numeric",
  });
  const icon = level === "info" ? "📝" : level === "warn" ? "⚠️" : "🩺";
  const heading =
    level === "info"
      ? "گزارش فعالیت ربات"
      : level === "warn"
        ? "هشدار ربات"
        : "گزارش خطای ربات";

  const text = [
    `${icon} <b>${heading} — ${escapeHtml(title)}</b>`,
    `• بخش: <code>${escapeHtml(category)}</code> · زمان: <b>${escapeHtml(timeStr)}</b>`,
    `• جزئیات: <code>${escapeHtml(detail.slice(0, 550))}</code>`,
  ].join("\n");

  let sentCount = 0;
  const errors: string[] = [];
  for (const b of reportBindings) {
    const res = await callTelegramApi(
      "sendMessage",
      {
        chat_id: b.chatId,
        message_thread_id: b.threadId > 0 ? b.threadId : undefined,
        text,
        parse_mode: "HTML",
        disable_notification: !bypassCooldown && level === "info",
      },
      8_000
    ).catch((err) => ({
      ok: false as const,
      description: err instanceof Error ? err.message : "خطای شبکه",
    }));

    if (res.ok) {
      sentCount += 1;
    } else {
      const rawErr = res.description || "ارسال به تاپیک گزارشات ناموفق بود";
      const hint = /thread not found/i.test(rawErr)
        ? " (شماره Thread ID این تاپیک در تلگرام وجود ندارد یا حذف شده است)"
        : "";
      const errMsg = `${b.chatTitle || b.chatId} (#${b.threadId}): ${rawErr}${hint}`;
      errors.push(errMsg);
      recordRuntimeEvent({
        telegramUserId: 0,
        username: "reports",
        kind: "error",
        summary: `خطا در ارسال به تاپیک گزارشات: ${errMsg}`,
      });
    }
  }

  return { targets: reportBindings.length, sentCount, errors };
}

const PRESET_TOPIC_TITLES: Record<string, string> = {
  عمومی: "📡 ارسال به کانال‌های عمومی",
  سیاسی: "🏛 ارسال به کانال‌های سیاسی",
  ورزشی: "⚽ ارسال به کانال‌های ورزشی",
  اقتصادی: "💰 ارسال به کانال‌های اقتصادی",
  فناوری: "💻 ارسال به کانال‌های فناوری",
  فرهنگی: "🎭 ارسال به کانال‌های فرهنگی",
  بین‌الملل: "🌍 ارسال به کانال‌های بین‌الملل",
};

const TOPIC_COLORS = [0x6fb9f0, 0xffd67e, 0xcb86db, 0x8eee98, 0xff93b2, 0xfb6f5f];

export interface AutoForumTopicsResult {
  ok: boolean;
  needsForumEnable?: boolean;
  needsManageTopicsPermission?: boolean;
  error?: string;
  steps?: string[];
  chatId?: string;
  chatTitle?: string;
  createdCount: number;
  skippedCount: number;
  summaryLines: string[];
  bindings: ForumTopicBinding[];
}

export async function setupGroupForumTopics(options: {
  targetChatId: string | number;
  onlyMissing?: boolean;
  extraGroups?: string[];
}): Promise<AutoForumTopicsResult> {
  const { targetChatId, onlyMissing = true, extraGroups = [] } = options;
  if (!settings.telegramBotToken.trim()) {
    return {
      ok: false,
      error: "توکن ربات تلگرام (TELEGRAM_BOT_TOKEN) روی سرور تنظیم نشده است.",
      createdCount: 0,
      skippedCount: 0,
      summaryLines: [],
      bindings: getForumTopicBindings(),
    };
  }

  const [meRes, chatRes] = await Promise.all([
    callTelegramApi<{ id: number; username?: string }>("getMe"),
    callTelegramApi<{
      id: number;
      type?: string;
      title?: string;
      is_forum?: boolean;
    }>("getChat", { chat_id: targetChatId }),
  ]);

  if (!chatRes.ok || !chatRes.result) {
    return {
      ok: false,
      error:
        chatRes.description ||
        "گروه یافت نشد یا ربات هنوز به گروه اضافه نشده است. ابتدا ربات را به گروه اضافه و ادمین کنید.",
      steps: [
        "گروه را در تلگرام بسازید.",
        `ربات @${runtimeConfig.botUsername} را به گروه اضافه کنید و دسترسی Admin (شامل Manage Topics) بدهید.`,
        "شناسه عددی گروه (مثلاً -100...) را وارد کنید یا داخل خود گروه دستور /setupgroup را بفرستید.",
      ],
      createdCount: 0,
      skippedCount: 0,
      summaryLines: [],
      bindings: getForumTopicBindings(),
    };
  }

  const chat = chatRes.result;
  if (chat.type !== "group" && chat.type !== "supergroup") {
    return {
      ok: false,
      error: "این شناسه متعلق به کانال یا چت خصوصی است؛ برای ساخت تاپیک‌ها باید شناسه یک «گروه» را وارد کنید.",
      createdCount: 0,
      skippedCount: 0,
      summaryLines: [],
      bindings: getForumTopicBindings(),
    };
  }

  if (!chat.is_forum) {
    return {
      ok: false,
      needsForumEnable: true,
      chatId: String(chat.id),
      chatTitle: chat.title || String(chat.id),
      error:
        "بخش موضوعات (Topics) در تنظیمات این گروه هنوز روشن نیست. به دلیل محدودیت رسمی Bot API تلگرام، خودِ ربات اجازهٔ تبدیل گروه معمولی به گروه موضوع‌دار را ندارد و مالک گروه باید یک‌بار گزینهٔ Topics را روشن کند.",
      steps: [
        `در تلگرام وارد گروه «${chat.title || chat.id}» شوید و Edit (ویرایش گروه) را بزنید.`,
        "گزینه Topics (موضوعات) را روشن (ON) کرده و Save بزنید.",
        "حالا دوباره دکمه «ساخت خودکار همه تاپیک‌ها» (یا دستور /setupgroup) را بزنید تا ربات همه دسته‌ها، کانال‌ها و تاپیک گزارش خطا را بسازد.",
      ],
      createdCount: 0,
      skippedCount: 0,
      summaryLines: [],
      bindings: getForumTopicBindings(),
    };
  }

  if (meRes.ok && meRes.result?.id) {
    const memberRes = await callTelegramApi<{
      status?: string;
      can_manage_topics?: boolean;
    }>("getChatMember", {
      chat_id: chat.id,
      user_id: meRes.result.id,
    });
    const status = memberRes.result?.status;
    const canManage =
      status === "creator" || (status === "administrator" && memberRes.result?.can_manage_topics !== false);
    if (!canManage) {
      return {
        ok: false,
        needsManageTopicsPermission: true,
        chatId: String(chat.id),
        chatTitle: chat.title || String(chat.id),
        error: "ربات در این گروه مجوز «مدیریت موضوعات (Manage Topics)» ندارد.",
        steps: [
          "وارد تنظیمات گروه ← Administrators شوید.",
          `ربات @${runtimeConfig.botUsername} را انتخاب کرده و دسترسی Manage Topics را فعال کنید.`,
          "دوباره /setupgroup را اجرا کنید.",
        ],
        createdCount: 0,
        skippedCount: 0,
        summaryLines: [],
        bindings: getForumTopicBindings(),
      };
    }
  }

  const resolvedChatId = String(chat.id);
  const resolvedTitle = (chat.title || resolvedChatId).slice(0, 100);
  const existingBindings = getForumTopicBindings();

  interface DesiredTopicSpec {
    targetType: ForumTopicTargetType;
    groupName: string;
    topicTitle: string;
    targetChannelId?: string;
    welcomeHtml: string;
  }

  const desired: DesiredTopicSpec[] = [];
  const seenGroupKeys = new Set<string>();
  const addGroupTopic = (rawName: string) => {
    const groupName = normalizeTopicGroupName(rawName);
    if (!groupName) return;
    const key = groupName.toLowerCase();
    if (seenGroupKeys.has(key)) return;
    seenGroupKeys.add(key);
    const topicTitle = PRESET_TOPIC_TITLES[groupName] || `📡 ارسال به کانال‌های ${groupName}`;
    const chCount = getChannelsForGroup(runtimeConfig.channels, groupName).length;
    desired.push({
      targetType: "group",
      groupName,
      topicTitle,
      welcomeHtml: `🏷 <b>${escapeHtml(topicTitle)}</b>\n\nهر متن، عکس یا ویدیویی که داخل این تاپیک ارسال/فوروارد کنید، مستقیم پس از پاکسازی به کانال‌های دسته «<b>${escapeHtml(groupName)}</b>» (${chCount} کانال متصل) منتشر می‌شود.`,
    });
  };

  const workspacePresets = Array.isArray(runtimeConfig.topicCategories)
    ? normalizeTopicCategoryRegistry(runtimeConfig.topicCategories)
    : [...DEFAULT_TOPIC_GROUP_PRESETS];
  for (const preset of workspacePresets) {
    addGroupTopic(preset);
  }
  for (const g of collectChannelGroups(runtimeConfig.channels)) {
    addGroupTopic(g.name);
  }
  for (const extra of extraGroups) {
    addGroupTopic(extra);
  }
  for (const b of existingBindings) {
    if ((b.targetType || "group") === "group" && b.groupName) {
      addGroupTopic(b.groupName);
    }
  }

  for (const ch of runtimeConfig.channels) {
    desired.push({
      targetType: "channel",
      groupName: ch.name.slice(0, 40),
      topicTitle: `📣 ${ch.name.slice(0, 56)}`,
      targetChannelId: ch.id,
      welcomeHtml: `📣 <b>ارسال مستقیم به کانال «${escapeHtml(ch.name)}»</b> (<code>${escapeHtml(ch.chatId)}</code>)\n\nهر مطلبی داخل این تاپیک بفرستید، فقط و مستقیماً به همین کانال و پیام‌رسان‌های متصل آن منتشر خواهد شد.`,
    });
  }

  desired.push({
    targetType: "reports",
    groupName: "گزارشات ربات",
    topicTitle: "🩺 گزارشات و باگ‌های ربات",
    welcomeHtml:
      "🩺 <b>تاپیک گزارشات و عیب‌یابی ربات فعال شد</b>\n\n• خطاهای احتمالی ارسال تلگرام، درگاه‌های پیام‌رسان/شبکه‌های اجتماعی، و اختلالات Polling به‌صورت خودکار اینجا گزارش می‌شوند.\n• برای بررسی وضعیت زنده سیستم همین‌جا دستور <code>/status</code> را بفرستید.",
  });

  let nextBindings = [...existingBindings];
  let createdCount = 0;
  let skippedCount = 0;
  const summaryLines: string[] = [];

  for (let i = 0; i < desired.length; i += 1) {
    const spec = desired[i];
    const already = nextBindings.find((b) => {
      if (String(b.chatId) !== resolvedChatId) return false;
      const bType = b.targetType || "group";
      if (bType !== spec.targetType) return false;
      if (spec.targetType === "channel") {
        return b.targetChannelId === spec.targetChannelId;
      }
      if (spec.targetType === "reports") return true;
      // Do not let a General-chat (threadId === 0) binding block creating the dedicated category topic
      return Number(b.threadId || 0) > 0 && b.groupName.toLowerCase() === spec.groupName.toLowerCase();
    });

    if (already && onlyMissing) {
      skippedCount += 1;
      summaryLines.push(`⏭ موجود بود: ${already.topicTitle} (#${already.threadId})`);
      continue;
    }

    const res = await callTelegramApi<{ message_thread_id: number; name?: string }>(
      "createForumTopic",
      {
        chat_id: chat.id,
        name: spec.topicTitle.slice(0, 128),
        icon_color: TOPIC_COLORS[i % TOPIC_COLORS.length],
      }
    );

    if (!res.ok || !res.result?.message_thread_id) {
      summaryLines.push(
        `❌ خطا در ساخت «${spec.topicTitle}»: ${res.description || "ناموفق"}`
      );
      continue;
    }

    const threadId = res.result.message_thread_id;
    const createdBinding: ForumTopicBinding = {
      id: `ft-${Date.now().toString(36)}-${i}`,
      chatId: resolvedChatId,
      chatTitle: resolvedTitle,
      threadId,
      topicTitle: (res.result.name || spec.topicTitle).slice(0, 80),
      groupName: spec.groupName,
      targetType: spec.targetType,
      ...(spec.targetChannelId ? { targetChannelId: spec.targetChannelId } : {}),
    };
    nextBindings = nextBindings.filter(
      (b) => !(String(b.chatId) === resolvedChatId && Number(b.threadId) === threadId)
    );
    nextBindings.push(createdBinding);
    createdCount += 1;
    summaryLines.push(`✅ ساخته شد: ${createdBinding.topicTitle} (#${threadId})`);

    await callTelegramApi("sendMessage", {
      chat_id: chat.id,
      message_thread_id: threadId,
      text: spec.welcomeHtml,
      parse_mode: "HTML",
      disable_notification: true,
    }).catch(() => null);

    await new Promise((r) => setTimeout(r, 150));
  }

  runtimeConfig.topicForumBindings = sanitizeForumBindings(nextBindings);
  persistRuntimeConfig();

  void notifyReportsTopics({
    category: "forum",
    level: "info",
    title: "ساخت و به‌روزرسانی خودکار تاپیک‌های گروه",
    detail: `گروه ${resolvedTitle} (${resolvedChatId}) | ساخته‌شده: ${createdCount} · موجود: ${skippedCount}`,
    bypassCooldown: true,
  });

  return {
    ok: true,
    chatId: resolvedChatId,
    chatTitle: resolvedTitle,
    createdCount,
    skippedCount,
    summaryLines,
    bindings: runtimeConfig.topicForumBindings,
  };
}

export interface InspectForumGroupResult {
  ok: boolean;
  error?: string;
  chatId?: string;
  chatTitle?: string;
  chatType?: string;
  isForum: boolean;
  botUsername: string;
  canReadAllGroupMessages: boolean;
  botStatus: string;
  isAdmin: boolean;
  canManageTopics: boolean;
  warnings: string[];
  bindings: ForumTopicBinding[];
}

export async function inspectForumGroup(
  targetChatId: string | number
): Promise<InspectForumGroupResult> {
  const cleanId = String(targetChatId).trim();
  if (!settings.telegramBotToken.trim()) {
    return {
      ok: false,
      error: "توکن ربات تلگرام (TELEGRAM_BOT_TOKEN) روی سرور تنظیم نشده است.",
      isForum: false,
      botUsername: runtimeConfig.botUsername,
      canReadAllGroupMessages: false,
      botStatus: "unknown",
      isAdmin: false,
      canManageTopics: false,
      warnings: [],
      bindings: getForumTopicBindings(),
    };
  }

  const [meRes, chatRes] = await Promise.all([
    callTelegramApi<{ id: number; username?: string; can_read_all_group_messages?: boolean }>("getMe"),
    callTelegramApi<{ id: number; type?: string; title?: string; is_forum?: boolean }>("getChat", {
      chat_id: cleanId,
    }),
  ]);

  const botUsername = meRes.result?.username || runtimeConfig.botUsername;
  const canReadAll = Boolean(meRes.result?.can_read_all_group_messages);

  if (!chatRes.ok || !chatRes.result) {
    return {
      ok: false,
      error:
        chatRes.description ||
        "گروه یافت نشد یا ربات عضو این گروه نیست. ابتدا ربات را به گروه اضافه و ادمین کنید.",
      isForum: false,
      botUsername,
      canReadAllGroupMessages: canReadAll,
      botStatus: "left",
      isAdmin: false,
      canManageTopics: false,
      warnings: [],
      bindings: getForumTopicBindings(),
    };
  }

  const chat = chatRes.result;
  const resolvedChatId = String(chat.id);
  const isForum = Boolean(chat.is_forum);
  let botStatus = "unknown";
  let isAdmin = false;
  let canManageTopics = false;

  if (meRes.ok && meRes.result?.id) {
    const memberRes = await callTelegramApi<{
      status?: string;
      can_manage_topics?: boolean;
    }>("getChatMember", {
      chat_id: chat.id,
      user_id: meRes.result.id,
    });
    if (memberRes.ok && memberRes.result?.status) {
      botStatus = memberRes.result.status;
      isAdmin = botStatus === "administrator" || botStatus === "creator";
      canManageTopics =
        botStatus === "creator" ||
        (botStatus === "administrator" && memberRes.result.can_manage_topics !== false);
    }
  }

  const warnings: string[] = [];
  if (chat.type !== "group" && chat.type !== "supergroup") {
    warnings.push("این شناسه متعلق به گروه یا سوپرگروه نیست.");
  }
  if (!isForum) {
    warnings.push("گزینه Topics (موضوعات) در تنظیمات این گروه تلگرام خاموش است.");
  }
  if (!isAdmin) {
    warnings.push(
      `ربات @${botUsername} در این گروه Admin نیست. اگر Privacy Mode ربات روشن باشد، تلگرام هیچ پیام یا عکس عادی داخل گروه را به ربات نمی‌فرستد!`
    );
  } else if (!canManageTopics) {
    warnings.push("ربات ادمین است اما مجوز «Manage Topics» ندارد؛ ساخت یا ویرایش تاپیک‌ها کار نخواهد کرد.");
  }
  if (!canReadAll && !isAdmin) {
    warnings.push(
      "Privacy Mode ربات فعال است (can_read_all_group_messages=false). با ادمین کردن ربات در گروه این محدودیت برطرف می‌شود."
    );
  }

  const groupBindings = getForumTopicBindings().filter(
    (b) => String(b.chatId).trim() === resolvedChatId
  );

  return {
    ok: true,
    chatId: resolvedChatId,
    chatTitle: chat.title || resolvedChatId,
    chatType: chat.type || "supergroup",
    isForum,
    botUsername,
    canReadAllGroupMessages: canReadAll,
    botStatus,
    isAdmin,
    canManageTopics,
    warnings,
    bindings: groupBindings,
  };
}

export async function testForumTopicBinding(options: {
  chatId: string | number;
  threadId?: number;
  text?: string;
}): Promise<{ ok: boolean; messageId?: number; error?: string }> {
  const threadId = Number.isFinite(options.threadId)
    ? Math.max(0, Math.floor(Number(options.threadId)))
    : 0;
  const binding = getForumTopicBindings().find(
    (b) => String(b.chatId).trim() === String(options.chatId).trim() && Number(b.threadId || 0) === threadId
  );
  const body =
    options.text?.trim() ||
    [
      "🧪 <b>تست اتصال زنده تاپیک با ربات</b>",
      binding
        ? `• تاپیک: <b>${escapeHtml(binding.topicTitle)}</b> (#${threadId})\n• اتصال فعلی: <b>${
            binding.targetType === "reports"
              ? "گزارشات ربات"
              : binding.targetType === "channel"
                ? `کانال مستقیم (${escapeHtml(binding.groupName)})`
                : `دسته «${escapeHtml(binding.groupName)}»`
          }</b>`
        : `• تاپیک #${threadId}`,
      "• این پیام صرفاً جهت اطمینان از سلامت ارسال ربات به این تاپیک است (به کانال‌ها ارسال نمی‌شود).",
    ].join("\n");

  const res = await callTelegramApi<{ message_id: number }>("sendMessage", {
    chat_id: options.chatId,
    message_thread_id: threadId > 0 ? threadId : undefined,
    text: body,
    parse_mode: "HTML",
    disable_notification: true,
  });

  if (!res.ok || !res.result) {
    const desc = res.description || "ارسال پیام به تاپیک ناموفق بود.";
    const humanErr = /thread not found/i.test(desc)
      ? `تاپیک #${threadId} در تلگرام یافت نشد یا حذف شده است. لطفاً شماره Thread ID صحیح را بررسی و ویرایش کنید (${desc}).`
      : desc;
    recordRuntimeEvent({
      telegramUserId: 0,
      username: "forum-test",
      kind: "error",
      summary: `تست تاپیک ${options.chatId}#${threadId}: ${humanErr}`,
    });
    return { ok: false, error: humanErr };
  }

  return { ok: true, messageId: res.result.message_id };
}

export async function createSingleForumTopic(options: {
  chatId: string | number;
  topicTitle: string;
  targetType: ForumTopicTargetType;
  groupName?: string;
  targetChannelId?: string;
  targetChannelIds?: string[];
}): Promise<{ ok: boolean; error?: string; binding?: ForumTopicBinding; bindings: ForumTopicBinding[] }> {
  if (!settings.telegramBotToken.trim()) {
    return {
      ok: false,
      error: "توکن ربات تلگرام (TELEGRAM_BOT_TOKEN) روی سرور تنظیم نشده است.",
      bindings: getForumTopicBindings(),
    };
  }
  const chatRes = await callTelegramApi<{
    id: number;
    type?: string;
    title?: string;
    is_forum?: boolean;
  }>("getChat", { chat_id: options.chatId });

  if (!chatRes.ok || !chatRes.result) {
    return {
      ok: false,
      error: chatRes.description || "گروه در تلگرام یافت نشد یا ربات عضو آن نیست.",
      bindings: getForumTopicBindings(),
    };
  }
  if (!chatRes.result.is_forum) {
    return {
      ok: false,
      error: "گزینه Topics (موضوعات) در این گروه روشن نیست.",
      bindings: getForumTopicBindings(),
    };
  }

  let groupName = normalizeTopicGroupName(options.groupName || "");
  const channelIdsSet: string[] = [];
  if (Array.isArray(options.targetChannelIds)) {
    for (const cidVal of options.targetChannelIds) {
      if (typeof cidVal === "string" && cidVal.trim()) {
        const clean = cidVal.trim().slice(0, 128);
        if (!channelIdsSet.includes(clean)) channelIdsSet.push(clean);
      }
    }
  }
  if (options.targetChannelId?.trim()) {
    const clean = options.targetChannelId.trim().slice(0, 128);
    if (!channelIdsSet.includes(clean)) channelIdsSet.unshift(clean);
  }

  let targetChannelIds: string[] | undefined =
    channelIdsSet.length > 0 ? channelIdsSet.slice(0, 30) : undefined;
  let targetChannelId: string | undefined = targetChannelIds?.[0];

  if (options.targetType === "reports") {
    groupName = "گزارشات ربات";
    targetChannelId = undefined;
    targetChannelIds = undefined;
  } else if (options.targetType === "channel") {
    const matched = runtimeConfig.channels.filter((c) => channelIdsSet.includes(c.id));
    if (matched.length === 0 && !targetChannelIds?.length && !groupName) {
      return {
        ok: false,
        error: "حداقل یک کانال مقصد باید انتخاب شود.",
        bindings: getForumTopicBindings(),
      };
    }
    if (matched.length > 0) {
      targetChannelIds = matched.map((c) => c.id);
      targetChannelId = matched[0].id;
      groupName =
        matched.length === 1
          ? matched[0].name.slice(0, 40)
          : `${matched[0].name.slice(0, 22)} +${matched.length - 1}`.slice(0, 40);
    } else if (!groupName) {
      groupName = "کانال مستقیم";
    }
  } else {
    targetChannelId = undefined;
    targetChannelIds = undefined;
    if (!groupName) {
      return {
        ok: false,
        error: "نام دسته موضوعی باید وارد شود.",
        bindings: getForumTopicBindings(),
      };
    }
  }

  const cleanTitle =
    options.topicTitle.trim().slice(0, 80) ||
    (options.targetType === "reports"
      ? "🩺 گزارشات و باگ‌های ربات"
      : options.targetType === "channel"
        ? `📣 ${groupName}`
        : `📡 ارسال به کانال‌های ${groupName}`);

  const createRes = await callTelegramApi<{ message_thread_id: number; name?: string }>(
    "createForumTopic",
    {
      chat_id: chatRes.result.id,
      name: cleanTitle.slice(0, 128),
      icon_color: TOPIC_COLORS[getForumTopicBindings().length % TOPIC_COLORS.length],
    }
  );
  if (!createRes.ok || !createRes.result?.message_thread_id) {
    return {
      ok: false,
      error: createRes.description || "ساخت تاپیک در تلگرام ناموفق بود (دسترسی Manage Topics را چک کنید).",
      bindings: getForumTopicBindings(),
    };
  }

  const resolvedChatId = String(chatRes.result.id);
  const resolvedChatTitle = (chatRes.result.title || resolvedChatId).slice(0, 100);
  const threadId = createRes.result.message_thread_id;
  const binding: ForumTopicBinding = {
    id: `ft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    chatId: resolvedChatId,
    chatTitle: resolvedChatTitle,
    threadId,
    topicTitle: (createRes.result.name || cleanTitle).slice(0, 80),
    groupName,
    targetType: options.targetType,
    ...(targetChannelId ? { targetChannelId } : {}),
    ...(targetChannelIds && targetChannelIds.length > 0 ? { targetChannelIds } : {}),
  };

  const filtered = getForumTopicBindings().filter(
    (b) => !(String(b.chatId) === resolvedChatId && Number(b.threadId || 0) === threadId)
  );
  runtimeConfig.topicForumBindings = sanitizeForumBindings([...filtered, binding]);
  persistRuntimeConfig();

  const welcomeText =
    options.targetType === "reports"
      ? "🩺 <b>تاپیک گزارشات و باگ‌های ربات متصل شد</b>\nخطاها و هشدارهای سیستم اینجا گزارش می‌شوند."
      : options.targetType === "channel"
        ? `📣 <b>تاپیک ارسال مستقیم به «${escapeHtml(groupName)}» فعال شد</b>\nهر پیام یا رسانه‌ای اینجا ارسال کنید مستقیم به کانال(های) انتخاب‌شده منتشر می‌شود.`
        : `🏷 <b>تاپیک دسته «${escapeHtml(groupName)}» فعال شد</b>\nهر پیام یا رسانه‌ای اینجا بفرستید به همه کانال‌های عضو این دسته ارسال می‌شود.`;

  await callTelegramApi("sendMessage", {
    chat_id: chatRes.result.id,
    message_thread_id: threadId,
    text: welcomeText,
    parse_mode: "HTML",
    disable_notification: true,
  }).catch(() => null);

  return { ok: true, binding, bindings: runtimeConfig.topicForumBindings };
}

export async function editForumTopicAndBinding(options: {
  bindingId: string;
  chatId: string;
  chatTitle?: string;
  threadId: number;
  topicTitle: string;
  targetType: ForumTopicTargetType;
  groupName?: string;
  targetChannelId?: string;
  targetChannelIds?: string[];
  renameInTelegram?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  warning?: string;
  binding?: ForumTopicBinding;
  bindings: ForumTopicBinding[];
}> {
  const cleanChatId = options.chatId.trim();
  const threadId = Number.isFinite(options.threadId)
    ? Math.max(0, Math.floor(Number(options.threadId)))
    : 0;
  let groupName = normalizeTopicGroupName(options.groupName || "");

  const channelIdsSet: string[] = [];
  if (Array.isArray(options.targetChannelIds)) {
    for (const cidVal of options.targetChannelIds) {
      if (typeof cidVal === "string" && cidVal.trim()) {
        const clean = cidVal.trim().slice(0, 128);
        if (!channelIdsSet.includes(clean)) channelIdsSet.push(clean);
      }
    }
  }
  if (options.targetChannelId?.trim()) {
    const clean = options.targetChannelId.trim().slice(0, 128);
    if (!channelIdsSet.includes(clean)) channelIdsSet.unshift(clean);
  }

  let targetChannelIds: string[] | undefined =
    channelIdsSet.length > 0 ? channelIdsSet.slice(0, 30) : undefined;
  let targetChannelId: string | undefined = targetChannelIds?.[0];

  if (options.targetType === "reports") {
    groupName = "گزارشات ربات";
    targetChannelId = undefined;
    targetChannelIds = undefined;
  } else if (options.targetType === "channel") {
    const matched = runtimeConfig.channels.filter((c) => channelIdsSet.includes(c.id));
    if (matched.length === 0 && !targetChannelIds?.length && !groupName) {
      return {
        ok: false,
        error: "حداقل یک کانال مقصد باید انتخاب شود.",
        bindings: getForumTopicBindings(),
      };
    }
    if (matched.length > 0) {
      targetChannelIds = matched.map((c) => c.id);
      targetChannelId = matched[0].id;
      groupName =
        matched.length === 1
          ? matched[0].name.slice(0, 40)
          : `${matched[0].name.slice(0, 22)} +${matched.length - 1}`.slice(0, 40);
    } else if (!groupName) {
      groupName = "کانال مستقیم";
    }
  } else {
    targetChannelId = undefined;
    targetChannelIds = undefined;
    if (!groupName) {
      return {
        ok: false,
        error: "نام دسته موضوعی را وارد کنید.",
        bindings: getForumTopicBindings(),
      };
    }
  }

  const current = getForumTopicBindings();
  const previous = current.find((b) => b.id === options.bindingId.trim());
  const cleanTopicTitle = (options.topicTitle.trim() || `تاپیک #${threadId}`).slice(0, 80);
  let warning: string | undefined;

  if (
    options.renameInTelegram &&
    threadId > 0 &&
    settings.telegramBotToken.trim() &&
    (!previous || previous.topicTitle !== cleanTopicTitle)
  ) {
    const editRes = await callTelegramApi("editForumTopic", {
      chat_id: cleanChatId,
      message_thread_id: threadId,
      name: cleanTopicTitle.slice(0, 128),
    });
    if (!editRes.ok && !/topic_not_modified/i.test(editRes.description || "")) {
      warning = `نام داخل تلگرام تغییر نکرد: ${editRes.description || "خطای دسترسی Manage Topics"}`;
    }
  }

  const updated: ForumTopicBinding = {
    id: options.bindingId.trim() || `ft-${Date.now().toString(36)}`,
    chatId: cleanChatId,
    chatTitle: (options.chatTitle?.trim() || cleanChatId).slice(0, 100),
    threadId,
    topicTitle: cleanTopicTitle,
    groupName,
    targetType: options.targetType,
    ...(targetChannelId ? { targetChannelId } : {}),
    ...(targetChannelIds && targetChannelIds.length > 0 ? { targetChannelIds } : {}),
  };

  const exists = current.some((b) => b.id === updated.id);
  const withoutCollision = current.filter(
    (b) =>
      b.id === updated.id ||
      !(String(b.chatId).trim() === cleanChatId && Number(b.threadId || 0) === threadId)
  );
  const nextList = exists
    ? withoutCollision.map((b) => (b.id === updated.id ? updated : b))
    : [...withoutCollision, updated];

  runtimeConfig.topicForumBindings = sanitizeForumBindings(nextList);
  persistRuntimeConfig();

  void notifyReportsTopics({
    category: "forum",
    level: warning ? "warn" : "info",
    title: "ویرایش اتصال تاپیک گروه",
    detail: `${updated.topicTitle} (#${updated.threadId}) -> ${updated.targetType === "reports" ? "گزارشات ربات" : updated.groupName}`,
  });

  return { ok: true, warning, binding: updated, bindings: runtimeConfig.topicForumBindings };
}

export async function ensureForumTopicForChannel(options: {
  channelId: string;
  channelName: string;
  channelChatId?: string;
  forumChatIds?: string[];
}): Promise<{
  ok: boolean;
  createdCount: number;
  skippedCount: number;
  createdBindings: ForumTopicBinding[];
  warnings: string[];
  bindings: ForumTopicBinding[];
}> {
  const cleanChannelId = options.channelId.trim();
  const cleanName = options.channelName.trim() || options.channelChatId?.trim() || "کانال جدید";
  const cleanChannelChatId = (options.channelChatId || "").trim();

  const existingBindings = getForumTopicBindings();
  const uniqueForumChatIds: string[] = [];
  for (const rawCid of options.forumChatIds ?? []) {
    const clean = String(rawCid || "").trim();
    if (clean && !uniqueForumChatIds.includes(clean)) uniqueForumChatIds.push(clean);
  }
  for (const b of existingBindings) {
    const clean = String(b.chatId || "").trim();
    if (clean && !uniqueForumChatIds.includes(clean)) uniqueForumChatIds.push(clean);
  }

  if (uniqueForumChatIds.length === 0 || !settings.telegramBotToken.trim()) {
    return {
      ok: true,
      createdCount: 0,
      skippedCount: 0,
      createdBindings: [],
      warnings: [],
      bindings: existingBindings,
    };
  }

  let nextBindings = [...existingBindings];
  let createdCount = 0;
  let skippedCount = 0;
  const createdBindings: ForumTopicBinding[] = [];
  const warnings: string[] = [];

  for (const forumChatId of uniqueForumChatIds) {
    const already = nextBindings.find(
      (b) =>
        String(b.chatId).trim() === forumChatId &&
        (b.targetType || "group") === "channel" &&
        (b.targetChannelId === cleanChannelId || (b.targetChannelIds ?? []).includes(cleanChannelId))
    );
    if (already) {
      skippedCount += 1;
      continue;
    }

    const chatRes = await callTelegramApi<{
      id: number;
      title?: string;
      is_forum?: boolean;
    }>("getChat", { chat_id: forumChatId });

    if (!chatRes.ok || !chatRes.result) {
      warnings.push(`گروه ${forumChatId}: ${chatRes.description || "دسترسی به گروه ممکن نشد."}`);
      continue;
    }
    if (!chatRes.result.is_forum) {
      warnings.push(`گروه ${chatRes.result.title || forumChatId}: Topics در تلگرام روشن نیست.`);
      continue;
    }

    const topicTitle = `📣 ${cleanName.slice(0, 56)}`;
    const createRes = await callTelegramApi<{ message_thread_id: number; name?: string }>(
      "createForumTopic",
      {
        chat_id: chatRes.result.id,
        name: topicTitle.slice(0, 128),
        icon_color: TOPIC_COLORS[nextBindings.length % TOPIC_COLORS.length],
      }
    );

    if (!createRes.ok || !createRes.result?.message_thread_id) {
      const errDesc = createRes.description || "ساخت تاپیک ناموفق بود";
      warnings.push(`گروه ${chatRes.result.title || forumChatId}: ${errDesc}`);
      void notifyReportsTopics({
        category: "forum",
        level: "warn",
        title: "عدم موفقیت ساخت خودکار تاپیک برای کانال جدید",
        detail: `کانال «${cleanName}» در گروه ${chatRes.result.title || forumChatId}: ${errDesc}`,
      });
      continue;
    }

    const resolvedForumChatId = String(chatRes.result.id);
    const resolvedForumTitle = (chatRes.result.title || resolvedForumChatId).slice(0, 100);
    const threadId = createRes.result.message_thread_id;

    const binding: ForumTopicBinding = {
      id: `ft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      chatId: resolvedForumChatId,
      chatTitle: resolvedForumTitle,
      threadId,
      topicTitle: (createRes.result.name || topicTitle).slice(0, 80),
      groupName: cleanName.slice(0, 40),
      targetType: "channel",
      targetChannelId: cleanChannelId,
      targetChannelIds: [cleanChannelId],
    };

    nextBindings = nextBindings.filter(
      (b) => !(String(b.chatId) === resolvedForumChatId && Number(b.threadId || 0) === threadId)
    );
    nextBindings.push(binding);
    createdBindings.push(binding);
    createdCount += 1;

    await callTelegramApi("sendMessage", {
      chat_id: chatRes.result.id,
      message_thread_id: threadId,
      text: `📣 <b>تاپیک ارسال مستقیم به کانال «${escapeHtml(cleanName)}» خودکار ساخته شد</b>${
        cleanChannelChatId ? ` (<code>${escapeHtml(cleanChannelChatId)}</code>)` : ""
      }\n\nهر متن، عکس یا ویدیویی داخل این تاپیک بفرستید، مستقیم به همین کانال منتشر می‌شود.`,
      parse_mode: "HTML",
      disable_notification: true,
    }).catch(() => null);
  }

  if (createdCount > 0) {
    runtimeConfig.topicForumBindings = sanitizeForumBindings(nextBindings);
    persistRuntimeConfig();
    void notifyReportsTopics({
      category: "forum",
      level: "info",
      title: "ساخت خودکار تاپیک اختصاصی کانال جدید",
      detail: `کانال «${cleanName}» | ${createdCount} تاپیک در گروه(های) متصل ایجاد و متصل شد.`,
      bypassCooldown: true,
    });
  }

  return {
    ok: warnings.length === 0 || createdCount > 0,
    createdCount,
    skippedCount,
    createdBindings,
    warnings,
    bindings: getForumTopicBindings(),
  };
}

// ---------------------------------------------------------------------------
// Persistent Delayed, Scheduled & Recurring Post Scheduler
// ---------------------------------------------------------------------------
interface ScheduledJobRecord extends ScheduledPublishJobSummary {
  telegramChatId?: number;
}

function loadScheduledJobsFromDisk(): ScheduledJobRecord[] {
  try {
    if (fs.existsSync(SCHEDULER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SCHEDULER_FILE, "utf8"));
      if (Array.isArray(parsed)) {
        return parsed.filter((j) => j && typeof j.id === "string" && typeof j.nextRunAt === "string");
      }
    }
  } catch (err) {
    console.warn("[dastyar] Failed to load scheduled jobs:", err);
  }
  return [];
}

let scheduledJobs: ScheduledJobRecord[] = loadScheduledJobsFromDisk();

function persistScheduledJobs(): void {
  try {
    fs.mkdirSync(path.dirname(SCHEDULER_FILE), { recursive: true });
    const tmp = `${SCHEDULER_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(scheduledJobs), "utf8");
    fs.renameSync(tmp, SCHEDULER_FILE);
  } catch (err) {
    console.warn("[dastyar] Failed to persist scheduled jobs:", err);
  }
}

export function listScheduledJobs(filter?: {
  ownerUid?: string;
  isAdmin?: boolean;
}): ScheduledPublishJobSummary[] {
  const list =
    filter && !filter.isAdmin && filter.ownerUid
      ? scheduledJobs.filter((j) => j.ownerUid === filter.ownerUid)
      : scheduledJobs;
  return [...list]
    .sort((a, b) => Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt))
    .map(({ telegramChatId: _omit, ...rest }) => rest);
}

export function getScheduledJobById(id: string): ScheduledJobRecord | null {
  return scheduledJobs.find((j) => j.id === id) ?? null;
}

export function createScheduledJob(input: {
  workspaceId: string;
  ownerUid: string;
  channelIds: string[];
  rawText: string;
  mediaType?: "photo" | "video" | "document";
  mediaUrl?: string;
  boldFirstLine?: boolean;
  kind: ScheduleKind;
  delayMinutes?: number;
  runAt?: string;
  repeatIntervalMinutes?: number;
  repeatUnit?: RepeatScheduleUnit;
  repeatEvery?: number;
  scheduledTime?: string;
  scheduledWeekday?: number;
  timezoneOffsetMinutes?: number;
  maxRuns?: number | null;
  telegramChatId?: number;
}): { ok: boolean; job?: ScheduledPublishJobSummary; error?: string } {
  const targetIds = input.channelIds.filter(Boolean);
  const resolvedChannels =
    targetIds.length > 0
      ? runtimeConfig.channels.filter((c) => targetIds.includes(c.id))
      : runtimeConfig.channels.filter((c) => c.isDefault);
  const finalChannels =
    resolvedChannels.length > 0 ? resolvedChannels : runtimeConfig.channels.slice(0, 1);

  if (finalChannels.length === 0) {
    return { ok: false, error: "هیچ کانالی برای زمان‌بندی وجود ندارد." };
  }
  if (!input.rawText.trim() && !input.mediaUrl?.trim()) {
    return { ok: false, error: "متن پیام یا رسانه باید وارد شود." };
  }
  let normalizedMediaUrl = input.mediaUrl?.trim() || undefined;
  if (
    normalizedMediaUrl &&
    safeExternalUrl(normalizedMediaUrl) === null &&
    !normalizedMediaUrl.startsWith("data:") &&
    !isStoredMediaPath(normalizedMediaUrl)
  ) {
    return { ok: false, error: "نشانی رسانه معتبر نیست." };
  }
  if (normalizedMediaUrl && normalizedMediaUrl.startsWith("data:")) {
    const decoded = decodeDataUrlBuffer(normalizedMediaUrl);
    if (!decoded) {
      return { ok: false, error: "فرمت فایل رسانه معتبر نیست." };
    }
    normalizedMediaUrl = savePostMediaBuffer(decoded);
  }

  let nextRunMs = Date.now() + 60_000;
  let delayMinutes: number | undefined;
  let repeatIntervalMinutes: number | undefined;
  let repeatUnit: RepeatScheduleUnit | undefined;
  let repeatEvery: number | undefined;
  let scheduledTime: string | undefined;
  let scheduledWeekday: number | undefined;
  let timezoneOffsetMinutes: number | undefined;

  if (input.kind === "delay") {
    delayMinutes = Math.max(1, Math.min(43_200, Math.round(input.delayMinutes ?? 10)));
    nextRunMs = Date.now() + delayMinutes * 60_000;
  } else if (input.kind === "once") {
    const parsed = input.runAt ? Date.parse(input.runAt) : NaN;
    if (!Number.isFinite(parsed) || parsed <= Date.now() - 30_000) {
      return { ok: false, error: "زمان ارسال مشخص‌شده باید در آینده باشد." };
    }
    nextRunMs = parsed;
  } else {
    repeatUnit =
      input.repeatUnit === "hours" ||
      input.repeatUnit === "days" ||
      input.repeatUnit === "weeks" ||
      input.repeatUnit === "daily_time" ||
      input.repeatUnit === "weekly_time" ||
      input.repeatUnit === "minutes"
        ? input.repeatUnit
        : "minutes";

    const fallbackInterval = Math.max(
      1,
      Math.min(525_600, Math.round(input.repeatIntervalMinutes ?? 60))
    );
    repeatEvery =
      typeof input.repeatEvery === "number" && Number.isFinite(input.repeatEvery) && input.repeatEvery >= 1
        ? Math.min(repeatUnit === "minutes" ? 43_200 : 365, Math.round(input.repeatEvery))
        : repeatUnit === "minutes"
          ? fallbackInterval
          : 1;

    if (repeatUnit === "minutes") {
      repeatIntervalMinutes = repeatEvery;
    } else if (repeatUnit === "hours") {
      repeatIntervalMinutes = repeatEvery * 60;
    } else if (repeatUnit === "days") {
      repeatIntervalMinutes = repeatEvery * 1440;
    } else if (repeatUnit === "weeks") {
      repeatIntervalMinutes = repeatEvery * 10_080;
    } else if (repeatUnit === "daily_time") {
      repeatIntervalMinutes = 1440;
    } else {
      repeatIntervalMinutes = 10_080;
    }

    const hasClockInput =
      typeof input.scheduledTime === "string" && /^\d{1,2}:\d{1,2}$/.test(input.scheduledTime.trim());
    if (
      repeatUnit === "daily_time" ||
      repeatUnit === "weekly_time" ||
      ((repeatUnit === "days" || repeatUnit === "weeks") && hasClockInput)
    ) {
      const parsedClock = parseClockTime(input.scheduledTime || "09:00");
      scheduledTime = parsedClock
        ? `${String(parsedClock.hour).padStart(2, "0")}:${String(parsedClock.minute).padStart(2, "0")}`
        : "09:00";
    }
    if (repeatUnit === "weekly_time") {
      const wd = Number(input.scheduledWeekday);
      scheduledWeekday = Number.isInteger(wd) && wd >= 0 && wd <= 6 ? wd : 6;
    }
    timezoneOffsetMinutes =
      typeof input.timezoneOffsetMinutes === "number" &&
      Number.isFinite(input.timezoneOffsetMinutes) &&
      Math.abs(input.timezoneOffsetMinutes) <= 840
        ? Math.round(input.timezoneOffsetMinutes)
        : 210;

    if (
      repeatUnit === "minutes" &&
      typeof input.delayMinutes === "number" &&
      input.delayMinutes > 0
    ) {
      nextRunMs = Date.now() + Math.min(43_200, Math.round(input.delayMinutes)) * 60_000;
    } else {
      nextRunMs = computeNextRecurringRunMs({
        repeatUnit,
        repeatEvery,
        repeatIntervalMinutes,
        scheduledTime,
        scheduledWeekday,
        timezoneOffsetMinutes,
        fromMs: Date.now(),
      });
    }
  }

  const job: ScheduledJobRecord = {
    id: `sch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    workspaceId: input.workspaceId || "default",
    ownerUid: input.ownerUid,
    channelIds: finalChannels.map((c) => c.id),
    channelNames: finalChannels.map((c) => c.name),
    rawText: input.rawText.trim().slice(0, 4096),
    mediaType: input.mediaType,
    mediaUrl: normalizedMediaUrl,
    boldFirstLine: input.boldFirstLine,
    kind: input.kind,
    delayMinutes,
    repeatIntervalMinutes,
    repeatUnit,
    repeatEvery,
    scheduledTime,
    scheduledWeekday,
    timezoneOffsetMinutes,
    nextRunAt: new Date(nextRunMs).toISOString(),
    lastRunAt: null,
    runCount: 0,
    maxRuns:
      typeof input.maxRuns === "number" && input.maxRuns > 0
        ? Math.min(500, Math.round(input.maxRuns))
        : null,
    paused: false,
    lastStatus: "در صف انتظار",
    createdAt: new Date().toISOString(),
    telegramChatId: input.telegramChatId,
  };

  scheduledJobs.unshift(job);
  if (scheduledJobs.length > 120) {
    scheduledJobs.length = 120;
  }
  persistScheduledJobs();
  void notifyReportsTopics({
    category: "scheduler",
    level: "info",
    title: "ثبت پیام در صف زمان‌بندی",
    detail: `${job.kind === "recurring" ? "تکرارشونده" : "زمان‌دار"} برای ${job.channelNames.join("، ")} | موعد: ${job.nextRunAt}`,
  });
  const { telegramChatId: _omit, ...summary } = job;
  return { ok: true, job: summary };
}

export function toggleScheduledJob(id: string, paused?: boolean): ScheduledPublishJobSummary | null {
  const job = scheduledJobs.find((j) => j.id === id);
  if (!job) return null;
  job.paused = typeof paused === "boolean" ? paused : !job.paused;
  if (!job.paused && Date.parse(job.nextRunAt) < Date.now() && (job.repeatIntervalMinutes || job.repeatUnit)) {
    job.nextRunAt =
      job.repeatUnit === "daily_time" ||
      job.repeatUnit === "weekly_time" ||
      ((job.repeatUnit === "days" || job.repeatUnit === "weeks") && job.scheduledTime)
        ? new Date(computeNextRecurringRunMs({ ...job, fromMs: Date.now() })).toISOString()
        : new Date(Date.now() + 30_000).toISOString();
  }
  persistScheduledJobs();
  const { telegramChatId: _omit, ...summary } = job;
  return summary;
}

export function deleteScheduledJob(id: string): boolean {
  const before = scheduledJobs.length;
  scheduledJobs = scheduledJobs.filter((j) => j.id !== id);
  if (scheduledJobs.length !== before) {
    persistScheduledJobs();
    return true;
  }
  return false;
}

async function executeScheduledJob(job: ScheduledJobRecord): Promise<void> {
  const targets = runtimeConfig.channels.filter((c) => job.channelIds.includes(c.id));
  if (targets.length === 0) {
    job.lastStatus = "خطا: کانال مقصد یافت نشد";
    job.paused = true;
    persistScheduledJobs();
    await notifyReportsTopics({
      category: "scheduler",
      title: "حذف یا نبود کانال مقصد در صف زمان‌بندی",
      detail: `کار ${job.id}: کانال‌ها (${job.channelNames.join("، ")}) یافت نشدند.`,
    });
    return;
  }

  let resolvedInput: MediaBufferInput | null = null;
  if (job.mediaType && job.mediaUrl) {
    resolvedInput = await resolvePostMediaFromRef(job.mediaUrl);
  }

  let okCount = 0;
  const lines: string[] = [];
  for (const ch of targets) {
    let mediaBuffer: MediaBufferAttachment | undefined;
    if (resolvedInput && job.mediaType && (job.mediaType === "photo" || job.mediaType === "video")) {
      if (ch.watermark?.enabled) {
        const wmRes = await applyChannelWatermarkToMedia({
          input: resolvedInput,
          mediaKind: job.mediaType,
          watermark: ch.watermark,
          seed: Date.now(),
        });
        mediaBuffer = {
          buffer: wmRes.buffer,
          filename: `dastyar-${job.mediaType}.${wmRes.ext}`,
          mime: wmRes.mime,
        };
      } else {
        mediaBuffer = {
          buffer: resolvedInput.buffer,
          filename: `dastyar-${job.mediaType}.${resolvedInput.ext}`,
          mime: resolvedInput.mime,
        };
      }
    }

    const syntheticMedia: InboundMedia | undefined =
      job.mediaType && job.mediaUrl
        ? { kind: job.mediaType, fileId: job.mediaUrl }
        : undefined;

    const line = await publishPostToChannel(
      ch,
      job.rawText,
      "web",
      syntheticMedia,
      mediaBuffer,
      job.mediaUrl,
      job.boldFirstLine
    );
    lines.push(line);
    if (line.startsWith("✅")) okCount += 1;
  }

  job.lastRunAt = new Date().toISOString();
  job.runCount += 1;
  job.lastStatus = `${okCount}/${targets.length} کانال منتشر شد`;

  if (job.kind === "recurring" && (job.repeatIntervalMinutes || job.repeatUnit)) {
    if (job.maxRuns && job.runCount >= job.maxRuns) {
      job.paused = true;
      job.lastStatus += " (تکمیل شد)";
    } else {
      job.nextRunAt = new Date(computeNextRecurringRunMs({ ...job, fromMs: Date.now() })).toISOString();
    }
  } else {
    job.paused = true;
    job.lastStatus += " (اجرا شد)";
  }
  persistScheduledJobs();

  void notifyReportsTopics({
    category: "scheduler",
    level: okCount === targets.length ? "info" : "warn",
    title: "اجرای صف زمان‌بندی",
    detail: `کار ${job.id} (${okCount}/${targets.length} کانال موفق) -> ${job.channelNames.join("، ")}`,
  });

  if (job.telegramChatId) {
    await callTelegramApi("sendMessage", {
      chat_id: job.telegramChatId,
      text: `⏰ <b>گزارش اجرای صف زمان‌بندی:</b>\n\n${lines.join("\n")}`,
      parse_mode: "HTML",
    }).catch(() => null);
  }
}

export async function runScheduledJobNow(id: string): Promise<ScheduledPublishJobSummary | null> {
  const job = scheduledJobs.find((j) => j.id === id);
  if (!job) return null;
  await executeScheduledJob(job);
  const { telegramChatId: _omit, ...summary } = job;
  return summary;
}

let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let schedulerTickBusy = false;

export function startSchedulerLoop(): void {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(async () => {
    if (schedulerTickBusy) return;
    schedulerTickBusy = true;
    try {
      const now = Date.now();
      const due = scheduledJobs.filter(
        (j) => !j.paused && Number.isFinite(Date.parse(j.nextRunAt)) && Date.parse(j.nextRunAt) <= now
      );
      for (const job of due) {
        await executeScheduledJob(job);
      }
    } catch (err) {
      console.error("[dastyar] Scheduler tick error:", err);
      await notifyReportsTopics({
        category: "scheduler",
        title: "خطا در اجرای صف زمان‌بندی",
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      schedulerTickBusy = false;
    }
  }, 15_000);
}

export function stopSchedulerLoop(): void {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
}

function isModuleEnabledForGate(gate: BotButtonItem["moduleGate"]): boolean {
  if (!gate) return true;
  if (gate in runtimeConfig.modules) {
    return runtimeConfig.modules[gate as DomesticMessengerKey | "transfer_bots"];
  }
  return true;
}

function buildInlineKeyboardFromButtons(buttons: BotButtonItem[]): OutboundInlineButton[][] {
  const rows: OutboundInlineButton[][] = [];
  const visible = buttons.filter(
    (b) => b.enabled && isModuleEnabledForGate(b.moduleGate)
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
    message_thread_id?: number;
    is_topic_message?: boolean;
    is_automatic_forward?: boolean;
    forum_topic_created?: { name?: string };
    reply_to_message?: {
      forum_topic_created?: { name?: string };
    };
    chat?: {
      id?: number;
      type?: string;
      title?: string;
      username?: string;
      is_forum?: boolean;
    };
    sender_chat?: {
      id?: number;
      type?: string;
      title?: string;
      username?: string;
    };
    from?: { id?: number; is_bot?: boolean; username?: string };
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
    from?: { id?: number; is_bot?: boolean; username?: string };
    message?: {
      chat?: { id?: number; type?: string; title?: string };
      message_thread_id?: number;
      reply_to_message?: { forum_topic_created?: { name?: string } };
    };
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
  const socialMods = runtimeConfig.socialModules ?? createDefaultStudioConfig().socialModules!;
  const activeSocials = SOCIAL_PLATFORMS.filter(
    (k) => socialMods[k] && ch.socialRelays?.[k]?.enabled && ch.socialRelays[k].target.trim()
  );
  const socialText =
    activeSocials.length > 0
      ? activeSocials.map((k) => `${SOCIAL_GUIDE_MAP[k].emoji} ${SOCIAL_GUIDE_MAP[k].nameFa}`).join("، ")
      : "غیرفعال";
  const wmModeLabel = ch.watermark.mode === "image" ? "تصویری (PNG)" : "متنی";
  const wmSize = ch.watermark.size ?? 100;
  const sigPosLabel = SIGNATURE_POSITION_LABELS[ch.signaturePosition || "end"];
  const mediaPosLabel = MEDIA_POSITION_LABELS[ch.mediaPosition || "top"];
  const groups = normalizeTopicGroupList(ch.topicGroups);
  const keywords = normalizeRoutingKeywordList(ch.routingKeywords);
  return [
    `📡 <b>${escapeHtml(ch.name)}</b> (<code>${escapeHtml(ch.chatId)}</code>)`,
    `⭐ کانال پیش‌فرض: <b>${ch.isDefault ? "بله" : "خیر"}</b>`,
    `📰 تیتر بولد خودکار خط اول: <b>${ch.boldFirstLine !== false ? "فعال" : "خاموش"}</b>`,
    `🏷 گروه‌های موضوعی: <b>${escapeHtml(groups.join("، ") || "بدون گروه")}</b>`,
    `🔑 کلیدواژه‌های خودکار: <b>${escapeHtml(keywords.slice(0, 6).join("، ") || "تنظیم‌نشده")}</b>`,
    `⏱ صف انتشار: <b>${QUEUE_MODE_LABELS[ch.queueMode]}</b>`,
    `🔤 فونت: <b>${CHANNEL_FONT_LABELS[ch.fontPreset || "default"]}</b>`,
    `✍️ امضا: <b>${ch.useDefaultSignature ? "امضای پیش‌فرض فضای کاری" : ch.signature.trim() ? "اختصاصی" : "بدون امضا"}</b> (${sigPosLabel})`,
    `🖼 جایگاه عکس/رسانه: <b>${mediaPosLabel}</b>`,
    `🏷 واترمارک: <b>${ch.watermark.enabled ? `فعال · ${wmModeLabel} (${WATERMARK_POSITION_LABELS[ch.watermark.position]} · ${wmSize}%)` : "خاموش"}</b>`,
    `🔇 ارسال بی‌صدا: <b>${ch.silentMode ? "فعال" : "خاموش"}</b> · 🔗 پیش‌نمایش لینک: <b>${ch.disableWebPagePreview ? "خاموش" : "فعال"}</b>`,
    `🌐 پیام‌رسان‌های داخلی: ${relayText}`,
    `📱 شبکه‌های اجتماعی: ${socialText}`,
  ].join("\n");
}

function getAllKnownGroupNamesForChannel(ch: ChannelConfig): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (name: string) => {
    const clean = normalizeTopicGroupName(name);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  const workspacePresets = Array.isArray(runtimeConfig.topicCategories)
    ? normalizeTopicCategoryRegistry(runtimeConfig.topicCategories)
    : [...DEFAULT_TOPIC_GROUP_PRESETS];
  for (const preset of workspacePresets) push(preset);
  for (const g of collectChannelGroups(runtimeConfig.channels)) push(g.name);
  for (const g of normalizeTopicGroupList(ch.topicGroups)) push(g);
  return out.slice(0, 30);
}

async function sendChannelGroupsMenu(chatId: number, ch: ChannelConfig): Promise<void> {
  const currentGroups = normalizeTopicGroupList(ch.topicGroups);
  const currentSet = new Set(currentGroups.map((g) => g.toLowerCase()));
  const keywords = normalizeRoutingKeywordList(ch.routingKeywords);
  const knownGroups = getAllKnownGroupNamesForChannel(ch);

  const rows: OutboundInlineButton[][] = [];
  for (let i = 0; i < knownGroups.length; i += 2) {
    const pair = knownGroups.slice(i, i + 2);
    rows.push(
      pair.map((name, offset) => ({
        text: `${currentSet.has(name.toLowerCase()) ? "✅ " : "⬜ "}${name}`,
        callback_data: `chgrp:tog:${i + offset}`,
      }))
    );
  }
  rows.push([
    { text: "➕ افزودن نام گروه دلخواه", callback_data: "chgrp:custom" },
    { text: "🔑 کلیدواژه‌های خودکار", callback_data: "chgrp:keywords" },
  ]);
  rows.push([{ text: "🔙 بازگشت به کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: [
      `🏷 <b>گروه‌ها و هدایت موضوعی — ${escapeHtml(ch.name)}</b>`,
      "",
      `• گروه‌های فعال این کانال: <b>${escapeHtml(currentGroups.join("، ") || "هنوز انتخاب نشده")}</b>`,
      `• کلیدواژه‌های تشخیص خودکار: <b>${escapeHtml(keywords.join("، ") || "تنظیم‌نشده")}</b>`,
      "",
      "روی نام هر گروه بزنید تا این کانال به آن دسته اضافه یا از آن حذف شود (مثلاً کانال‌های ۱ تا ۳ در «سیاسی» و ۴ تا ۶ در «ورزشی»):",
    ].join("\n"),
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendRoutingModeMenu(chatId: number, session: TelegramUserSession): Promise<void> {
  const mode: TopicRoutingMode = session.routingMode || "defaults";
  const groups = collectChannelGroups(runtimeConfig.channels);
  const bindingsCount = getForumTopicBindings().length;

  const rows: OutboundInlineButton[][] = [
    [
      {
        text: `${mode === "defaults" ? "✅ " : ""}⭐ فقط پیش‌فرض‌ها`,
        callback_data: "rt:mode:defaults",
      },
      {
        text: `${mode === "ask" ? "✅ " : ""}🎛 انتخاب با دکمه`,
        callback_data: "rt:mode:ask",
      },
    ],
    [
      {
        text: `${mode === "auto" ? "✅ " : ""}🤖 خودکار (#هشتگ/کلیدواژه)`,
        callback_data: "rt:mode:auto",
      },
    ],
  ];

  for (let i = 0; i < groups.length; i += 2) {
    const pair = groups.slice(i, i + 2);
    rows.push(
      pair.map((g, offset) => {
        const locked =
          mode === "group" &&
          session.activeGroupName?.toLowerCase() === g.name.toLowerCase();
        return {
          text: `${locked ? "🔒 " : "🏷 "}${g.name} (${g.count})`,
          callback_data: `rt:grp:${i + offset}`,
        };
      })
    );
  }

  rows.push([{ text: "🪄 ساخت خودکار همه تاپیک‌ها در گروه", callback_data: "rt:autosetup" }]);
  rows.push([{ text: `💬 تاپیک‌های گروه متصل (${bindingsCount})`, callback_data: "rt:topics" }]);
  rows.push([{ text: "📡 مدیریت گروه‌بندی کانال‌ها", callback_data: "menu:channels" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  const activeGroupLine =
    mode === "group" && session.activeGroupName
      ? `\n📌 گروه قفل‌شده فعلی: <b>${escapeHtml(session.activeGroupName)}</b>`
      : "";
  const groupSummary =
    groups.length > 0
      ? groups.map((g) => `• <b>${escapeHtml(g.name)}</b>: ${g.count} کانال`).join("\n")
      : "• هنوز گروهی روی کانال‌ها ثبت نشده است (از مدیریت کانال‌ها → گروه‌ها و کلیدواژه اضافه کنید).";

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: [
      "🎯 <b>مدیریت انتشار چندکاناله و هدایت موضوعی</b>",
      "",
      `• حالت فعلی در چت خصوصی: <b>${TOPIC_ROUTING_MODE_LABELS[mode]}</b>${activeGroupLine}`,
      "",
      "<b>گروه‌های تعریف‌شده:</b>",
      groupSummary,
      "",
      "<i>نکته سریع:</i> با زدن «🪄 ساخت خودکار همه تاپیک‌ها»، ربات تاپیک‌های دسته‌بندی (عمومی، سیاسی، ورزشی، اقتصادی، فناوری، فرهنگی، بین‌الملل)، تاپیک اختصاصی هر کانال و تاپیک گزارشات را در گروه موضوع‌دار شما می‌سازد.",
    ].join("\n"),
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendForumTopicsOverview(chatId: number, threadId?: number): Promise<void> {
  const bindings = getForumTopicBindings();
  const groups = collectChannelGroups(runtimeConfig.channels);

  const lines =
    bindings.length > 0
      ? bindings.map((b) => {
          if (b.targetType === "reports") {
            return `• <b>${escapeHtml(b.chatTitle)}</b> › تاپیک «<b>${escapeHtml(b.topicTitle)}</b>» ← 🩺 <b>گزارشات و خطاهای ربات</b>`;
          }
          if (b.targetType === "channel") {
            return `• <b>${escapeHtml(b.chatTitle)}</b> › تاپیک «<b>${escapeHtml(b.topicTitle)}</b>» ← 📣 کانال مستقیم <b>${escapeHtml(b.groupName)}</b>`;
          }
          const chCount = getChannelsForGroup(runtimeConfig.channels, b.groupName).length;
          return `• <b>${escapeHtml(b.chatTitle)}</b> › تاپیک «<b>${escapeHtml(b.topicTitle)}</b>» ← دسته <b>${escapeHtml(b.groupName)}</b> (${chCount} کانال)`;
        })
      : ["هنوز هیچ تاپیک گروه تلگرامی متصل نشده است."];

  const rows: OutboundInlineButton[][] = [];
  if (!threadId) {
    rows.push([{ text: "🪄 ساخت خودکار همه تاپیک‌ها در گروه", callback_data: "rt:autosetup" }]);
    for (const b of bindings.slice(0, 8)) {
      rows.push([
        {
          text: `🗑 قطع اتصال «${b.topicTitle}»`,
          callback_data: `rt:unbind:${b.id.slice(0, 44)}`,
        },
      ]);
    }
    rows.push([{ text: "🎯 بازگشت به هدایت موضوعی", callback_data: "menu:routing" }]);
    rows.push([{ text: "🔙 منوی اصلی", callback_data: "menu:home" }]);
  }

  const availableGroupsText =
    groups.length > 0
      ? groups.map((g) => `<code>${escapeHtml(g.name)}</code>`).join("، ")
      : "<code>سیاسی</code>، <code>ورزشی</code>";

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    message_thread_id: threadId && threadId > 0 ? threadId : undefined,
    text: [
      "💬 <b>اتصال گروه تلگرام با موضوعات (Forum Topics)</b>",
      "",
      ...lines.slice(0, 20),
      ...(lines.length > 20 ? [`... و ${lines.length - 20} تاپیک دیگر (مشاهده کامل در پنل وب)`] : []),
      "",
      "<b>روش خودکار ۳ مرحله‌ای:</b>",
      "۱. یک گروه تلگرام بسازید و در تنظیمات گروه گزینه <b>موضوعات (Topics)</b> را روشن (ON) کنید.",
      `۲. ربات <code>@${escapeHtml(runtimeConfig.botUsername)}</code> را با دسترسی <b>Manage Topics</b> ادمین کنید.`,
      "۳. داخل همان گروه دستور <code>/setupgroup</code> را بفرستید (یا در چت خصوصی دکمه ساخت خودکار را بزنید) تا ربات همه تاپیک‌های موضوعی، تک‌کاناله و گزارشات را بسازد و متصل کند.",
      "",
      `دسته‌های پیشنهادی فعلی: ${availableGroupsText}`,
    ].join("\n"),
    parse_mode: "HTML",
    reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
  });
}

async function sendBotDiagnosticsStatus(chatId: number, threadId?: number): Promise<void> {
  const polling = getPollingStatus();
  const bindings = getForumTopicBindings();
  const activeJobs = scheduledJobs.filter((j) => !j.paused).length;
  const relaysReady = DOMESTIC_MESSENGERS.filter((k) => getRelayTokenConfigured(k)).length;
  const socialsReady = SOCIAL_PLATFORMS.filter((k) => getSocialTokenConfigured(k)).length;
  const lastErrors = runtimePublications.filter((p) => p.status === "FAILED").slice(0, 3);

  const errLines =
    lastErrors.length > 0
      ? lastErrors.map((e) => `  ↳ ❌ <b>${escapeHtml(e.channelName)}</b>: ${escapeHtml(e.errorMessage.slice(0, 90))}`).join("\n")
      : "  ↳ ✅ هیچ خطای اخیری ثبت نشده است.";

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    message_thread_id: threadId && threadId > 0 ? threadId : undefined,
    text: [
      `🩺 <b>وضعیت سلامت ${escapeHtml(runtimeConfig.botName)}</b>`,
      "",
      `• دریافت پیام (Polling): <b>${polling.running ? "🟢 فعال" : "🟡 متوقف"}</b> (پردازش: ${polling.processedCount})`,
      ...(polling.lastError ? [`• آخرین خطای Polling: <code>${escapeHtml(polling.lastError.slice(0, 120))}</code>`] : []),
      `• کانال‌های متصل: <b>${runtimeConfig.channels.length}</b> · تاپیک‌های گروه: <b>${bindings.length}</b>`,
      `• صف زمان‌بندی فعال: <b>${activeJobs}</b> کار`,
      `• درگاه‌های پیام‌رسان آماده: <b>${relaysReady}/5</b> · شبکه‌های اجتماعی آماده: <b>${socialsReady}/6</b>`,
      "",
      "<b>آخرین خطاهای ارسال:</b>",
      errLines,
    ].join("\n"),
    parse_mode: "HTML",
  });
}

function prunePendingPublishPicks(): void {
  const now = Date.now();
  for (const [k, v] of pendingPublishPicks) {
    if (now - v.createdAt > PENDING_PICK_TTL_MS) {
      pendingPublishPicks.delete(k);
    }
  }
  while (pendingPublishPicks.size > 60) {
    const oldest = pendingPublishPicks.keys().next().value;
    if (!oldest) break;
    pendingPublishPicks.delete(oldest);
  }
}

const unboundTopicPromptCooldowns = new Map<string, number>();

async function isAuthorizedGroupSender(
  chatId: number,
  userId: number,
  msg?: TelegramUpdate["message"]
): Promise<boolean> {
  if (userId > 0 && isAuthorizedTelegramAdmin(userId)) return true;

  // Anonymous group admin (GroupAnonymousBot: 1087968824) posting on behalf of this group
  if (msg?.sender_chat?.id && Number(msg.sender_chat.id) === Number(chatId)) {
    return true;
  }

  // Linked channel or registered workspace channel posting in the group
  if (msg?.sender_chat?.id) {
    const senderCid = String(msg.sender_chat.id).trim();
    const senderUser = (msg.sender_chat.username || "").trim().toLowerCase();
    const matchesChannel = runtimeConfig.channels.some((ch) => {
      const target = ch.chatId.trim().toLowerCase();
      return target === senderCid || (senderUser && target === `@${senderUser}`);
    });
    if (matchesChannel) return true;
  }

  if (!userId || userId === 1087968824 || userId === 136817688) {
    return false;
  }

  const res = await callTelegramApi<{ status?: string }>("getChatMember", {
    chat_id: chatId,
    user_id: userId,
  });
  if (!res.ok || !res.result?.status) {
    recordRuntimeEvent({
      telegramUserId: userId,
      username: String(userId),
      kind: "error",
      summary: `بررسی دسترسی ادمین در گروه (${chatId}): ${res.description || "ناموفق"}`,
    });
    return false;
  }
  return res.result.status === "administrator" || res.result.status === "creator";
}

function getKnownQuickBindGroups(): string[] {
  const knownGroups: string[] = [];
  const seen = new Set<string>();
  const pushGrp = (name: string) => {
    const clean = normalizeTopicGroupName(name);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    knownGroups.push(clean);
  };
  const workspacePresets = Array.isArray(runtimeConfig.topicCategories)
    ? normalizeTopicCategoryRegistry(runtimeConfig.topicCategories)
    : [...DEFAULT_TOPIC_GROUP_PRESETS];
  for (const g of collectChannelGroups(runtimeConfig.channels)) pushGrp(g.name);
  for (const preset of workspacePresets) pushGrp(preset);
  return knownGroups;
}

function buildQuickGroupBindKeyboard(threadId: number): OutboundInlineButton[][] {
  const knownGroups = getKnownQuickBindGroups();
  const rows: OutboundInlineButton[][] = [];
  const topGroups = knownGroups.slice(0, 6);
  for (let i = 0; i < topGroups.length; i += 2) {
    const pair = topGroups.slice(i, i + 2);
    rows.push(
      pair.map((grp, offset) => ({
        text: `🏷 دسته «${grp}»`,
        callback_data: `grpbnd:${threadId}:gi:${i + offset}`,
      }))
    );
  }
  const topChannels = runtimeConfig.channels.slice(0, 4);
  for (let i = 0; i < topChannels.length; i += 2) {
    const pair = topChannels.slice(i, i + 2);
    rows.push(
      pair.map((ch, offset) => ({
        text: `📣 کانال ${ch.name.slice(0, 18)}`,
        callback_data: `grpbnd:${threadId}:ci:${i + offset}`,
      }))
    );
  }
  rows.push([{ text: "🩺 گزارشات و باگ‌های ربات", callback_data: `grpbnd:${threadId}:rep` }]);
  return rows;
}

async function executePreviewAndPublishPipeline(options: {
  chatId: number;
  replyToMessageId: number;
  threadId?: number;
  rawText: string;
  inboundMedia?: InboundMedia;
  targets: ChannelConfig[];
  routingBadge?: string;
}): Promise<void> {
  const { chatId, replyToMessageId, threadId, rawText, inboundMedia, targets, routingBadge } = options;
  if (targets.length === 0) return;

  const msgSeed = replyToMessageId || Date.now();
  let downloadedPromise: Promise<MediaBufferInput | null> | null = null;
  const getDownloadedInbound = () => {
    if (!inboundMedia) return Promise.resolve(null);
    if (!downloadedPromise) {
      downloadedPromise = downloadTelegramFileBuffer(inboundMedia.fileId, inboundMedia.kind);
    }
    return downloadedPromise;
  };
  const wmCache = new Map<string, Promise<MediaBufferAttachment | undefined>>();

  // 1. Reply with transformed preview (and watermarked media)
  const previewChannel = targets[0];
  try {
    const previewFormatted = formatCaption({
      rawText,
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
        replyToMessageId,
        messageThreadId: threadId,
      });
    } else {
      const previewText =
        previewFormatted.output.trim() ||
        "⚠️ پس از اعمال قواعد پاکسازی و حذف عبارات، متنی برای نمایش باقی نماند.";
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: threadId && threadId > 0 ? threadId : undefined,
        text: previewText,
        parse_mode: "HTML",
        disable_web_page_preview: Boolean(previewChannel.disableWebPagePreview),
        reply_to_message_id: replyToMessageId,
        allow_sending_without_reply: true,
      });
    }
  } catch (err) {
    console.warn("[dastyar] Preview reply failed:", err);
  }

  // 2. Publish to every target channel independently (never abort remaining channels if one fails)
  const reportLines: string[] = [];
  for (const ch of targets) {
    try {
      const chWmBuffer = await prepareWatermarkedMediaForChannel({
        ch,
        inboundMedia,
        seed: msgSeed,
        downloadPromise: getDownloadedInbound,
        wmCache,
      });
      reportLines.push(await publishPostToChannel(ch, rawText, "telegram", inboundMedia, chWmBuffer));
    } catch (err) {
      const detail = err instanceof Error ? err.message : "خطای غیرمنتظره هنگام ارسال";
      reportLines.push(`❌ <b>${escapeHtml(ch.name)}</b>: ${escapeHtml(detail.slice(0, 140))}`);
    }
  }

  // 3. Report summary
  const hasAnyError = reportLines.some((l) => l.startsWith("❌") || l.startsWith("⚠️"));
  void notifyReportsTopics({
    category: hasAnyError ? "publish" : "activity",
    level: hasAnyError ? "warn" : "info",
    title: routingBadge ? `انتشار (${routingBadge})` : "انتشار پیام ربات",
    detail: `مقصد: ${targets.map((t) => t.name).join("، ")} (${targets.length} کانال)${hasAnyError ? " — دارای خطا یا هشدار در بخشی از ارسال" : ""}`,
  });

  const badgeLine = routingBadge
    ? `🎯 ${escapeHtml(routingBadge)}${targets.length > 1 ? ` · ${targets.length} کانال هم‌زمان` : ""}\n`
    : targets.length > 1
      ? `🎯 ارسال هم‌زمان به ${targets.length} کانال\n`
      : "";
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    message_thread_id: threadId && threadId > 0 ? threadId : undefined,
    text: `📤 <b>گزارش انتشار:</b>\n${badgeLine}\n${reportLines.join("\n")}`,
    parse_mode: "HTML",
    reply_to_message_id: replyToMessageId,
    allow_sending_without_reply: true,
    reply_markup:
      !threadId || threadId <= 0
        ? {
            inline_keyboard: [[{ text: "📊 مشاهده گزارش جامع", callback_data: "menu:reports" }]],
          }
        : undefined,
  });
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
    const groups = normalizeTopicGroupList(ch.topicGroups);
    const grpTag = groups.length > 0 ? ` · 🏷${groups[0]}` : "";
    const suffix = activeRelays > 0 ? ` · 🌐${activeRelays}` : "";
    return [
      {
        text: `${ch.isDefault ? "⭐ " : "📡 "}${ch.name} (${ch.chatId})${grpTag}${suffix}`,
        callback_data: `ch:open:${ch.id.slice(0, 48)}`,
      },
    ];
  });
  rows.push([{ text: "➕ افزودن کانال تلگرام جدید", callback_data: "ch:add" }]);
  rows.push([{ text: "🎯 گروه‌ها و هدایت موضوعی", callback_data: "menu:routing" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  const body =
    runtimeConfig.channels.length > 0
      ? `📡 <b>مدیریت کانال‌های متصل (${runtimeConfig.channels.length})</b>\nکانال مورد نظر را برای تنظیم گروه موضوعی، امضا، پاکسازی، واترمارک یا اتصال پیام‌رسان‌های داخلی انتخاب کنید:`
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
  rows.push([{ text: "🎯 حالت گروه‌ها و هدایت خودکار", callback_data: "menu:routing" }]);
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
  rows.push([{ text: "📱 شبکه‌های اجتماعی و ویدیو", callback_data: "soc:overview" }]);
  rows.push([{ text: "📡 اتصال پیام‌رسان به کانال‌ها", callback_data: "menu:channels" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `🌐 <b>پیام‌رسان‌های داخلی و وضعیت درگاه‌ها</b>\n\n${lines.join("\n")}\n\nبرای مشاهده مراحل گام‌به‌گام فعال‌سازی یا خاموش/روشن کردن هر پیام‌رسان، روی دکمه آن بزنید:`,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendChannelSocialListMenu(chatId: number, ch: ChannelConfig): Promise<void> {
  const socialMods = runtimeConfig.socialModules ?? createDefaultStudioConfig().socialModules!;
  const rows: OutboundInlineButton[][] = [];
  for (let i = 0; i < SOCIAL_PLATFORM_GUIDES.length; i += 2) {
    const pair = SOCIAL_PLATFORM_GUIDES.slice(i, i + 2);
    rows.push(
      pair.map((g) => {
        const rel = ch.socialRelays?.[g.key];
        const active = socialMods[g.key] && rel?.enabled && rel.target.trim();
        return {
          text: `${g.emoji} ${g.nameFa} ${active ? "✅" : "⬜"}`,
          callback_data: `chsoc:open:${g.key}`,
        };
      })
    );
  }
  rows.push([{ text: "📱 وضعیت کلی شبکه‌های اجتماعی", callback_data: "soc:overview" }]);
  rows.push([{ text: "🔙 بازگشت به تنظیمات کانال", callback_data: `ch:open:${ch.id.slice(0, 48)}` }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `📱 <b>اتصال «${escapeHtml(ch.name)}» به شبکه‌های اجتماعی و ویدیو</b>\nپلتفرم مورد نظر را انتخاب کنید تا شناسه مقصد و ارسال خودکار آن را تنظیم نمایید:`,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendChannelSocialDetail(
  chatId: number,
  ch: ChannelConfig,
  key: SocialPlatformKey
): Promise<void> {
  const g = SOCIAL_GUIDE_MAP[key];
  const tokenOk = getSocialTokenConfigured(key);
  const rel = ch.socialRelays?.[key] ?? { enabled: false, target: "" };
  const stepsText = g.steps.map((s, idx) => `${idx + 1}. ${escapeHtml(s)}`).join("\n");

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: [
      `${g.emoji} <b>اتصال «${escapeHtml(ch.name)}» به ${g.nameFa}</b>`,
      "",
      `🔌 درگاه سرور (${g.envName}): <b>${tokenOk ? "✅ متصل" : "⚠️ ثبت‌نشده (در پنل وب قابل ثبت)"}</b>`,
      `📡 وضعیت در این کانال: <b>${rel.enabled && rel.target ? "✅ فعال" : "⬜ غیرفعال"}</b>`,
      `🎯 شناسه مقصد: <code>${escapeHtml(rel.target || "تنظیم نشده")}</code>`,
      `📎 شرط رسانه: ${escapeHtml(g.mediaRequirementLabel)}`,
      "",
      "<b>مراحل اتصال:</b>",
      stepsText,
    ].join("\n"),
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: rel.enabled ? "⬜ غیرفعال‌کردن برای این کانال" : "✅ فعال‌کردن برای این کانال",
            callback_data: `chsoc:tog:${key}`,
          },
        ],
        [{ text: "✏️ ثبت / تغییر شناسه مقصد", callback_data: `chsoc:target:${key}` }],
        [{ text: "🧪 تست اتصال", callback_data: `chsoc:test:${key}` }],
        [{ text: "🔙 بازگشت به لیست شبکه‌ها", callback_data: "chcfg:social" }],
      ],
    },
  });
}

async function sendSocialOverview(chatId: number): Promise<void> {
  const socialMods = runtimeConfig.socialModules ?? createDefaultStudioConfig().socialModules!;
  const lines = SOCIAL_PLATFORM_GUIDES.map((g) => {
    const tokenOk = getSocialTokenConfigured(g.key);
    const modOn = socialMods[g.key];
    const st = !modOn
      ? "⬜ غیرفعال در پنل"
      : tokenOk
        ? "🟢 توکن ثبت‌شده"
        : "🟡 نیازمند توکن / Worker";
    return `${g.emoji} <b>${g.nameFa}</b> — ${st}`;
  });

  const rows: OutboundInlineButton[][] = [];
  for (let i = 0; i < SOCIAL_PLATFORM_GUIDES.length; i += 2) {
    const slice = SOCIAL_PLATFORM_GUIDES.slice(i, i + 2);
    rows.push(
      slice.map((g) => ({
        text: `${g.emoji} ${g.nameFa}`,
        callback_data: `soc:guide:${g.key}`,
      }))
    );
  }
  rows.push([{ text: "🌐 پیام‌رسان‌های داخلی", callback_data: "menu:messengers" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `📱 <b>شبکه‌های اجتماعی و پلتفرم‌های ویدیویی</b>\n\n${lines.join("\n")}\n\nبرای دیدن راهنمای اتصال، محدودیت‌های رسانه و روشن/خاموش کردن هر پلتفرم، دکمه آن را بزنید:`,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendSocialGuideMessage(
  chatId: number,
  key: SocialPlatformKey,
  canToggle: boolean
): Promise<void> {
  const g = SOCIAL_GUIDE_MAP[key];
  const socialMods = runtimeConfig.socialModules ?? createDefaultStudioConfig().socialModules!;
  const modOn = socialMods[key];
  const tokenOk = getSocialTokenConfigured(key);
  const steps = g.steps.map((s, i) => `${i + 1}. ${escapeHtml(s)}`).join("\n");

  const rows: OutboundInlineButton[][] = [];
  if (canToggle) {
    rows.push([
      {
        text: modOn ? `⬜ غیرفعال‌کردن ${g.nameFa}` : `✅ فعال‌کردن ${g.nameFa}`,
        callback_data: `soc:toggle:${key}`,
      },
    ]);
  }
  rows.push([{ text: "🔙 لیست شبکه‌های اجتماعی", callback_data: "soc:overview" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: [
      `${g.emoji} <b>راهنمای اتصال به ${g.nameFa}</b>`,
      "",
      `• پروتکل: <b>${escapeHtml(g.modeLabel)}</b>`,
      `• وضعیت ماژول: <b>${modOn ? "✅ فعال" : "⬜ غیرفعال"}</b>`,
      `• کلید سرور: <code>${g.envName}</code> (${tokenOk ? "✅ ثبت‌شده" : "⚠️ ثبت‌نشده"})`,
      `• شرط رسانه: ${escapeHtml(g.mediaRequirementLabel)}`,
      `• حداکثر طول کپشن: <b>${g.maxTextLength}</b> کاراکتر`,
      "",
      "<b>مراحل راه‌اندازی:</b>",
      steps,
    ].join("\n"),
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendSchedulerMenu(chatId: number): Promise<void> {
  const jobs = scheduledJobs.slice(0, 6);
  const lines =
    jobs.length > 0
      ? jobs.map((j) => {
          const nextStr = new Date(j.nextRunAt).toLocaleString("fa-IR", {
            hour: "2-digit",
            minute: "2-digit",
            month: "short",
            day: "numeric",
          });
          const modeLabel =
            j.kind === "recurring"
              ? `🔁 ${formatScheduleRecurrenceLabel(j)}`
              : `⏱ ${formatScheduleRecurrenceLabel(j)}`;
          return `${j.paused ? "⏸" : "▶️"} <b>${escapeHtml(j.channelNames.join("، "))}</b> (${escapeHtml(modeLabel)})\n   موعد: <b>${escapeHtml(nextStr)}</b> · اجرا: ${j.runCount} بار · <i>${escapeHtml(j.rawText.slice(0, 38))}</i>`;
        })
      : ["هنوز هیچ پیام زمان‌بندی‌شده‌ای در صف نیست."];

  const rows: OutboundInlineButton[][] = [
    [
      { text: "⏱ ثبت ارسال با تاخیر", callback_data: "sched:new_delay" },
      { text: "🔁 ثبت ارسال تکرارشونده", callback_data: "sched:new_repeat" },
    ],
  ];

  for (const j of jobs.slice(0, 4)) {
    rows.push([
      {
        text: `${j.paused ? "▶️ ادامه" : "⏸ توقف"} (${j.channelNames[0]?.slice(0, 12) || j.id})`,
        callback_data: `sched:tog:${j.id.slice(0, 44)}`,
      },
      { text: "🚀 اجرا الان", callback_data: `sched:run:${j.id.slice(0, 44)}` },
      { text: "🗑 حذف", callback_data: `sched:del:${j.id.slice(0, 44)}` },
    ]);
  }
  rows.push([{ text: "🔄 بروزرسانی لیست", callback_data: "sched:list" }]);
  rows.push([{ text: "🔙 بازگشت به منوی اصلی", callback_data: "menu:home" }]);

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: [
      "⏰ <b>مدیریت صف زمان‌بندی و ارسال تکرارشونده</b>",
      "",
      ...lines,
      "",
      "<b>دستورهای سریع:</b>",
      "• <code>/delay 30 | متن پیام</code> (ارسال ۳۰ دقیقه دیگر)",
      "• <code>/repeat 120 | متن پیام</code> (ارسال خودکار هر ۲ ساعت)",
    ].join("\n"),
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
  watermarkedBuffer?: MediaBufferAttachment,
  mediaUrl?: string,
  boldFirstLineOverride?: boolean
): Promise<string> {
  const hasMedia = Boolean(media);
  const formatted = formatCaption({
    rawText,
    channel: ch,
    defaultChannelSignature: runtimeConfig.defaultChannelSignature,
    messenger: "telegram",
    hasMedia,
    boldFirstLine: boldFirstLineOverride,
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
    const [domesticRelays, socialRelays] =
      rawText.trim() || hasMedia
        ? await Promise.all([
            dispatchDomesticRelays({
              rawText,
              hasMedia,
              channel: ch,
              defaultSignature: runtimeConfig.defaultChannelSignature,
              mediaKind: media?.kind,
              mediaBuffer: watermarkedBuffer,
            }),
            dispatchSocialRelays({
              rawText,
              hasMedia,
              channel: ch,
              defaultSignature: runtimeConfig.defaultChannelSignature,
              mediaKind: media?.kind,
              mediaBuffer: watermarkedBuffer,
              mediaUrl,
              boldFirstLine: boldFirstLineOverride,
            }),
          ])
        : [[], []];
    const relays = [...domesticRelays, ...socialRelays];
    const failedRelays = relays.filter((r) => !r.ok);
    if (failedRelays.length > 0) {
      void notifyReportsTopics({
        category: "relay",
        title: `خطای ارسال هم‌زمان از کانال ${ch.name}`,
        detail: failedRelays.map((r) => `${r.messenger}: ${r.detail}`).join(" | "),
      });
    }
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
  void notifyReportsTopics({
    category: "publish",
    title: `عدم موفقیت ارسال به ${ch.name}`,
    detail: `${ch.chatId} -> ${rawErr}`,
  });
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

    if (data.startsWith("grpbnd:")) {
      if (!(await isAuthorizedGroupSender(chatId, userId))) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: cq.message?.message_thread_id && cq.message.message_thread_id > 0
            ? cq.message.message_thread_id
            : undefined,
          text: "⛔ فقط ادمین‌های گروه یا مدیر ربات می‌توانند تاپیک را متصل کنند.",
        });
        return;
      }
      const parts = data.split(":");
      const targetThreadId = Math.max(0, Number.parseInt(parts[1] || "0", 10) || 0);
      const kind = parts[2] || "";
      const val = parts.slice(3).join(":");
      const chatTitle = cq.message?.chat?.title || `گروه ${chatId}`;
      const rawTopicTitle =
        cq.message?.reply_to_message?.forum_topic_created?.name ||
        (targetThreadId > 0 ? `تاپیک #${targetThreadId}` : "گفت‌وگوی عمومی گروه");

      let targetType: ForumTopicTargetType = "group";
      let groupName = "";
      let targetChannelId: string | undefined;
      let summaryTarget = "";

      if (kind === "rep") {
        targetType = "reports";
        groupName = "گزارشات ربات";
        summaryTarget = "🩺 گزارشات و باگ‌های ربات";
      } else if (kind === "ci") {
        const chIdx = Number.parseInt(val, 10);
        const ch = Number.isInteger(chIdx) ? runtimeConfig.channels[chIdx] : undefined;
        if (!ch) {
          await callTelegramApi("sendMessage", {
            chat_id: chatId,
            message_thread_id: targetThreadId > 0 ? targetThreadId : undefined,
            text: "⚠️ کانال انتخاب‌شده دیگر در لیست کانال‌ها موجود نیست.",
          });
          return;
        }
        targetType = "channel";
        groupName = ch.name.slice(0, 40);
        targetChannelId = ch.id;
        summaryTarget = `📣 کانال مستقیم «${ch.name}»`;
      } else if (kind === "gi") {
        const gIdx = Number.parseInt(val, 10);
        const known = getKnownQuickBindGroups();
        const pickedGrp = Number.isInteger(gIdx) ? known[gIdx] : undefined;
        if (!pickedGrp) return;
        targetType = "group";
        groupName = pickedGrp;
        const cnt = getChannelsForGroup(runtimeConfig.channels, groupName).length;
        summaryTarget = `🏷 دسته «${groupName}» (${cnt} کانال متصل)`;
      }

      if (!groupName) return;
      const filtered = getForumTopicBindings().filter(
        (b) => !(String(b.chatId) === String(chatId) && Number(b.threadId || 0) === targetThreadId)
      );
      const nextBinding: ForumTopicBinding = {
        id: `ft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        chatId: String(chatId),
        chatTitle: chatTitle.slice(0, 100),
        threadId: targetThreadId,
        topicTitle: rawTopicTitle.slice(0, 80),
        groupName,
        targetType,
        ...(targetChannelId ? { targetChannelId } : {}),
      };
      runtimeConfig.topicForumBindings = sanitizeForumBindings([...filtered, nextBinding]);
      persistRuntimeConfig();
      void notifyReportsTopics({
        category: "forum",
        level: "info",
        title: "اتصال سریع تاپیک در گروه",
        detail: `${chatTitle} / ${rawTopicTitle} (#${targetThreadId}) -> ${summaryTarget}`,
      });
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: targetThreadId > 0 ? targetThreadId : undefined,
        text: `✅ این تاپیک (${escapeHtml(rawTopicTitle)}) به <b>${escapeHtml(summaryTarget)}</b> متصل شد! از الان هر خبر یا رسانه‌ای اینجا بفرستید خودکار منتشر می‌شود.`,
        parse_mode: "HTML",
      });
      return;
    }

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

    if (data === "menu:routing") {
      await sendRoutingModeMenu(chatId, session);
      return;
    }

    if (data === "rt:topics") {
      await sendForumTopicsOverview(chatId);
      return;
    }

    if (data === "rt:autosetup") {
      session.pendingAction = { type: "setup_forum_group" };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: [
          "🪄 <b>ساخت و اتصال خودکار همه تاپیک‌ها در گروه تلگرام</b>",
          "",
          "۱. یک گروه بسازید، از تنظیمات گروه گزینه <b>Topics</b> را روشن کنید و ربات را با دسترسی <b>Manage Topics</b> ادمین نمایید.",
          "۲. سپس یکی از دو کار را انجام دهید:",
          "  • همین‌جا <b>شناسه عددی گروه</b> (مثل <code>-1001234567890</code>) را ارسال کنید، یا",
          "  • مستقیماً داخل خود گروه دستور <code>/setupgroup</code> را بفرستید (راحت‌ترین روش!).",
        ].join("\n"),
        parse_mode: "HTML",
      });
      return;
    }

    if (data.startsWith("rt:unbind:")) {
      const bindId = data.slice("rt:unbind:".length);
      runtimeConfig.topicForumBindings = getForumTopicBindings().filter((b) => b.id !== bindId);
      persistRuntimeConfig();
      await sendForumTopicsOverview(chatId);
      return;
    }

    if (data.startsWith("rt:mode:")) {
      const nextMode = data.slice("rt:mode:".length) as TopicRoutingMode;
      if (nextMode === "defaults" || nextMode === "ask" || nextMode === "auto") {
        session.routingMode = nextMode;
        session.activeGroupName = undefined;
      }
      await sendRoutingModeMenu(chatId, session);
      return;
    }

    if (data.startsWith("rt:grp:")) {
      const idx = Number(data.slice("rt:grp:".length));
      const groups = collectChannelGroups(runtimeConfig.channels);
      const picked = Number.isInteger(idx) ? groups[idx] : undefined;
      if (picked) {
        session.routingMode = "group";
        session.activeGroupName = picked.name;
      }
      await sendRoutingModeMenu(chatId, session);
      return;
    }

    if (data.startsWith("pubpick:")) {
      prunePendingPublishPicks();
      const parts = data.split(":");
      const pickId = parts[1] || "";
      const choice = parts[2] || "";
      const pick = pendingPublishPicks.get(pickId);
      if (!pick) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⌛ زمان انتخاب گروه برای این پیام به پایان رسیده است. لطفاً پیام را دوباره بفرستید.",
        });
        return;
      }
      if (pick.userId !== userId) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⛔ فقط فرستنده پیام می‌تواند مقصد انتشار را تأیید کند.",
        });
        return;
      }
      pendingPublishPicks.delete(pickId);

      if (choice === "cancel") {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "❌ انتشار پیام لغو شد.",
          reply_to_message_id: pick.messageId,
          allow_sending_without_reply: true,
        });
        return;
      }

      let targets: ChannelConfig[] = [];
      let badge = "";
      if (choice === "all") {
        targets = runtimeConfig.channels;
        badge = `همه کانال‌ها (${targets.length})`;
      } else if (choice === "def") {
        const defs = runtimeConfig.channels.filter((c) => c.isDefault);
        targets = defs.length > 0 ? defs : runtimeConfig.channels.slice(0, 1);
        badge = "کانال‌های پیش‌فرض";
      } else if (choice === "g") {
        const idx = Number(parts[3]);
        const groups = collectChannelGroups(runtimeConfig.channels);
        const pickedGrp = Number.isInteger(idx) ? groups[idx] : undefined;
        if (pickedGrp) {
          targets = getChannelsForGroup(runtimeConfig.channels, pickedGrp.name);
          badge = `گروه «${pickedGrp.name}»`;
        }
      }

      if (targets.length === 0) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⚠️ در این انتخاب هیچ کانالی برای انتشار یافت نشد.",
        });
        return;
      }

      await executePreviewAndPublishPipeline({
        chatId,
        replyToMessageId: pick.messageId,
        rawText: pick.rawText,
        inboundMedia: pick.inboundMedia,
        targets,
        routingBadge: badge,
      });
      return;
    }

    if (data.startsWith("def:toggle:")) {
      const chId = data.slice("def:toggle:".length);
      const found = runtimeConfig.channels.find((c) => c.id === chId);
      if (found) {
        found.isDefault = !found.isDefault;
        void notifyReportsTopics({
          category: "channel",
          level: "info",
          title: "تغییر وضعیت پیش‌فرض کانال",
          detail: `${found.name} (${found.chatId}) -> ${found.isDefault ? "پیش‌فرض شد" : "عادی شد"}`,
        });
      }
      await sendDefaultChannelsMenu(chatId);
      return;
    }

    if (data === "chcfg:groups") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      await sendChannelGroupsMenu(chatId, ch);
      return;
    }

    if (data.startsWith("chgrp:tog:")) {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      const idx = Number(data.slice("chgrp:tog:".length));
      const known = getAllKnownGroupNamesForChannel(ch);
      const grpName = Number.isInteger(idx) ? known[idx] : undefined;
      if (grpName) {
        const curr = normalizeTopicGroupList(ch.topicGroups);
        const exists = curr.some((g) => g.toLowerCase() === grpName.toLowerCase());
        ch.topicGroups = exists
          ? curr.filter((g) => g.toLowerCase() !== grpName.toLowerCase())
          : normalizeTopicGroupList([...curr, grpName]);
      }
      await sendChannelGroupsMenu(chatId, ch);
      return;
    }

    if (data === "chgrp:custom") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      session.pendingAction = { type: "add_channel_group", channelId: ch.id };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `🏷 نام گروه موضوعی دلخواه برای <b>${escapeHtml(ch.name)}</b> را ارسال کنید (مثلاً: <code>سیاسی</code> یا <code>اخبار فوری</code>):`,
        parse_mode: "HTML",
      });
      return;
    }

    if (data === "chgrp:keywords") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      session.pendingAction = { type: "edit_channel_keywords", channelId: ch.id };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `🔑 کلیدواژه‌های هدایت خودکار برای <b>${escapeHtml(ch.name)}</b> را با ویرگول (، یا ,) جدا کرده و ارسال کنید (مثلاً: <code>مجلس، دولت، انتخابات</code>).\nبرای پاک‌کردن همه کلیدواژه‌ها کلمه <code>خالی</code> را بفرستید:`,
        parse_mode: "HTML",
      });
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
      if (data === "chdel:default") {
        ch.isDefault = !ch.isDefault;
        void notifyReportsTopics({
          category: "channel",
          level: "info",
          title: "تغییر کانال پیش‌فرض",
          detail: `${ch.name} (${ch.chatId}) -> ${ch.isDefault ? "پیش‌فرض شد" : "از پیش‌فرض خارج شد"}`,
        });
      }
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
      void notifyReportsTopics({
        category: "channel",
        level: "warn",
        title: "حذف کانال از ربات",
        detail: `${ch.name} (${ch.chatId}) حذف شد.`,
      });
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

    if (data === "chcfg:toggle_default") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      ch.isDefault = !ch.isDefault;
      void notifyReportsTopics({
        category: "channel",
        level: "info",
        title: "تغییر وضعیت پیش‌فرض کانال",
        detail: `${ch.name} (${ch.chatId}) -> ${ch.isDefault ? "پیش‌فرض شد ⭐" : "عادی شد"}`,
      });
      await sendScreen(
        chatId,
        "channel_menu",
        `⭐ وضعیت پیش‌فرض کانال <b>${escapeHtml(ch.name)}</b>: <b>${ch.isDefault ? "پیش‌فرض فعال شد" : "به حالت عادی برگشت"}</b>.\n\n${formatChannelCardHeader(ch)}`
      );
      return;
    }

    if (data === "chcfg:headline") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      ch.boldFirstLine = !(ch.boldFirstLine !== false);
      await sendScreen(
        chatId,
        "channel_menu",
        `📰 تیتر بولد خودکار خط اول برای <b>${escapeHtml(ch.name)}</b>: <b>${ch.boldFirstLine ? "فعال شد" : "خاموش شد"}</b>.\n\n${formatChannelCardHeader(ch)}`
      );
      return;
    }

    if (data === "chcfg:social") {
      const ch = getSelectedChannel(session);
      if (!ch) return sendChannelsList(chatId);
      await sendChannelSocialListMenu(chatId, ch);
      return;
    }

    if (data.startsWith("chsoc:open:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chsoc:open:".length) as SocialPlatformKey;
      if (ch && SOCIAL_GUIDE_MAP[key]) {
        await sendChannelSocialDetail(chatId, ch, key);
      }
      return;
    }

    if (data.startsWith("chsoc:tog:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chsoc:tog:".length) as SocialPlatformKey;
      if (ch && SOCIAL_GUIDE_MAP[key]) {
        if (!ch.socialRelays) {
          ch.socialRelays = createDefaultChannel(ch.id, ch.name, ch.chatId).socialRelays!;
        }
        ch.socialRelays[key].enabled = !ch.socialRelays[key].enabled;
        await sendChannelSocialDetail(chatId, ch, key);
      }
      return;
    }

    if (data.startsWith("chsoc:target:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chsoc:target:".length) as SocialPlatformKey;
      if (ch && SOCIAL_GUIDE_MAP[key]) {
        const g = SOCIAL_GUIDE_MAP[key];
        session.pendingAction = { type: "edit_social_target", channelId: ch.id, platform: key };
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `${g.emoji} شناسه مقصد <b>${g.nameFa}</b> برای کانال «${escapeHtml(ch.name)}» را بفرستید.\nمثال: <code>${escapeHtml(g.targetPlaceholder)}</code>\nبرای خاموش‌کردن کلمه <code>خاموش</code> را ارسال کنید.`,
          parse_mode: "HTML",
        });
      }
      return;
    }

    if (data.startsWith("chsoc:test:")) {
      const ch = getSelectedChannel(session);
      const key = data.slice("chsoc:test:".length) as SocialPlatformKey;
      if (ch && SOCIAL_GUIDE_MAP[key]) {
        const target = ch.socialRelays?.[key]?.target.trim() || "";
        if (!target) {
          await callTelegramApi("sendMessage", {
            chat_id: chatId,
            text: "⚠️ ابتدا شناسه مقصد این شبکه را ثبت کنید.",
          });
          return;
        }
        const outcome = await testSocialConnection({ key, target });
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `${outcome.ok ? "✅" : "❌"} <b>تست ${escapeHtml(outcome.messenger)}:</b> ${escapeHtml(outcome.detail)}`,
          parse_mode: "HTML",
        });
      }
      return;
    }

    if (data === "menu:schedule" || data === "sched:list") {
      await sendSchedulerMenu(chatId);
      return;
    }

    if (data === "sched:new_delay" || data === "sched:new_repeat") {
      const kind = data === "sched:new_repeat" ? "recurring" : "delay";
      session.pendingAction = { type: "create_delayed_post", kind };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text:
          kind === "recurring"
            ? "🔁 <b>ثبت پیام تکرارشونده</b>\nبازه تکرار به دقیقه و متن پیام را با خط عمودی (<code>|</code>) بفرستید:\nمثال:\n<code>60 | یادآوری عضویت در کانال ما</code>"
            : "⏱ <b>ثبت ارسال با تاخیر</b>\nتاخیر به دقیقه و متن پیام را با خط عمودی (<code>|</code>) بفرستید:\nمثال:\n<code>30 | تیتر خبر فوری و متن کامل</code>",
        parse_mode: "HTML",
      });
      return;
    }

    if (data.startsWith("sched:tog:")) {
      const id = data.slice("sched:tog:".length);
      toggleScheduledJob(id);
      await sendSchedulerMenu(chatId);
      return;
    }

    if (data.startsWith("sched:run:")) {
      const id = data.slice("sched:run:".length);
      await runScheduledJobNow(id);
      await sendSchedulerMenu(chatId);
      return;
    }

    if (data.startsWith("sched:del:")) {
      const id = data.slice("sched:del:".length);
      deleteScheduledJob(id);
      await sendSchedulerMenu(chatId);
      return;
    }

    if (data === "soc:overview") {
      await sendSocialOverview(chatId);
      return;
    }

    if (data.startsWith("soc:guide:")) {
      const key = data.slice("soc:guide:".length) as SocialPlatformKey;
      if (SOCIAL_GUIDE_MAP[key]) {
        await sendSocialGuideMessage(chatId, key, true);
      }
      return;
    }

    if (data.startsWith("soc:toggle:")) {
      const key = data.slice("soc:toggle:".length) as SocialPlatformKey;
      if (SOCIAL_GUIDE_MAP[key]) {
        if (!runtimeConfig.socialModules) {
          runtimeConfig.socialModules = { ...createDefaultStudioConfig().socialModules! };
        }
        runtimeConfig.socialModules[key] = !runtimeConfig.socialModules[key];
        await sendSocialGuideMessage(chatId, key, true);
      }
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
  const userId = msg?.from?.id ?? 0;
  const chatId = msg?.chat?.id;
  const chatType = msg?.chat?.type;
  const threadId = msg?.message_thread_id ?? 0;
  const text = (msg?.text || msg?.caption || "").trim();
  const inboundMedia = extractInboundMedia(msg);
  const hasAttachment = Boolean(inboundMedia);
  if (!chatId || (!userId && !msg?.sender_chat?.id) || (!text && !hasAttachment)) return;

  // Never process messages generated by bots (except Telegram's Anonymous Admin / Channel_Bot proxies)
  const ownBotUsername = (runtimeConfig.botUsername || "").replace(/^@/, "").toLowerCase();
  if (
    msg?.from?.is_bot &&
    userId !== 1087968824 &&
    userId !== 136817688 &&
    (!ownBotUsername || (msg.from.username || "").toLowerCase() === ownBotUsername || !msg.sender_chat)
  ) {
    return;
  }

  const username = msg?.from?.username || msg?.sender_chat?.username || String(userId || chatId);

  // Telegram Groups / Supergroups (including Forum Topics)
  if (chatType === "group" || chatType === "supergroup") {
    const incomingTopicTitle =
      msg?.reply_to_message?.forum_topic_created?.name || msg?.forum_topic_created?.name;

    if (/^\/setupgroup(?:@\w+)?(?:\s|$)/i.test(text)) {
      if (!(await isAuthorizedGroupSender(chatId, userId, msg))) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: threadId > 0 ? threadId : undefined,
          reply_to_message_id: msg?.message_id,
          allow_sending_without_reply: true,
          text: "⛔ اجرای دستور /setupgroup فقط برای ادمین‌های گروه یا مدیر ربات مجاز است.",
        });
        return;
      }
      const res = await setupGroupForumTopics({ targetChatId: chatId, onlyMissing: true });
      if (!res.ok) {
        const stepsText =
          res.steps && res.steps.length > 0
            ? "\n\n<b>مراحل اصلاح:</b>\n" + res.steps.map((s, idx) => `${idx + 1}. ${escapeHtml(s)}`).join("\n")
            : "";
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: threadId > 0 ? threadId : undefined,
          reply_to_message_id: msg?.message_id,
          allow_sending_without_reply: true,
          text: `⚠️ ${escapeHtml(res.error || "راه‌اندازی ناموفق بود.")}${stepsText}`,
          parse_mode: "HTML",
        });
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: threadId > 0 ? threadId : undefined,
        reply_to_message_id: msg?.message_id,
        allow_sending_without_reply: true,
        text: [
          `🎉 <b>راه‌اندازی خودکار تاپیک‌های گروه «${escapeHtml(res.chatTitle || "")}» انجام شد!</b>`,
          `• ساخته شده: <b>${res.createdCount}</b> · قبلاً موجود: <b>${res.skippedCount}</b>`,
          "",
          ...res.summaryLines.slice(0, 25).map((l) => escapeHtml(l)),
        ].join("\n"),
        parse_mode: "HTML",
      });
      return;
    }

    if (/^\/status(?:@\w+)?(?:\s|$)/i.test(text)) {
      if (!(await isAuthorizedGroupSender(chatId, userId, msg))) return;
      await sendBotDiagnosticsStatus(chatId, threadId > 0 ? threadId : undefined);
      return;
    }

    const bindMatch = /^\/bindtopic(?:@\w+)?(?:\s+([\s\S]+))?$/i.exec(text);
    if (bindMatch) {
      if (!(await isAuthorizedGroupSender(chatId, userId, msg))) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: threadId > 0 ? threadId : undefined,
          reply_to_message_id: msg?.message_id,
          allow_sending_without_reply: true,
          text: "⛔ اتصال تاپیک فقط توسط ادمین گروه یا مدیر ربات امکان‌پذیر است.",
        });
        return;
      }
      const rawArg = (bindMatch[1] || "").trim();
      const groups = collectChannelGroups(runtimeConfig.channels);
      if (!rawArg) {
        const existingHint =
          groups.length > 0
            ? groups.map((g) => `• <code>/bindtopic ${escapeHtml(g.name)}</code> (${g.count} کانال)`).join("\n")
            : "• <code>/bindtopic سیاسی</code>\n• <code>/bindtopic ورزشی</code>";
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: threadId > 0 ? threadId : undefined,
          reply_to_message_id: msg?.message_id,
          allow_sending_without_reply: true,
          text: `🔗 <b>اتصال این تاپیک به دسته، کانال مستقیم یا گزارشات</b>\n\nروی یکی از دکمه‌های زیر بزنید یا دستور را تایپ کنید:\n${existingHint}\n• یا برای اتصال به یک کانال مشخص: <code>/bindtopic @channel</code>`,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: buildQuickGroupBindKeyboard(threadId) },
        });
        return;
      }

      const topicTitle =
        incomingTopicTitle || (threadId > 0 ? `تاپیک #${threadId}` : "گفت‌وگوی عمومی گروه");
      const chatTitle = msg?.chat?.title || `گروه ${chatId}`;
      const existingList = getForumTopicBindings();
      const filtered = existingList.filter(
        (b) => !(String(b.chatId) === String(chatId) && Number(b.threadId || 0) === Number(threadId))
      );

      let targetType: ForumTopicTargetType = "group";
      let targetChannelId: string | undefined;
      let groupName = normalizeTopicGroupName(rawArg);

      if (/^(reports|گزارش|گزارشات|گزارشات ربات)$/i.test(rawArg)) {
        targetType = "reports";
        groupName = "گزارشات ربات";
      } else {
        const directCh = runtimeConfig.channels.find(
          (ch) =>
            ch.chatId.trim().toLowerCase() === rawArg.toLowerCase() ||
            ch.name.trim().toLowerCase() === rawArg.toLowerCase()
        );
        if (directCh) {
          targetType = "channel";
          targetChannelId = directCh.id;
          groupName = directCh.name.slice(0, 40);
        }
      }

      if (!groupName) return;

      const nextBinding: ForumTopicBinding = {
        id: `ft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        chatId: String(chatId),
        chatTitle: chatTitle.slice(0, 100),
        threadId,
        topicTitle: topicTitle.slice(0, 80),
        groupName,
        targetType,
        ...(targetChannelId ? { targetChannelId } : {}),
      };
      runtimeConfig.topicForumBindings = sanitizeForumBindings([...filtered, nextBinding]);
      persistRuntimeConfig();

      const matchedChannels =
        targetType === "reports"
          ? []
          : targetType === "channel" && targetChannelId
            ? runtimeConfig.channels.filter((c) => c.id === targetChannelId)
            : getChannelsForGroup(runtimeConfig.channels, groupName);

      recordRuntimeEvent({
        telegramUserId: userId,
        username,
        kind: "command",
        summary: `اتصال تاپیک ${topicTitle} به ${groupName}`,
      });
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: threadId > 0 ? threadId : undefined,
        reply_to_message_id: msg?.message_id,
        allow_sending_without_reply: true,
        text:
          targetType === "reports"
            ? `✅ این تاپیک (${escapeHtml(topicTitle)}) به <b>🩺 گزارشات و باگ‌های ربات</b> متصل شد.`
            : [
                `✅ <b>این تاپیک با موفقیت به ${targetType === "channel" ? "کانال" : "دسته"} «${escapeHtml(groupName)}» متصل شد!</b>`,
                "",
                `• نام گروه: <b>${escapeHtml(chatTitle)}</b>`,
                `• تاپیک: <b>${escapeHtml(topicTitle)}</b> (#${threadId})`,
                `• کانال‌های مقصد متصل: <b>${matchedChannels.length}</b> کانال`,
                matchedChannels.length > 0
                  ? matchedChannels.map((c) => `  ↳ 📡 ${escapeHtml(c.name)}`).join("\n")
                  : "⚠️ هنوز کانالی عضو دسته «" + escapeHtml(groupName) + "» نیست؛ در ربات (/channels) یا پنل وب کانال‌ها را به این دسته اضافه کنید.",
                "",
                "از این لحظه هر خبر، عکس یا ویدیویی که ادمین در این تاپیک بفرستد/فوروارد کند، پس از پاکسازی و درج امضا و واترمارک، مستقیم در کانال‌های متصل منتشر می‌شود.",
              ].join("\n"),
        parse_mode: "HTML",
      });
      return;
    }

    if (/^\/unbindtopic(?:@\w+)?(?:\s|$)/i.test(text)) {
      if (!(await isAuthorizedGroupSender(chatId, userId, msg))) return;
      const before = getForumTopicBindings();
      const after = before.filter(
        (b) => !(String(b.chatId) === String(chatId) && Number(b.threadId || 0) === Number(threadId))
      );
      runtimeConfig.topicForumBindings = after;
      persistRuntimeConfig();
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: threadId > 0 ? threadId : undefined,
        reply_to_message_id: msg?.message_id,
        allow_sending_without_reply: true,
        text:
          before.length !== after.length
            ? "🔓 اتصال این تاپیک با دسته‌های انتشار قطع شد."
            : "ℹ️ این تاپیک به هیچ دسته‌ای متصل نبود.",
      });
      return;
    }

    if (/^\/topics(?:@\w+)?(?:\s|$)/i.test(text)) {
      if (!(await isAuthorizedGroupSender(chatId, userId, msg))) return;
      await sendForumTopicsOverview(chatId, threadId > 0 ? threadId : undefined);
      return;
    }

    if (/^\/myid(?:@\w+)?(?:\s|$)/i.test(text)) {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: threadId > 0 ? threadId : undefined,
        reply_to_message_id: msg?.message_id,
        allow_sending_without_reply: true,
        text: `🪪 شناسه تلگرام شما: <code>${userId}</code> · شناسه این گروه: <code>${chatId}</code>${threadId > 0 ? ` · تاپیک: <code>#${threadId}</code>` : ""}`,
        parse_mode: "HTML",
      });
      return;
    }

    // Ignore unknown slash commands in groups
    if (text.startsWith("/")) return;

    const forumMatch = matchTopicRouting({
      rawText: text,
      channels: runtimeConfig.channels,
      forumBindings: getForumTopicBindings(),
      chatId,
      threadId,
      topicTitle: incomingTopicTitle,
    });

    if (
      Boolean(msg?.chat?.is_forum) ||
      getForumTopicBindings().some((b) => String(b.chatId).trim() === String(chatId).trim())
    ) {
      recordRuntimeEvent({
        telegramUserId: userId,
        username,
        kind: "message",
        summary: `پیام گروه ${chatId} تاپیک #${threadId}${
          forumMatch.forumBinding ? ` (${forumMatch.forumBinding.topicTitle})` : " (بدون اتصال)"
        }`,
      });
    }

    if (forumMatch.source !== "forum_topic") {
      if (!(await isAuthorizedGroupSender(chatId, userId, msg))) {
        return;
      }

      // Allow explicit #group or !group tags even inside an unbound topic or General chat
      const explicitMatch = matchTopicRouting({
        rawText: text,
        channels: runtimeConfig.channels,
      });
      if (explicitMatch.source === "explicit_tag" && explicitMatch.channels.length > 0) {
        recordRuntimeEvent({
          telegramUserId: userId,
          username,
          kind: "message",
          summary: `انتشار با تگ موضوعی (${explicitMatch.matchedGroups.join("، ")}) در گروه به ${explicitMatch.channels.length} کانال`,
        });
        await executePreviewAndPublishPipeline({
          chatId,
          replyToMessageId: msg?.message_id || Date.now(),
          threadId: threadId > 0 ? threadId : undefined,
          rawText: explicitMatch.cleanedText,
          inboundMedia,
          targets: explicitMatch.channels,
          routingBadge: `تگ موضوعی در گروه (${explicitMatch.matchedGroups.join("، ")})`,
        });
        return;
      }

      // Never silently ignore messages posted in a forum topic or a bound publishing group
      const isKnownPublishingGroup =
        Boolean(msg?.chat?.is_forum) ||
        getForumTopicBindings().some((b) => String(b.chatId).trim() === String(chatId).trim());
      if (isKnownPublishingGroup) {
        const isTopicThread = threadId > 1 || Boolean(msg?.is_topic_message);
        const promptKey = `${chatId}:${threadId}`;
        const now = Date.now();
        const lastPrompt = unboundTopicPromptCooldowns.get(promptKey) ?? 0;
        if (isTopicThread || now - lastPrompt > 120_000) {
          unboundTopicPromptCooldowns.set(promptKey, now);
          await callTelegramApi("sendMessage", {
            chat_id: chatId,
            message_thread_id: threadId > 0 ? threadId : undefined,
            reply_to_message_id: msg?.message_id,
            allow_sending_without_reply: true,
            text: [
              `ℹ️ <b>این بخش (${escapeHtml(incomingTopicTitle || (threadId > 0 ? `تاپیک #${threadId}` : "گفت‌وگوی عمومی"))}) هنوز به هیچ کانال یا دسته‌ای متصل نیست.</b>`,
              "• برای انتشار سریع بدون اتصال، هشتگ دسته (مثل <code>#سیاسی</code>) را در متن بگذارید؛",
              "• یا همین الان با یکی از دکمه‌های زیر این تاپیک را برای همیشه متصل کنید:",
            ].join("\n"),
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: buildQuickGroupBindKeyboard(threadId) },
          });
        }
      }
      return;
    }

    if (forumMatch.forumBinding?.targetType === "reports") {
      if (await isAuthorizedGroupSender(chatId, userId, msg)) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: threadId > 0 ? threadId : undefined,
          reply_to_message_id: msg?.message_id,
          allow_sending_without_reply: true,
          text: "🩺 این تاپیک مخصوص گزارش خودکار باگ‌ها و خطاهای ربات است و به کانال‌ها ارسال نمی‌شود. برای مشاهده وضعیت زنده دستور /status را ارسال کنید.",
        });
      }
      return;
    }
    if (!(await isAuthorizedGroupSender(chatId, userId, msg))) {
      const authWarnKey = `auth:${chatId}:${userId}`;
      const now = Date.now();
      if (now - (unboundTopicPromptCooldowns.get(authWarnKey) ?? 0) > 180_000) {
        unboundTopicPromptCooldowns.set(authWarnKey, now);
        void notifyReportsTopics({
          category: "forum",
          level: "warn",
          title: "ارسال غیرمجاز در تاپیک گروه",
          detail: `کاربر ${username} (${userId}) در گروه ${chatId} تاپیک #${threadId} مجوز انتشار نداشت.`,
        });
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          message_thread_id: threadId > 0 ? threadId : undefined,
          reply_to_message_id: msg?.message_id,
          allow_sending_without_reply: true,
          text: `⛔ فرستنده (${escapeHtml(username)}) ادمین گروه یا مدیر ثبت‌شده ربات نیست؛ برای انتشار از این تاپیک باید ادمین گروه باشید یا شناسه <code>${userId}</code> در پنل مدیریت ثبت شود.`,
          parse_mode: "HTML",
        });
      }
      return;
    }
    if (forumMatch.channels.length === 0) {
      void notifyReportsTopics({
        category: "forum",
        level: "warn",
        title: "تاپیک متصل اما بدون کانال مقصد",
        detail: `گروه ${chatId} تاپیک #${threadId} (${forumMatch.forumBinding?.topicTitle || ""}) مقصد فعالی ندارد.`,
      });
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        message_thread_id: threadId > 0 ? threadId : undefined,
        reply_to_message_id: msg?.message_id,
        allow_sending_without_reply: true,
        text:
          forumMatch.forumBinding?.targetType === "channel"
            ? `⚠️ کانال متصل به این تاپیک («<b>${escapeHtml(forumMatch.matchedGroups[0])}</b>») در لیست کانال‌های فعال یافت نشد. از پنل وب اتصال تاپیک را ویرایش کنید.`
            : `⚠️ این تاپیک به دسته «<b>${escapeHtml(forumMatch.matchedGroups[0])}</b>» متصل است، اما هیچ کانالی عضو این دسته نیست. در پنل وب ← «کانال‌ها» ← «دسته‌بندی موضوعی»، حداقل یک کانال را عضو «${escapeHtml(forumMatch.matchedGroups[0])}» کنید.`,
        parse_mode: "HTML",
      });
      return;
    }

    recordRuntimeEvent({
      telegramUserId: userId,
      username,
      kind: "message",
      summary: `انتشار از تاپیک گروه (${forumMatch.matchedGroups[0]}) به ${forumMatch.channels.length} کانال`,
    });

    await executePreviewAndPublishPipeline({
      chatId,
      replyToMessageId: msg?.message_id || Date.now(),
      threadId: threadId > 0 ? threadId : undefined,
      rawText: text,
      inboundMedia,
      targets: forumMatch.channels,
      routingBadge:
        forumMatch.forumBinding?.targetType === "channel"
          ? `ارسال مستقیم به «${forumMatch.matchedGroups[0]}»`
          : `تاپیک گروه «${forumMatch.matchedGroups[0]}»`,
    });
    return;
  }

  if (chatType !== "private") return;

  const session: TelegramUserSession = sessions.get(userId) ?? {
    screen: "main_panel",
    workspaceName: runtimeConfig.workspaceName,
    selectedChannelId: runtimeConfig.channels[0]?.id ?? null,
    pendingAction: null,
    routingMode: runtimeConfig.defaultRoutingMode || "auto",
  };
  sessions.set(userId, session);

  if (/^\/start(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/start" });
    void notifyReportsTopics({
      category: "activity",
      level: "info",
      title: "شروع تعامل با ربات (/start)",
      detail: `کاربر: ${username} (${userId})`,
    });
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

  if (/^\/mode(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/mode" });
    await sendRoutingModeMenu(chatId, session);
    return;
  }

  if (/^\/topics(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/topics" });
    await sendForumTopicsOverview(chatId);
    return;
  }

  const setupGroupMatch = /^\/setupgroup(?:@\w+)?(?:\s+(\S+))?/i.exec(text);
  if (setupGroupMatch) {
    session.pendingAction = null;
    const rawGroupId = (setupGroupMatch[1] || "").trim();
    if (!rawGroupId) {
      session.pendingAction = { type: "setup_forum_group" };
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "🪄 لطفاً شناسه عددی گروه تلگرام را بفرستید (مثلاً <code>-1001234567890</code>) یا داخل خود گروه دستور <code>/setupgroup</code> را بنویسید.",
        parse_mode: "HTML",
      });
      return;
    }
    const res = await setupGroupForumTopics({ targetChatId: rawGroupId, onlyMissing: true });
    if (!res.ok) {
      const stepsText =
        res.steps && res.steps.length > 0
          ? "\n\n<b>مراحل:</b>\n" + res.steps.map((s, idx) => `${idx + 1}. ${escapeHtml(s)}`).join("\n")
          : "";
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `⚠️ ${escapeHtml(res.error || "خطا")}${stepsText}`,
        parse_mode: "HTML",
      });
      return;
    }
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `✅ <b>تاپیک‌های گروه «${escapeHtml(res.chatTitle || "")}» آماده شدند!</b>\nساخته شده: <b>${res.createdCount}</b> · قبلاً موجود: <b>${res.skippedCount}</b>`,
      parse_mode: "HTML",
    });
    return;
  }

  if (/^\/schedule(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    await sendSchedulerMenu(chatId);
    return;
  }

  const delayCmdMatch = /^\/(?:delay|repeat)(?:@\w+)?\s+([\s\S]+)$/i.exec(text);
  if (delayCmdMatch) {
    session.pendingAction = null;
    const isRepeat = /^\/repeat/i.test(text);
    const body = delayCmdMatch[1].trim();
    const parts = body.split("|");
    const mins = Number.parseInt((parts[0] || "").trim(), 10);
    const postText = parts.slice(1).join("|").trim();
    if (!Number.isFinite(mins) || mins < 1 || !postText) {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: isRepeat
          ? "⚠️ فرمت صحیح: <code>/repeat 60 | متن پیام تکرارشونده</code>"
          : "⚠️ فرمت صحیح: <code>/delay 30 | متن پیام</code>",
        parse_mode: "HTML",
      });
      return;
    }
    const created = createScheduledJob({
      workspaceId: "telegram-bot",
      ownerUid: `tg_${userId}`,
      channelIds: runtimeConfig.channels.filter((c) => c.isDefault).map((c) => c.id),
      rawText: postText,
      kind: isRepeat ? "recurring" : "delay",
      delayMinutes: isRepeat ? undefined : mins,
      repeatIntervalMinutes: isRepeat ? mins : undefined,
      telegramChatId: chatId,
    });
    if (!created.ok) {
      await callTelegramApi("sendMessage", { chat_id: chatId, text: `⚠️ ${created.error}` });
      return;
    }
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `✅ ${isRepeat ? `ارسال تکرارشونده هر ${mins} دقیقه` : `ارسال با تاخیر ${mins} دقیقه`} برای ${created.job?.channelNames.join("، ")} ثبت شد!`,
      reply_markup: { inline_keyboard: [[{ text: "⏰ مدیریت صف زمان‌بندی", callback_data: "sched:list" }]] },
    });
    return;
  }

  if (/^\/status(?:@\w+)?(?:\s|$)/i.test(text)) {
    session.pendingAction = null;
    await sendBotDiagnosticsStatus(chatId);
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
      text: `📖 <b>راهنمای سریع ${escapeHtml(runtimeConfig.botName)}</b>\n\n• /menu — 🏠 منوی اصلی\n• /channels — 📡 مدیریت و گروه‌بندی کانال‌ها\n• /mode — 🎯 انتخاب حالت انتشار چندکاناله و موضوعی\n• /setupgroup — 🪄 ساخت خودکار همه تاپیک‌های موضوعی و تک‌کاناله در گروه\n• /topics — 💬 وضعیت تاپیک‌های متصل (Forum Topics)\n• /schedule — ⏰ صف ارسال با تاخیر و تکرارشونده (/delay , /repeat)\n• /messengers — 🌐 راهنمای پیام‌رسان‌های داخلی و شبکه‌های اجتماعی\n• /reports — 📊 گزارش جامع انتشار\n• /status — 🩺 وضعیت سلامت ربات\n• /myid — 🪪 دریافت شناسه عددی تلگرام شما\n• /admin — 🛡 پنل مدیریت کل`,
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
      void notifyReportsTopics({
        category: "runtime",
        level: "warn",
        title: "تلاش غیرمجاز برای باز کردن /admin",
        detail: `کاربر ${username} (${userId})`,
      });
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "⛔ دسترسی به پنل مدیریت پلتفرم فقط برای مدیر کل مجاز است.",
      });
      return;
    }
    void notifyReportsTopics({
      category: "activity",
      level: "info",
      title: "ورود مدیر به پنل /admin",
      detail: `مدیر ${username} (${userId})`,
    });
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
        void notifyReportsTopics({
          category: "channel",
          level: "warn",
          title: "فرمت نامعتبر در افزودن کانال",
          detail: `کاربر ${username}: ${candidate}`,
        });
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
        void notifyReportsTopics({
          category: "channel",
          level: "warn",
          title: "خطا در تایید و افزودن کانال از ربات",
          detail: `${candidate} -> ${chatRes.description || "عضویت یا ادمین تایید نشد"}`,
        });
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
      const topicSync = await ensureForumTopicForChannel({
        channelId: created.id,
        channelName: title,
        channelChatId: created.chatId,
      });
      recordRuntimeEvent({
        telegramUserId: userId,
        username,
        kind: "message",
        summary: `افزودن کانال: ${title}`,
      });
      void notifyReportsTopics({
        category: "channel",
        level: "info",
        title: "افزودن کانال جدید از ربات",
        detail: `${title} (${created.chatId}) توسط ${username}${topicSync.createdCount > 0 ? ` | +${topicSync.createdCount} تاپیک مستقیم ساخته شد` : ""}`,
        bypassCooldown: true,
      });
      const topicNote =
        topicSync.createdCount > 0
          ? `\n🪄 <b>${topicSync.createdCount} تاپیک ارسال مستقیم</b> در گروه(های) موضوع‌دار شما برای این کانال ساخته و متصل شد.`
          : "";
      await sendScreen(
        chatId,
        "channel_menu",
        `✅ کانال <b>${escapeHtml(title)}</b> با موفقیت اضافه شد!${topicNote}\n\n${formatChannelCardHeader(created)}`
      );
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

    if (action.type === "edit_social_target") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (ch) {
        if (!ch.socialRelays) {
          ch.socialRelays = createDefaultChannel(ch.id, ch.name, ch.chatId).socialRelays!;
        }
        if (text === "خاموش") {
          ch.socialRelays[action.platform] = { enabled: false, target: "" };
        } else {
          ch.socialRelays[action.platform] = { enabled: true, target: text.slice(0, 160) };
        }
        await sendChannelSocialDetail(chatId, ch, action.platform);
      }
      return;
    }

    if (action.type === "setup_forum_group") {
      const candidate = text.trim();
      if (!isValidTelegramChatId(candidate)) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⚠️ فرمت شناسه گروه نامعتبر است. مثال: <code>-1001234567890</code> (یا داخل خود گروه دستور /setupgroup را بفرستید).",
          parse_mode: "HTML",
        });
        return;
      }
      const res = await setupGroupForumTopics({ targetChatId: candidate, onlyMissing: true });
      if (!res.ok) {
        const stepsText =
          res.steps && res.steps.length > 0
            ? "\n\n<b>مراحل:</b>\n" + res.steps.map((s, idx) => `${idx + 1}. ${escapeHtml(s)}`).join("\n")
            : "";
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: `⚠️ ${escapeHtml(res.error || "خطا")}${stepsText}`,
          parse_mode: "HTML",
        });
        return;
      }
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: [
          `🎉 <b>راه‌اندازی گروه «${escapeHtml(res.chatTitle || "")}» با موفقیت انجام شد!</b>`,
          `• ساخته شده: <b>${res.createdCount}</b> · قبلاً موجود: <b>${res.skippedCount}</b>`,
          "",
          ...res.summaryLines.slice(0, 20).map((l) => escapeHtml(l)),
        ].join("\n"),
        parse_mode: "HTML",
      });
      return;
    }

    if (action.type === "create_delayed_post") {
      const parts = text.split("|");
      const mins = Number.parseInt((parts[0] || "").trim(), 10);
      const postText = parts.slice(1).join("|").trim();
      if (!Number.isFinite(mins) || mins < 1 || !postText) {
        await callTelegramApi("sendMessage", {
          chat_id: chatId,
          text: "⚠️ فرمت واردشده صحیح نیست. مثال صحیح:\n<code>30 | تیتر خبر و متن کامل</code>",
          parse_mode: "HTML",
        });
        return;
      }
      const created = createScheduledJob({
        workspaceId: "telegram-bot",
        ownerUid: `tg_${userId}`,
        channelIds: runtimeConfig.channels.filter((c) => c.isDefault).map((c) => c.id),
        rawText: postText,
        kind: action.kind,
        delayMinutes: action.kind === "delay" ? mins : undefined,
        repeatIntervalMinutes: action.kind === "recurring" ? mins : undefined,
        telegramChatId: chatId,
      });
      if (!created.ok) {
        await callTelegramApi("sendMessage", { chat_id: chatId, text: `⚠️ ${created.error}` });
        return;
      }
      await sendSchedulerMenu(chatId);
      return;
    }

    if (action.type === "add_channel_group") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (ch) {
        const cleanGroup = normalizeTopicGroupName(text);
        if (cleanGroup) {
          ch.topicGroups = normalizeTopicGroupList([...(ch.topicGroups ?? []), cleanGroup]);
        }
        await sendChannelGroupsMenu(chatId, ch);
      }
      return;
    }

    if (action.type === "edit_channel_keywords") {
      const ch = runtimeConfig.channels.find((c) => c.id === action.channelId);
      if (ch) {
        if (text === "خالی") {
          ch.routingKeywords = [];
        } else {
          ch.routingKeywords = normalizeRoutingKeywordList(text.split(/[،,\n]+/));
        }
        await sendChannelGroupsMenu(chatId, ch);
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

  if (runtimeConfig.channels.length === 0) {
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

  // Multi-channel & Topic Group Routing in DM
  const topicMatch = matchTopicRouting({
    rawText: text,
    channels: runtimeConfig.channels,
    forumBindings: getForumTopicBindings(),
  });
  const routingMode: TopicRoutingMode =
    session.routingMode || runtimeConfig.defaultRoutingMode || "auto";
  const allGroups = collectChannelGroups(runtimeConfig.channels);

  let effectiveText = text;
  let targets: ChannelConfig[] = [];
  let routingBadge = "";

  if (topicMatch.source === "explicit_tag" && topicMatch.channels.length > 0) {
    targets = topicMatch.channels;
    effectiveText = topicMatch.cleanedText;
    routingBadge = `تگ موضوعی (${topicMatch.matchedGroups.join("، ")})`;
  } else if (routingMode === "group" && session.activeGroupName) {
    targets = getChannelsForGroup(runtimeConfig.channels, session.activeGroupName);
    routingBadge = `گروه قفل‌شده «${session.activeGroupName}»`;
  } else if (routingMode === "auto" && topicMatch.source === "keyword" && topicMatch.channels.length > 0) {
    targets = topicMatch.channels;
    routingBadge = `تشخیص خودکار (${topicMatch.matchedKeywords.slice(0, 3).join("، ")})`;
  } else if (routingMode === "ask" && allGroups.length > 0) {
    prunePendingPublishPicks();
    const pickId = Math.random().toString(36).slice(2, 8);
    pendingPublishPicks.set(pickId, {
      id: pickId,
      userId,
      chatId,
      messageId: msg.message_id || Date.now(),
      rawText: text,
      inboundMedia,
      createdAt: Date.now(),
    });

    const pickerRows: OutboundInlineButton[][] = [];
    for (let i = 0; i < allGroups.length; i += 2) {
      const pair = allGroups.slice(i, i + 2);
      pickerRows.push(
        pair.map((g, offset) => ({
          text: `🏷 ${g.name} (${g.count})`,
          callback_data: `pubpick:${pickId}:g:${i + offset}`,
        }))
      );
    }
    pickerRows.push([
      { text: "⭐ پیش‌فرض‌ها", callback_data: `pubpick:${pickId}:def` },
      { text: `📡 همه (${runtimeConfig.channels.length})`, callback_data: `pubpick:${pickId}:all` },
    ]);
    pickerRows.push([{ text: "❌ لغو", callback_data: `pubpick:${pickId}:cancel` }]);

    const previewCh = runtimeConfig.channels[0];
    const previewFmt = formatCaption({
      rawText: text,
      channel: previewCh,
      defaultChannelSignature: runtimeConfig.defaultChannelSignature,
      messenger: "telegram",
      hasMedia: Boolean(inboundMedia),
    });
    const snippet = (previewFmt.output.trim() || "[رسانه بدون کپشن]").slice(0, 350);

    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `🎛 <b>انتخاب مقصد انتشار برای این پیام</b>\n\nپیش‌نمایش (${escapeHtml(previewCh.name)}):\n<blockquote>${snippet}</blockquote>\n\nگروه یا کانال‌های مقصد را انتخاب کنید:`,
      parse_mode: "HTML",
      reply_to_message_id: msg.message_id,
      allow_sending_without_reply: true,
      reply_markup: { inline_keyboard: pickerRows },
    });
    return;
  }

  if (targets.length === 0) {
    const defaults = runtimeConfig.channels.filter((c) => c.isDefault);
    targets = defaults.length > 0 ? defaults : runtimeConfig.channels.slice(0, 1);
    if (routingMode === "auto" && allGroups.length > 0) {
      routingBadge = "کانال‌های پیش‌فرض (کلیدواژه‌ای مطابقت نداشت)";
    }
  }

  recordRuntimeEvent({
    telegramUserId: userId,
    username,
    kind: "message",
    summary: `ارسال پیام${inboundMedia ? ` (${inboundMedia.kind})` : ""} به ${targets.length} کانال${routingBadge ? ` (${routingBadge})` : ""}`,
  });

  await executePreviewAndPublishPipeline({
    chatId,
    replyToMessageId: msg.message_id || Date.now(),
    rawText: effectiveText,
    inboundMedia,
    targets,
    routingBadge,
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
        void notifyReportsTopics({
          category: "polling",
          title: "توقف Polling بر اثر تداخل 409",
          detail: pollingState.lastError,
        });
        break;
      }
      consecutiveErrors += 1;
      pollingState.lastError = res.description || "خطا در دریافت پیام از تلگرام.";
      if (consecutiveErrors === 3) {
        void notifyReportsTopics({
          category: "polling",
          title: "خطای متوالی دریافت آپدیت‌های تلگرام",
          detail: pollingState.lastError,
        });
      }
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
        void notifyReportsTopics({
          category: "runtime",
          title: "خطا هنگام پردازش پیام ورودی تلگرام",
          detail: err instanceof Error ? err.message : String(err),
        });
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
