export const SUPER_ADMIN_EMAIL = "akhbarefarsi.ir@gmail.com";
export const SUPER_ADMIN_PHONE = "09333129698";
export const SUPER_ADMIN_PHONE_E164 = "+989333129698";
export const DEFAULT_BOT_USERNAME = "Ai_modir_bot";
export const DEFAULT_PANEL_SUBTITLE =
  "مدیریت یکپارچهٔ کانال‌های تلگرام و پیام‌رسان‌های داخلی از یک پنل وب";

export type MessengerKey = "telegram" | "rubika" | "bale" | "eitaa" | "soroush" | "igap";
export type DomesticMessengerKey = Exclude<MessengerKey, "telegram">;
export type RemovalScope = "line" | "match";
export type QueueMode = "IMMEDIATE" | "SCHEDULED" | "RECURRING" | "DRAFT";
export type WatermarkPosition =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left"
  | "center";
export type ChannelFontPreset = "default" | "vazirmatn_bold" | "vazirmatn_medium" | "mono";

export type NamedRuleKey =
  | "telegramIds"
  | "hashtags"
  | "internalLinks"
  | "externalLinks"
  | "internalHyperlinks"
  | "externalHyperlinks";

export type MenuScreenId =
  | "force_sub"
  | "workspace_naming"
  | "pre_sub"
  | "main_panel"
  | "channel_menu"
  | "platform_admin";

export interface NamedCleanupRule {
  enabled: boolean;
  scope: RemovalScope;
}

export interface CustomCleanupRule {
  id: string;
  label: string;
  pattern: string;
  isRegex: boolean;
  scope: RemovalScope;
  enabled: boolean;
}

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  position: WatermarkPosition;
  opacity: number;
}

export interface ChannelCleanupConfig {
  generalBundle: boolean;
  rules: Record<NamedRuleKey, NamedCleanupRule>;
  customRules: CustomCleanupRule[];
}

export interface ChannelConfig {
  id: string;
  name: string;
  chatId: string;
  isDefault: boolean;
  queueMode: QueueMode;
  useDefaultSignature: boolean;
  signature: string;
  cleanup: ChannelCleanupConfig;
  watermark: WatermarkConfig;
  fontPreset?: ChannelFontPreset;
  silentMode?: boolean;
  disableWebPagePreview?: boolean;
  relays: Record<DomesticMessengerKey, { enabled: boolean; target: string }>;
}

export interface ForceSubChannel {
  id: string;
  title: string;
  usernameOrLink: string;
  enabled: boolean;
  simulatedJoined: boolean;
}

export interface BotButtonItem {
  id: string;
  label: string;
  callback: string;
  row: number;
  enabled: boolean;
  urlKind?: "support" | "announcement";
  targetScreen?: MenuScreenId;
  moduleGate?: DomesticMessengerKey | "transfer_bots";
}

export interface MenuScreenConfig {
  id: MenuScreenId;
  title: string;
  message: string;
  buttons: BotButtonItem[];
}

export interface StudioConfig {
  botName: string;
  botUsername: string;
  panelSubtitle: string;
  adminPhone: string;
  adminTelegramId: string;
  workspaceName: string;
  supportUsername: string;
  announcementChannelUsername: string;
  defaultChannelSignature: string;
  forceSubscriptionEnabled: boolean;
  reportBackupEnabled: boolean;
  modules: Record<DomesticMessengerKey | "transfer_bots", boolean>;
  forceSubChannels: ForceSubChannel[];
  channels: ChannelConfig[];
  screens: Record<MenuScreenId, MenuScreenConfig>;
  sampleCaption: string;
  includeSamplePhoto: boolean;
}

export interface FormatResult {
  output: string;
  parseMode: "HTML" | "plain";
  appliedRules: string[];
  messengerNote: string | null;
}

export const MESSENGER_META: Record<
  MessengerKey,
  { nameFa: string; supportsMediaHtml: boolean; note: string | null }
