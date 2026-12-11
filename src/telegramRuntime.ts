import crypto from "node:crypto";
import { INSECURE_SECRET_VALUES, settings } from "./config.js";
import {
  createDefaultStudioConfig,
  formatCaption,
  groupButtonsByRow,
  safeTelegramUrl,
  type MenuScreenId,
  type StudioConfig,
} from "./shared/studio.js";

export interface BotRuntimeEvent {
  id: string;
  at: string;
  telegramUserId: number;
  username: string;
  kind: "command" | "callback" | "message" | "relay" | "error";
  summary: string;
}

interface TelegramUserSession {
  screen: MenuScreenId;
  workspaceName: string;
  selectedChannelId: string | null;
}

interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  description?: string;
  result?: T;
}

export interface OutboundInlineButton {
  text: string;
  url?: string;
  callback_data?: string;
}

const sessions = new Map<number, TelegramUserSession>();
const runtimeEvents: BotRuntimeEvent[] = [];
let runtimeConfig: StudioConfig = createDefaultStudioConfig();

if (settings.supportUsername) {
  runtimeConfig.supportUsername = settings.supportUsername.replace(/^@/, "");
}
if (settings.announcementChannelUsername) {
  runtimeConfig.announcementChannelUsername = settings.announcementChannelUsername.replace(/^@/, "");
}
if (settings.defaultChannelSignature) {
  runtimeConfig.defaultChannelSignature = settings.defaultChannelSignature.replace(/\\n/g, "\n");
}

export function getRuntimeConfig(): StudioConfig {
  return runtimeConfig;
}

export function setRuntimeConfig(next: StudioConfig): void {
  runtimeConfig = next;
}

export function resetRuntimeConfig(): StudioConfig {
  runtimeConfig = createDefaultStudioConfig();
  return runtimeConfig;
}

export function recordRuntimeEvent(entry: Omit<BotRuntimeEvent, "id" | "at">): void {
  runtimeEvents.unshift({
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
  });
  if (runtimeEvents.length > 30) {
    runtimeEvents.length = 30;
  }
}

export function getRuntimeEvents(): BotRuntimeEvent[] {
  return runtimeEvents;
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
      { command: "start", description: "شروع و نمایش منوی اصلی ربات" },
      { command: "menu", description: "باز کردن پنل مدیریت کانال‌ها" },
      { command: "channels", description: "مشاهده کانال‌های متصل" },
      { command: "admin", description: "پنل مدیریت کل (فقط مدیر کل)" },
    ],
  });
  return res.ok;
}