> = {
  telegram: { nameFa: "تلگرام", supportsMediaHtml: true, note: null },
  rubika: {
    nameFa: "روبیکا",
    supportsMediaHtml: false,
    note: "در روبیکا کپشن روی عکس/ویدیو به‌صورت متن ساده ارسال می‌شود (متد sendFile فرمت‌دهی Metadata را نمی‌پذیرد).",
  },
  bale: {
    nameFa: "بله",
    supportsMediaHtml: true,
    note: "سازگار با فرمت‌بندی Bot API تلگرام.",
  },
  eitaa: {
    nameFa: "ایتا",
    supportsMediaHtml: true,
    note: "هایپرلینک‌ها برای سازگاری با ایتایار به متن به‌همراه نشانی تبدیل می‌شوند.",
  },
  soroush: {
    nameFa: "سروش پلاس",
    supportsMediaHtml: true,
    note: "سازگار با فرمت‌بندی Bot API تلگرام.",
  },
  igap: {
    nameFa: "آیگپ",
    supportsMediaHtml: true,
    note: "فرمت متن با مکانیزم اختصاصی TextSigns حفظ می‌شود.",
  },
};

export const DOMESTIC_MESSENGERS: DomesticMessengerKey[] = [
  "rubika",
  "bale",
  "eitaa",
  "soroush",
  "igap",
];

export const NAMED_RULE_META: Record<
  NamedRuleKey,
  { label: string; description: string }
> = {
  telegramIds: {
    label: "آیدی‌های تلگرام",
    description: "شناسه‌هایی مانند @channel_name",
  },
  hashtags: {
    label: "هشتگ‌ها",
    description: "عبارات دارای # مانند #اخبار_فوری",
  },
  internalLinks: {
    label: "لینک‌های داخلی تلگرام",
    description: "نشانی‌های مستقیم t.me و telegram.me",
  },
  externalLinks: {
    label: "لینک‌های خارجی",
    description: "سایر نشانی‌های https:// و http://",
  },
  internalHyperlinks: {
    label: "هایپرلینک‌های داخلی",
    description: "پیوندهای HTML به مقصد t.me",
  },
  externalHyperlinks: {
    label: "هایپرلینک‌های خارجی",
    description: "پیوندهای HTML به وب‌سایت‌های بیرون تلگرام",
  },
};

export const QUEUE_MODE_LABELS: Record<QueueMode, string> = {
  IMMEDIATE: "فوری",
  SCHEDULED: "زمان‌دار",
  RECURRING: "دوره‌ای",
  DRAFT: "پیش‌نویس",
};

export const WATERMARK_POSITION_LABELS: Record<WatermarkPosition, string> = {
  "bottom-right": "پایین راست",
  "bottom-left": "پایین چپ",
  "top-right": "بالا راست",
  "top-left": "بالا چپ",
  center: "مرکز",
};

export const CHANNEL_FONT_LABELS: Record<ChannelFontPreset, string> = {
  default: "پیش‌فرض پلتفرم",
  vazirmatn_bold: "وزیرمتن ضخیم (تیتر خبری)",
  vazirmatn_medium: "وزیرمتن متوسط (متن رسمی)",
  mono: "تک‌عرض (فنی و کد)",
};

export const SCREEN_ORDER: MenuScreenId[] = [
  "force_sub",
  "workspace_naming",
  "pre_sub",
  "main_panel",
  "channel_menu",
  "platform_admin",
];

export const DEFAULT_SAMPLE_CAPTION = `<b>گزارش ویژه: به‌روزرسانی جدید سرویس‌های ابری منتشر شد</b>

نسخه تازه با تمرکز بر <i>پایداری صف انتشار</i> و کاهش تاخیر در ارسال هم‌زمان محتوا به پیام‌رسان‌ها در دسترس مدیران کانال‌ها قرار گرفت.

برای خواندن جزئیات فنی به <a href="https://example.com/release-notes">صفحه انتشار نسخه</a> یا <a href="https://t.me/sample_source/412">پست مرجع</a> سر بزنید.
منبع: تحریریه فناوری
ادامه مطلب در: https://example.com/more
https://t.me/other_channel
#فناوری #مدیریت_کانال
@source_channel`;

export function createDefaultCleanup(): ChannelCleanupConfig {
  return {
    generalBundle: true,
    rules: {
      telegramIds: { enabled: true, scope: "line" },
      hashtags: { enabled: true, scope: "match" },
      internalLinks: { enabled: true, scope: "line" },
      externalLinks: { enabled: true, scope: "line" },
      internalHyperlinks: { enabled: true, scope: "match" },
      externalHyperlinks: { enabled: true, scope: "match" },
    },
    customRules: [],
  };
}

export function createDefaultChannel(
  id: string,
  name: string,
  chatId: string,
  isDefault = false
): ChannelConfig {
  return {
    id,
    name,
    chatId,
    isDefault,
    queueMode: "IMMEDIATE",
    useDefaultSignature: true,
    signature: "",
    cleanup: createDefaultCleanup(),
    watermark: {
      enabled: true,
      text: chatId.startsWith("@") ? chatId : name,
      position: "bottom-left",
      opacity: 75,
    },
    fontPreset: "default",
    silentMode: false,
    disableWebPagePreview: false,
    relays: {
      rubika: { enabled: false, target: "" },
      bale: { enabled: false, target: "" },
      eitaa: { enabled: false, target: "" },
      soroush: { enabled: false, target: "" },
      igap: { enabled: false, target: "" },
    },
  };
}