export async function callTelegramApi<T = unknown>(
  method: string,
  payload?: Record<string, unknown>,
  timeoutMs = 12_000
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
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
      signal: controller.signal,
    });
    const data = (await res.json()) as TelegramApiResponse<T>;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        description: data.description || `Telegram API error (${res.status})`,
      };
    }
    return data;
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      description: timedOut
        ? "پاسخی از سرور تلگرام دریافت نشد (اتمام زمان انتظار)."
        : "برقراری ارتباط با سرور تلگرام ناموفق بود.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchDomesticRelays(options: {
  rawText: string;
  hasMedia: boolean;
  channel: StudioConfig["channels"][number];
  defaultSignature: string;
}): Promise<Array<{ messenger: string; ok: boolean; detail: string }>> {
  const { rawText, hasMedia, channel, defaultSignature } = options;
  const results: Array<{ messenger: string; ok: boolean; detail: string }> = [];

  const compatibleRelays: Array<{
    key: "bale" | "soroush";
    label: string;
    token: string;
    baseUrl: string;
  }> = [
    {
      key: "bale",
      label: "بله",
      token: settings.baleBotToken.trim(),
      baseUrl: "https://tapi.bale.ir",
    },
    {
      key: "soroush",
      label: "سروش پلاس",
      token: settings.soroushBotToken.trim(),
      baseUrl: "https://bot.splus.ir",
    },
  ];

  for (const target of compatibleRelays) {
    const cfg = channel.relays[target.key];
    if (!runtimeConfig.modules[target.key] || !cfg?.enabled || !cfg.target.trim()) continue;
    if (!target.token) {
      results.push({
        messenger: target.label,
        ok: false,
        detail: "توکن سرور این پیام‌رسان تنظیم نشده است.",
      });
      continue;
    }

    const formatted = formatCaption({
      rawText,
      channel,
      defaultChannelSignature: defaultSignature,
      messenger: target.key,
      hasMedia,
    });

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(
        `${target.baseUrl}/bot${encodeURIComponent(target.token)}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cfg.target.trim(),
            text: formatted.output,
            parse_mode: formatted.parseMode === "HTML" ? "HTML" : undefined,
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      results.push({
        messenger: target.label,
        ok: res.ok,
        detail: res.ok ? "ارسال شد" : `خطای درگاه (${res.status})`,
      });
    } catch {
      results.push({
        messenger: target.label,
        ok: false,
        detail: "خطای ارتباط با سرور پیام‌رسان",
      });
    }
  }

  for (const key of ["rubika", "eitaa", "igap"] as const) {
    const cfg = channel.relays[key];
    if (!runtimeConfig.modules[key] || !cfg?.enabled || !cfg.target.trim()) continue;
    const label = key === "rubika" ? "روبیکا" : key === "eitaa" ? "ایتا" : "آیگپ";
    results.push({
      messenger: label,
      ok: false,
      detail: "ارسال مستقیم این پیام‌رسان نیاز به سرویس انتقال اختصاصی دارد.",
    });
  }

  return results;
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

  const visible = screen.buttons.filter(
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
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined,
  });
}

interface TelegramUpdate {
  message?: {
    chat?: { id?: number; type?: string };
    from?: { id?: number; username?: string };
    text?: string;
    caption?: string;
  };
  callback_query?: {
    id?: string;
    data?: string;
    from?: { id?: number; username?: string };
    message?: { chat?: { id?: number } };
  };
}

export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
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

    const session = sessions.get(userId) ?? {
      screen: "pre_sub" as MenuScreenId,
      workspaceName: runtimeConfig.workspaceName,
      selectedChannelId: runtimeConfig.channels[0]?.id ?? null,
    };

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
          text: `شما هنوز در همه کانال‌ها عضو نشده‌اید: ${missing.join("، ")}`,
        });
      } else {
        session.screen = "workspace_naming";
        sessions.set(userId, session);
        await sendScreen(chatId, "workspace_naming");
      }
      return;
    }

    if (data === "sub:trial" || data === "sub:buy") {
      session.screen = "main_panel";
      sessions.set(userId, session);
      await sendScreen(
        chatId,
        "main_panel",
        data === "sub:trial" ? "اشتراک آزمایشی ۳ روزه فعال شد." : "درخواست اشتراک ثبت شد."
      );
      return;
    }

    if (data === "menu:channels") {
      const rows: OutboundInlineButton[][] = runtimeConfig.channels.map((ch) => [
        { text: ch.name, callback_data: `ch:open:${ch.id.slice(0, 48)}` },
      ]);
      rows.push([{ text: "بازگشت به صفحه اصلی", callback_data: "menu:home" }]);
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "کانال مورد نظر را برای مشاهده تنظیمات انتخاب کنید:",
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    if (data.startsWith("ch:open:")) {
      const chId = data.slice("ch:open:".length);
      const found = runtimeConfig.channels.find((c) => c.id === chId) ?? runtimeConfig.channels[0];
      session.selectedChannelId = found?.id ?? null;
      session.screen = "channel_menu";
      sessions.set(userId, session);
      await sendScreen(chatId, "channel_menu", found ? `<b>${found.name}</b> (${found.chatId})` : undefined);
      return;
    }

    if (data === "menu:home") {
      session.screen = "main_panel";
      sessions.set(userId, session);
      await sendScreen(chatId, "main_panel");
      return;
    }

    if (data === "menu:default_channels") {
      const defaults = runtimeConfig.channels.filter((c) => c.isDefault);
      const lines =
        defaults.length > 0
          ? defaults.map((c) => `• ${c.name} (${c.chatId})`).join("\n")
          : "کانال پیش‌فرضی انتخاب نشده است.";
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `کانال‌های پیش‌فرض فعال:\n${lines}`,
      });
      return;
    }

    if (data === "menu:messengers") {
      const names: Array<[keyof StudioConfig["modules"], string]> = [
        ["bale", "بله"],
        ["soroush", "سروش پلاس"],
        ["rubika", "روبیکا"],
        ["eitaa", "ایتا"],
        ["igap", "آیگپ"],
        ["transfer_bots", "ربات‌های انتقال"],
      ];
      const summary = names
        .map(([k, label]) => `${runtimeConfig.modules[k] ? "✅" : "⬜"} ${label}`)
        .join("\n");
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `وضعیت پیام‌رسان‌های داخلی:\n\n${summary}\n\nبرای تغییر، از پنل وب استفاده کنید.`,
      });
      return;
    }

    if (data === "menu:settings") {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `تنظیمات فضای کاری «${session.workspaceName}»\nربات اصلی: @${runtimeConfig.botUsername}\nکانال‌های متصل: ${runtimeConfig.channels.length}\nعضویت اجباری: ${runtimeConfig.forceSubscriptionEnabled ? "فعال" : "غیرفعال"}\n\nتمام تغییرات ذخیره‌شده در پنل وب به‌صورت زنده اینجا اعمال می‌شوند.`,
      });
      return;
    }

    if (data === "menu:help" || data === "onb:setup_guide") {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `راهنمای سریع ${runtimeConfig.botName}:\n۱. ربات @${runtimeConfig.botUsername} را در کانال تلگرام خود ادمین کنید.\n۲. کانال و قواعد پاکسازی را در پنل وب ثبت و ذخیره نمایید.\n۳. هر متنی را اینجا بفرستید یا از پنل وب منتشر کنید تا با فرمت و امضای اختصاصی هر کانال ارسال شود.`,
      });
      return;
    }

    if (data === "onb:intro") {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `<b>${runtimeConfig.botName}</b>\n${runtimeConfig.panelSubtitle}`,
        parse_mode: "HTML",
      });
      return;
    }

    if (data === "menu:reports") {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: `گزارش سریع:\n• تعداد کانال‌های فعال: ${runtimeConfig.channels.length}\n• رویدادهای اخیر ثبت‌شده: ${runtimeEvents.length}\n• بکاپ و گزارش دوره‌ای: ${runtimeConfig.reportBackupEnabled ? "فعال" : "غیرفعال"}`,
      });
      return;
    }

    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `دستور ${data} دریافت شد. برای مدیریت کامل این بخش از پنل وب استفاده کنید.`,
    });
    return;
  }

  const msg = update.message;
  const userId = msg?.from?.id;
  const chatId = msg?.chat?.id;
  const text = (msg?.text || msg?.caption || "").trim();
  if (!userId || !chatId || msg?.chat?.type !== "private" || !text) return;

  const username = msg.from?.username || String(userId);
  const session = sessions.get(userId) ?? {
    screen: "main_panel" as MenuScreenId,
    workspaceName: runtimeConfig.workspaceName,
    selectedChannelId: runtimeConfig.channels[0]?.id ?? null,
  };

  if (text === "/start") {
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/start" });
    const missing = await checkForceSubscription(userId);
    if (missing.length > 0) {
      session.screen = "force_sub";
      sessions.set(userId, session);
      await sendScreen(chatId, "force_sub");
      return;
    }
    session.screen = "workspace_naming";
    sessions.set(userId, session);
    await sendScreen(chatId, "workspace_naming");
    return;
  }

  if (text === "/menu") {
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/menu" });
    session.screen = "main_panel";
    sessions.set(userId, session);
    await sendScreen(chatId, "main_panel");
    return;
  }

  if (text === "/channels") {
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/channels" });
    const lines =
      runtimeConfig.channels.length > 0
        ? runtimeConfig.channels
            .map((c) => `• ${c.name} (${c.chatId})${c.isDefault ? " — پیش‌فرض" : ""}`)
            .join("\n")
        : "هنوز کانالی ثبت نشده است.";
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: `کانال‌های متصل:\n${lines}`,
    });
    return;
  }

  if (text === "/admin") {
    recordRuntimeEvent({ telegramUserId: userId, username, kind: "command", summary: "/admin" });
    if (!isAuthorizedTelegramAdmin(userId)) {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        text: "دسترسی به پنل مدیریت پلتفرم فقط برای مدیر کل مجاز است.",
      });
      return;
    }
    session.screen = "platform_admin";
    sessions.set(userId, session);
    await sendScreen(chatId, "platform_admin");
    return;
  }

  if (session.screen === "workspace_naming") {
    session.workspaceName = text.slice(0, 80);
    session.screen = "pre_sub";
    sessions.set(userId, session);
    recordRuntimeEvent({
      telegramUserId: userId,
      username,
      kind: "message",
      summary: `نام‌گذاری فضای کاری: ${session.workspaceName}`,
    });
    await sendScreen(chatId, "pre_sub", `فضای کاری «${session.workspaceName}» ثبت شد.`);
    return;
  }

  const missing = await checkForceSubscription(userId);
  if (missing.length > 0) {
    session.screen = "force_sub";
    sessions.set(userId, session);
    await sendScreen(chatId, "force_sub");
    return;
  }

  const defaults = runtimeConfig.channels.filter((c) => c.isDefault);
  const targets = defaults.length > 0 ? defaults : runtimeConfig.channels.slice(0, 1);
  recordRuntimeEvent({
    telegramUserId: userId,
    username,
    kind: "message",
    summary: `ارسال پیام به ${targets.length} کانال پیش‌فرض`,
  });

  const reportLines: string[] = [];
  for (const ch of targets) {
    const formatted = formatCaption({
      rawText: text,
      channel: ch,
      defaultChannelSignature: runtimeConfig.defaultChannelSignature,
      messenger: "telegram",
      hasMedia: false,
    });
    const sent = await callTelegramApi<{ message_id?: number }>("sendMessage", {
      chat_id: ch.chatId,
      text: formatted.output,
      parse_mode: formatted.parseMode === "HTML" ? "HTML" : undefined,
      disable_notification: Boolean(ch.silentMode),
      disable_web_page_preview: Boolean(ch.disableWebPagePreview),
    });
    if (sent.ok) {
      reportLines.push(`• ${ch.name}: منتشر شد (#${sent.result?.message_id ?? "-"})`);
      const relays = await dispatchDomesticRelays({
        rawText: text,
        hasMedia: false,
        channel: ch,
        defaultSignature: runtimeConfig.defaultChannelSignature,
      });
      for (const r of relays) {
        reportLines.push(`  ↳ ${r.messenger}: ${r.detail}`);
      }
    } else {
      reportLines.push(`• ${ch.name}: خطا (${sent.description})`);
    }
  }

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: reportLines.join("\n"),
  });
}