export function createDefaultStudioConfig(): StudioConfig {
  return {
    botName: "دستیار مدیر پلاس",
    botUsername: DEFAULT_BOT_USERNAME,
    panelSubtitle: DEFAULT_PANEL_SUBTITLE,
    adminPhone: SUPER_ADMIN_PHONE,
    adminTelegramId: "",
    workspaceName: "رسانه نمونه",
    supportUsername: "dastyar_support",
    announcementChannelUsername: "dastyar_news",
    defaultChannelSignature: "—\nمدیریت‌شده با <b>@Ai_modir_bot</b>",
    forceSubscriptionEnabled: true,
    reportBackupEnabled: true,
    modules: {
      rubika: true,
      bale: true,
      eitaa: true,
      soroush: true,
      igap: true,
      transfer_bots: true,
    },
    forceSubChannels: [
      {
        id: "fsub-1",
        title: "کانال اطلاع‌رسانی دستیار",
        usernameOrLink: "dastyar_news",
        enabled: true,
        simulatedJoined: false,
      },
    ],
    channels: [
      createDefaultChannel("ch-main", "کانال اصلی اخبار", "@akhbarefarsi_demo", true),
    ],
    screens: {
      force_sub: {
        id: "force_sub",
        title: "عضویت اجباری",
        message:
          "برای استفاده از امکانات ربات، ابتدا در کانال زیر عضو شوید و سپس دکمه «✅ عضو شدم» را بزنید.",
        buttons: [
          {
            id: "btn-fsub-check",
            label: "✅ عضو شدم",
            callback: "fsub:check",
            row: 1,
            enabled: true,
          },
        ],
      },
      workspace_naming: {
        id: "workspace_naming",
        title: "نام‌گذاری فضای کاری",
        message:
          "عضویت شما تایید شد. لطفاً یک نام برای فضای کاری (رسانه یا کسب‌وکار) خود ارسال کنید:",
        buttons: [],
      },
      pre_sub: {
        id: "pre_sub",
        title: "منوی پیش از اشتراک",
        message:
          "خوش آمدید! فضای کاری شما ساخته شد. برای شروع، اشتراک آزمایشی رایگان را فعال کنید یا یکی از گزینه‌های زیر را برگزینید.",
        buttons: [
          {
            id: "pre-1",
            label: "آموزش راه‌اندازی ربات",
            callback: "onb:setup_guide",
            row: 1,
            enabled: true,
          },
          {
            id: "pre-2",
            label: "معرفی ربات",
            callback: "onb:intro",
            row: 2,
            enabled: true,
          },
          {
            id: "pre-3",
            label: "اشتراک تستی ۳ روزه - رایگان",
            callback: "sub:trial",
            row: 3,
            enabled: true,
            targetScreen: "main_panel",
          },
          {
            id: "pre-4",
            label: "خرید اشتراک",
            callback: "sub:buy",
            row: 3,
            enabled: true,
            targetScreen: "main_panel",
          },
          {
            id: "pre-5",
            label: "ارتباط با پشتیبانی",
            callback: "url:support",
            row: 4,
            enabled: true,
            urlKind: "support",
          },
          {
            id: "pre-6",
            label: "کانال اطلاع‌رسانی ربات",
            callback: "url:announcement",
            row: 5,
            enabled: true,
            urlKind: "announcement",
          },
        ],
      },
      main_panel: {
        id: "main_panel",
        title: "منوی اصلی ربات",
        message:
          "پنل مدیریت فعال است. می‌توانید هر پیام، عکس یا ویدیویی را مستقیم همینجا بفرستید تا طبق تنظیمات کانال پیش‌فرض آماده شود، یا از منوی زیر اقدام کنید.",
        buttons: [
          { id: "m-1", label: "آموزش کار با ربات", callback: "menu:help", row: 1, enabled: true },
          {
            id: "m-2",
            label: "مدیریت کانال‌ها",
            callback: "menu:channels",
            row: 2,
            enabled: true,
            targetScreen: "channel_menu",
          },
          {
            id: "m-3",
            label: "انتخاب کانال‌های پیش‌فرض",
            callback: "menu:default_channels",
            row: 2,
            enabled: true,
          },
          { id: "m-4", label: "مدیریت ادمین‌ها", callback: "menu:admins", row: 3, enabled: true },
          { id: "m-5", label: "وضعیت اعتبار", callback: "menu:subscription", row: 3, enabled: true },
          { id: "m-6", label: "گزارش‌ها", callback: "menu:reports", row: 4, enabled: true },
          {
            id: "m-7",
            label: "پشتیبانی",
            callback: "url:support",
            row: 4,
            enabled: true,
            urlKind: "support",
          },
          {
            id: "m-8",
            label: "کانال اطلاع‌رسانی ربات",
            callback: "url:announcement",
            row: 5,
            enabled: true,
            urlKind: "announcement",
          },
          {
            id: "m-9",
            label: "پیام‌رسان‌های داخلی",
            callback: "menu:messengers",
            row: 5,
            enabled: true,
          },
          { id: "m-10", label: "تنظیمات", callback: "menu:settings", row: 6, enabled: true },
        ],
      },
      channel_menu: {
        id: "channel_menu",
        title: "تنظیمات کانال",
        message: "بخش مورد نظر برای پیکربندی اختصاصی این کانال را انتخاب کنید:",
        buttons: [
          { id: "c-1", label: "امضا و قالب محتوا", callback: "chcfg:signature", row: 1, enabled: true },
          { id: "c-2", label: "واترمارک/لوگو", callback: "chcfg:watermark", row: 1, enabled: true },
          {
            id: "c-3",
            label: "پاکسازی و قالب‌بندی متن",
            callback: "chcfg:custom_rules",
            row: 2,
            enabled: true,
          },
          {
            id: "c-4",
            label: "پاکسازی پیش‌فرض متن",
            callback: "chcfg:default_rules",
            row: 2,
            enabled: true,
          },
          {
            id: "c-5",
            label: "اتصال به روبیکا",
            callback: "chcfg:rubika",
            row: 3,
            enabled: true,
            moduleGate: "rubika",
          },
          {
            id: "c-6",
            label: "اتصال به بله",
            callback: "chcfg:bale",
            row: 3,
            enabled: true,
            moduleGate: "bale",
          },
          {
            id: "c-7",
            label: "اتصال به ایتا",
            callback: "chcfg:eitaa",
            row: 4,
            enabled: true,
            moduleGate: "eitaa",
          },
          {
            id: "c-8",
            label: "اتصال به سروش پلاس",
            callback: "chcfg:soroush",
            row: 4,
            enabled: true,
            moduleGate: "soroush",
          },
          {
            id: "c-9",
            label: "اتصال به آیگپ",
            callback: "chcfg:igap",
            row: 5,
            enabled: true,
            moduleGate: "igap",
          },
          {
            id: "c-10",
            label: "ربات‌های انتقال",
            callback: "chtb:list",
            row: 5,
            enabled: true,
            moduleGate: "transfer_bots",
          },
          { id: "c-11", label: "فونت این کانال", callback: "chcfg:font", row: 6, enabled: true },
          { id: "c-12", label: "صف انتشار", callback: "chcfg:queue", row: 6, enabled: true },
          {
            id: "c-back",
            label: "بازگشت به صفحه اصلی",
            callback: "menu:home",
            row: 7,
            enabled: true,
            targetScreen: "main_panel",
          },
        ],
      },
      platform_admin: {
        id: "platform_admin",
        title: "پنل ادمین (/admin)",
        message: "پنل مدیریت سطح پلتفرم — عملیات حساس در گزارش ممیزی ثبت می‌شوند.",
        buttons: [
          { id: "a-1", label: "داشبورد آمار", callback: "padmin:dashboard", row: 1, enabled: true },
          { id: "a-2", label: "کاربران", callback: "padmin:users", row: 1, enabled: true },
          { id: "a-3", label: "فضاهای کاری", callback: "padmin:workspaces", row: 2, enabled: true },
          { id: "a-4", label: "پلن‌ها", callback: "padmin:plans", row: 2, enabled: true },
          { id: "a-5", label: "پرداخت‌ها", callback: "padmin:payments", row: 3, enabled: true },
          { id: "a-6", label: "ماژول‌ها و ویژگی‌ها", callback: "padmin:modules", row: 3, enabled: true },
          { id: "a-7", label: "🔒 عضویت اجباری", callback: "padmin:fsub_list", row: 4, enabled: true },
          { id: "a-8", label: "🔐 امنیت دو مرحله‌ای", callback: "padmin:2fa", row: 4, enabled: true },
          {
            id: "a-9",
            label: "🗄 بکاپ و گزارش",
            callback: "padmin:report_backup",
            row: 5,
            enabled: true,
          },
          { id: "a-10", label: "ممیزی و پایش", callback: "padmin:monitoring", row: 5, enabled: true },
        ],
      },
    },
    sampleCaption: DEFAULT_SAMPLE_CAPTION,
    includeSamplePhoto: true,
  };
}

export function safeTelegramUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^@?[a-zA-Z0-9_]{3,32}$/.test(value)) {
    return `https://t.me/${value.replace(/^@/, "")}`;
  }
  return safeExternalUrl(value);
}

export function safeExternalUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isValidTelegramChatId(raw: string): boolean {
  const value = raw.trim();
  return /^@[a-zA-Z0-9_]{5,32}$/.test(value) || /^-?\d{5,20}$/.test(value);
}

function applyPattern(
  text: string,
  regex: RegExp,
  scope: RemovalScope,
  label: string,
  applied: Set<string>,
  replacement = ""
): string {
  const lines = text.split("\n");
  const nextLines: string[] = [];

  for (const line of lines) {
    regex.lastIndex = 0;
    if (!regex.test(line)) {
      nextLines.push(line);
      continue;
    }
    applied.add(label);
    if (scope === "line") {
      continue;
    }
    regex.lastIndex = 0;
    const cleaned = line.replace(regex, replacement).replace(/[ \t]{2,}/g, " ").trim();
    if (cleaned.length > 0) {
      nextLines.push(cleaned);
    }
  }

  return nextLines.join("\n");
}

function stripHtmlTags(text: string): string {
  return text.replace(/<\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre|a(?:\s+[^>]*)?)>/gi, "");
}

function escapeRegexLiteral(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function formatCaption(options: {
  rawText: string;
  channel: ChannelConfig;
  defaultChannelSignature: string;
  messenger: MessengerKey;
  hasMedia: boolean;
}): FormatResult {
  const { channel, defaultChannelSignature, messenger, hasMedia } = options;
  const applied = new Set<string>();
  let text = options.rawText.replace(/\r\n/g, "\n");
  const { generalBundle, rules, customRules } = channel.cleanup;

  if (rules.internalHyperlinks.enabled) {
    text = applyPattern(
      text,
      /<a\s+href=["']https?:\/\/(?:t\.me|telegram\.me)\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi,
      rules.internalHyperlinks.scope,
      NAMED_RULE_META.internalHyperlinks.label,
      applied,
      ""
    );
  }

  if (rules.externalHyperlinks.enabled) {
    text = applyPattern(
      text,
      /<a\s+href=["']https?:\/\/(?!(?:t\.me|telegram\.me)\b)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi,
      rules.externalHyperlinks.scope,
      NAMED_RULE_META.externalHyperlinks.label,
      applied,
      ""
    );
  }

  if (generalBundle) {
    const before = text;
    const lines = text.split("\n");
    const filtered = lines.filter((line) => {
      const trimmed = stripHtmlTags(line).trim();
      if (/^(?:منبع|مأخذ|گزارش از)\s*[:：]/.test(trimmed)) return false;
      if (/^ادامه\s*مطلب/.test(trimmed)) return false;
      return true;
    });
    while (filtered.length > 0) {
      const tail = stripHtmlTags(filtered[filtered.length - 1]).trim();
      if (tail === "") {
        filtered.pop();
        continue;
      }
      if (/^(?:@[a-zA-Z0-9_]{3,32}|https?:\/\/\S+)$/.test(tail)) {
        filtered.pop();
        continue;
      }
      break;
    }
    text = filtered.join("\n");
    if (text !== before) {
      applied.add("بسته قواعد عمومی");
    }
  }

  if (rules.internalLinks.enabled) {
    text = applyPattern(
      text,
      /https?:\/\/(?:t\.me|telegram\.me)\/\S+/gi,
      rules.internalLinks.scope,
      NAMED_RULE_META.internalLinks.label,
      applied
    );
  }

  if (rules.externalLinks.enabled) {
    text = applyPattern(
      text,
      /(?<!href=["'])https?:\/\/(?!(?:t\.me|telegram\.me)\b)[^\s"'<>]+/gi,
      rules.externalLinks.scope,
      NAMED_RULE_META.externalLinks.label,
      applied
    );
  }

  if (rules.telegramIds.enabled) {
    text = applyPattern(
      text,
      /(?<![a-zA-Z0-9._%+-])@[a-zA-Z0-9_]{3,32}\b/g,
      rules.telegramIds.scope,
      NAMED_RULE_META.telegramIds.label,
      applied
    );
  }

  if (rules.hashtags.enabled) {
    text = applyPattern(
      text,
      /#[\p{L}\p{N}_]+/gu,
      rules.hashtags.scope,
      NAMED_RULE_META.hashtags.label,
      applied
    );
  }

  for (const rule of customRules) {
    if (!rule.enabled || !rule.pattern.trim() || rule.pattern.length > 160) continue;
    try {
      const compiled = rule.isRegex
        ? new RegExp(rule.pattern, "giu")
        : new RegExp(escapeRegexLiteral(rule.pattern), "giu");
      text = applyPattern(
        text,
        compiled,
        rule.scope,
        rule.label.trim() || "قاعده سفارشی",
        applied
      );
    } catch {
      // Ignore syntactically invalid user regex during live typing.
    }
  }

  text = text
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const signature = (
    channel.useDefaultSignature ? defaultChannelSignature : channel.signature
  ).trim();

  if (signature) {
    text = text ? `${text}\n\n${signature}` : signature;
  }

  let parseMode: "HTML" | "plain" = "HTML";
  if (messenger === "rubika" && hasMedia) {
    text = text.replace(
      /<a\s+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      "$2 ($1)"
    );
    text = stripHtmlTags(text);
    parseMode = "plain";
  } else if (messenger === "eitaa") {
    text = text.replace(
      /<a\s+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      "$2 — $1"
    );
  }

  return {
    output: text,
    parseMode,
    appliedRules: Array.from(applied),
    messengerNote:
      messenger === "rubika" && !hasMedia
        ? "پیام متنی مستقل در روبیکا با حفظ فرمت Metadata ارسال می‌شود."
        : MESSENGER_META[messenger].note,
  };
}

export function groupButtonsByRow(buttons: BotButtonItem[]): BotButtonItem[][] {
  const map = new Map<number, BotButtonItem[]>();
  for (const btn of buttons) {
    if (!btn.enabled) continue;
    const list = map.get(btn.row) ?? [];
    list.push(btn);
    map.set(btn.row, list);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a - b)
    .map(([, items]) => items);
}
