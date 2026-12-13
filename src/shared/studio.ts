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
  | "center"
  | "random";
export type FixedWatermarkPosition = Exclude<WatermarkPosition, "random">;
export const FIXED_WATERMARK_POSITIONS: FixedWatermarkPosition[] = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
  "center",
];
export type WatermarkMode = "text" | "image";
export type SignaturePosition = "start" | "middle" | "end";
export type MediaPosition = "top" | "bottom";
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
  mode?: WatermarkMode;
  text: string;
  imageDataUrl?: string;
  position: WatermarkPosition;
  opacity: number;
  size?: number;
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
  signaturePosition?: SignaturePosition;
  mediaPosition?: MediaPosition;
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

export interface BotSubmenuConfig {
  id: string;
  triggerCallback: string;
  title: string;
  message: string;
  buttons: BotButtonItem[];
}

export interface MenuScreenConfig {
  id: MenuScreenId;
  title: string;
  message: string;
  buttons: BotButtonItem[];
  submenus?: BotSubmenuConfig[];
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
  "bale",
  "soroush",
  "eitaa",
  "rubika",
  "igap",
];

export interface DomesticMessengerGuide {
  key: DomesticMessengerKey;
  nameFa: string;
  emoji: string;
  mode: "direct_api" | "transfer_bot";
  modeLabel: string;
  envName: string;
  apiHost: string;
  botCreatorHint: string;
  targetPlaceholder: string;
  targetHelp: string;
  formattingSummary: string;
  mediaSummary: string;
  steps: string[];
}

export const DOMESTIC_MESSENGER_GUIDES: DomesticMessengerGuide[] = [
  {
    key: "bale",
    nameFa: "بله",
    emoji: "🟢",
    mode: "direct_api",
    modeLabel: "ارسال مستقیم (Bot API)",
    envName: "BALE_BOT_TOKEN",
    apiHost: "tapi.bale.ir",
    botCreatorHint: "@BotFather در پیام‌رسان بله",
    targetPlaceholder: "@my_bale_channel یا شناسه عددی",
    targetHelp: "نام کاربری کانال عمومی با @ یا شناسه عددی چت/کانال بله",
    formattingSummary: "کامل (HTML سازگار با تلگرام)",
    mediaSummary: "عکس، ویدیو و کپشن کامل",
    steps: [
      "در پیام‌رسان بله وارد ربات @BotFather شوید و با دستور /newbot یک ربات جدید بسازید.",
      "توکن دریافتی را در تنظیمات پروژه (Settings → Secrets) با نام BALE_BOT_TOKEN ذخیره کنید (فقط مدیر کل).",
      "ربات ساخته‌شده را در کانال مقصد بله اضافه کرده و دسترسی ارسال پیام (ادمین) به آن بدهید.",
      "در تب «کانال‌ها» (یا منوی تنظیمات همان کانال در ربات تلگرام)، شناسه کانال بله را وارد و ذخیره کنید.",
    ],
  },
  {
    key: "soroush",
    nameFa: "سروش پلاس",
    emoji: "🔵",
    mode: "direct_api",
    modeLabel: "ارسال مستقیم (Bot API)",
    envName: "SOROUSH_BOT_TOKEN",
    apiHost: "bot.splus.ir",
    botCreatorHint: "@botfather در سروش پلاس",
    targetPlaceholder: "@my_soroush_channel یا شناسه عددی",
    targetHelp: "نام کاربری کانال سروش پلاس با @ یا شناسه عددی مقصد",
    formattingSummary: "کامل (HTML سازگار با تلگرام)",
    mediaSummary: "عکس، ویدیو و کپشن کامل",
    steps: [
      "در سروش پلاس وارد بازوساز (@botfather) شوید و یک بازوی جدید ایجاد کنید.",
      "توکن دریافتی را در تنظیمات پروژه (Settings → Secrets) با نام SOROUSH_BOT_TOKEN ذخیره کنید (فقط مدیر کل).",
      "بازو را به کانال سروش پلاس خود اضافه کرده و به‌عنوان مدیر با مجوز انتشار تنظیم نمایید.",
      "در تب «کانال‌ها» (یا داخل @ai_modir_bot ← مدیریت کانال‌ها)، آی‌دی مقصد سروش پلاس را ثبت و فعال کنید.",
    ],
  },
  {
    key: "eitaa",
    nameFa: "ایتا",
    emoji: "🟠",
    mode: "transfer_bot",
    modeLabel: "از طریق ایتایار / ربات انتقال",
    envName: "EITAA_BOT_TOKEN",
    apiHost: "eitaayar.ir",
    botCreatorHint: "پنل رسمی eitaayar.ir",
    targetPlaceholder: "نام کاربری کانال ایتا (بدون @ یا با @)",
    targetHelp: "آی‌دی ثبت‌شده در پنل ایتایار یا شناسه عددی کانال",
    formattingSummary: "سازگار با ایتایار (تبدیل هایپرلینک به متن + نشانی)",
    mediaSummary: "کامل از طریق سرویس انتقال",
    steps: [
      "وارد سایت رسمی eitaayar.ir شوید و با شماره ادمین کانال، توکن اختصاصی ایتایار را دریافت کنید.",
      "کانال مقصد را داخل پنل ایتایار ثبت و ربات ایتایار را در کانال خود ادمین کنید.",
      "توکن را در Secrets با نام EITAA_BOT_TOKEN ذخیره و سرویس انتقال اختصاصی (Worker) را متصل کنید.",
      "شناسه کانال ایتا را در تنظیمات همان کانال وارد کنید تا پس از هر انتشار تلگرام، هم‌زمان ارسال شود.",
    ],
  },
  {
    key: "rubika",
    nameFa: "روبیکا",
    emoji: "🟣",
    mode: "transfer_bot",
    modeLabel: "از طریق ربات انتقال اختصاصی",
    envName: "RUBIKA_BOT_TOKEN",
    apiHost: "messenger-relay",
    botCreatorHint: "سرویس ربات انتقال روبیکا",
    targetPlaceholder: "@my_rubika_channel یا GUID کانال",
    targetHelp: "نام کاربری یا شناسه GUID کانال در روبیکا",
    formattingSummary: "متن مستقل با فرمت؛ کپشن روی عکس/ویدیو به‌صورت ساده",
    mediaSummary: "ارسال از طریق ربات انتقال (محدودیت متد sendFile)",
    steps: [
      "ربات یا نشست رسمی روبیکا را در سرویس انتقال اختصاصی (Worker) آماده کنید و توکن را دریافت نمایید.",
      "توکن را در Secrets با نام RUBIKA_BOT_TOKEN قرار دهید.",
      "ربات را در کانال روبیکا با مجوز انتشار پیام ادمین کنید.",
      "آی‌دی یا GUID کانال روبیکا را در تنظیمات کانال ثبت کنید (تبدیل خودکار کپشن برای عکس/ویدیو انجام می‌شود).",
    ],
  },
  {
    key: "igap",
    nameFa: "آیگپ",
    emoji: "🟩",
    mode: "transfer_bot",
    modeLabel: "از طریق ربات انتقال (TextSigns)",
    envName: "IGAP_BOT_TOKEN",
    apiHost: "igap-relay",
    botCreatorHint: "بات‌ساز رسمی آیگپ",
    targetPlaceholder: "@my_igap_channel یا شناسه اتاق",
    targetHelp: "شناسه اتاق یا نام کاربری کانال در آیگپ",
    formattingSummary: "حفظ فرمت متن با TextSigns",
    mediaSummary: "پروتکل Protobuf از طریق ربات انتقال",
    steps: [
      "در آیگپ از طریق بات‌ساز رسمی، ربات جدید بسازید و کلید/توکن آن را بگیرید.",
      "توکن را در Secrets با نام IGAP_BOT_TOKEN ثبت کرده و سرویس انتقال اختصاصی را متصل کنید.",
      "ربات را در کانال مقصد آیگپ با دسترسی انتشار ادمین نمایید.",
      "آی‌دی کانال را در تب «کانال‌ها» یا منوی کانال در ربات تلگرام ذخیره کنید.",
    ],
  },
];

export const DOMESTIC_GUIDE_MAP: Record<DomesticMessengerKey, DomesticMessengerGuide> = {
  bale: DOMESTIC_MESSENGER_GUIDES[0],
  soroush: DOMESTIC_MESSENGER_GUIDES[1],
  eitaa: DOMESTIC_MESSENGER_GUIDES[2],
  rubika: DOMESTIC_MESSENGER_GUIDES[3],
  igap: DOMESTIC_MESSENGER_GUIDES[4],
};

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
  random: "تصادفی (رندم)",
};

export function resolveWatermarkPosition(
  position: WatermarkPosition,
  seed = 0
): FixedWatermarkPosition {
  if (position !== "random") return position;
  return FIXED_WATERMARK_POSITIONS[Math.abs(seed) % FIXED_WATERMARK_POSITIONS.length];
}

export function isValidWatermarkImageUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (value.length > 80_000) return false;
  return (
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value) ||
    /^https:\/\/.+/.test(value)
  );
}

export const CHANNEL_FONT_LABELS: Record<ChannelFontPreset, string> = {
  default: "پیش‌فرض پلتفرم",
  vazirmatn_bold: "وزیرمتن ضخیم (تیتر خبری)",
  vazirmatn_medium: "وزیرمتن متوسط (متن رسمی)",
  mono: "تک‌عرض (فنی و کد)",
};

export const SIGNATURE_POSITION_LABELS: Record<SignaturePosition, string> = {
  start: "ابتدای متن",
  middle: "وسط متن",
  end: "انتهای متن",
};

export const MEDIA_POSITION_LABELS: Record<MediaPosition, string> = {
  top: "بالای متن",
  bottom: "پایین متن",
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
    signaturePosition: "end",
    mediaPosition: "top",
    cleanup: createDefaultCleanup(),
    watermark: {
      enabled: true,
      mode: "text",
      text: chatId.startsWith("@") ? chatId : name,
      imageDataUrl: "",
      position: "bottom-left",
      opacity: 75,
      size: 100,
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
    channels: [],
    screens: {
      force_sub: {
        id: "force_sub",
        title: "🔐 عضویت اجباری",
        message:
          "🔐 <b>عضویت پیش‌نیاز</b>\nبرای استفاده از امکانات ربات، ابتدا در کانال زیر عضو شوید و سپس دکمه «✅ عضو شدم» را بزنید.",
        buttons: [
          {
            id: "btn-fsub-check",
            label: "✅ عضو شدم و بررسی کن",
            callback: "fsub:check",
            row: 1,
            enabled: true,
          },
        ],
      },
      workspace_naming: {
        id: "workspace_naming",
        title: "✨ نام‌گذاری فضای کاری",
        message:
          "✨ <b>خوش آمدید!</b>\nعضویت شما تأیید شد. لطفاً یک نام برای فضای کاری (رسانه یا کسب‌وکار) خود ارسال کنید، یا مستقیم با دکمه زیر وارد منوی اصلی شوید:",
        buttons: [],
      },
      pre_sub: {
        id: "pre_sub",
        title: "👋 منوی پیش از اشتراک",
        message:
          "👋 <b>فضای کاری شما آماده شد!</b>\nبرای شروع، اشتراک آزمایشی ۳ روزه رایگان را فعال کنید یا یکی از گزینه‌های زیر را انتخاب نمایید:",
        buttons: [
          {
            id: "pre-1",
            label: "📖 آموزش راه‌اندازی ربات",
            callback: "onb:setup_guide",
            row: 1,
            enabled: true,
          },
          {
            id: "pre-2",
            label: "ℹ️ معرفی امکانات ربات",
            callback: "onb:intro",
            row: 2,
            enabled: true,
          },
          {
            id: "pre-3",
            label: "🎁 اشتراک تستی ۳ روزه رایگان",
            callback: "sub:trial",
            row: 3,
            enabled: true,
            targetScreen: "main_panel",
          },
          {
            id: "pre-4",
            label: "💎 خرید اشتراک",
            callback: "sub:buy",
            row: 3,
            enabled: true,
            targetScreen: "main_panel",
          },
          {
            id: "pre-5",
            label: "💬 ارتباط با پشتیبانی",
            callback: "url:support",
            row: 4,
            enabled: true,
            urlKind: "support",
          },
          {
            id: "pre-6",
            label: "📢 کانال اطلاع‌رسانی ربات",
            callback: "url:announcement",
            row: 5,
            enabled: true,
            urlKind: "announcement",
          },
        ],
      },
      main_panel: {
        id: "main_panel",
        title: "🏠 منوی اصلی ربات",
        message:
          "🤖 <b>پنل مدیریت دستیار مدیر پلاس فعال است</b>\n\nهر متن یا خبری را همین‌جا بفرستید تا با قواعد پاکسازی و امضای کانال پیش‌فرض منتشر شود، یا از منوی زیر ابزار مورد نظر را انتخاب کنید:",
        buttons: [
          { id: "m-1", label: "📖 آموزش سریع کار با ربات", callback: "menu:help", row: 1, enabled: true },
          {
            id: "m-2",
            label: "📡 مدیریت کانال‌ها",
            callback: "menu:channels",
            row: 2,
            enabled: true,
            targetScreen: "channel_menu",
          },
          {
            id: "m-3",
            label: "⭐ کانال‌های پیش‌فرض",
            callback: "menu:default_channels",
            row: 2,
            enabled: true,
          },
          { id: "m-4", label: "👥 مدیریت ادمین‌ها", callback: "menu:admins", row: 3, enabled: true },
          { id: "m-5", label: "💳 وضعیت اشتراک", callback: "menu:subscription", row: 3, enabled: true },
          { id: "m-6", label: "📊 گزارش‌ها و آمار", callback: "menu:reports", row: 4, enabled: true },
          {
            id: "m-7",
            label: "💬 پشتیبانی",
            callback: "url:support",
            row: 4,
            enabled: true,
            urlKind: "support",
          },
          {
            id: "m-8",
            label: "📢 کانال اطلاع‌رسانی",
            callback: "url:announcement",
            row: 5,
            enabled: true,
            urlKind: "announcement",
          },
          {
            id: "m-9",
            label: "🌐 پیام‌رسان‌های داخلی",
            callback: "menu:messengers",
            row: 5,
            enabled: true,
          },
          { id: "m-10", label: "⚙️ تنظیمات فضای کاری", callback: "menu:settings", row: 6, enabled: true },
        ],
      },
      channel_menu: {
        id: "channel_menu",
        title: "📡 تنظیمات کانال",
        message: "🎛 <b>مدیریت اختصاصی کانال</b>\nبخش مورد نظر برای پیکربندی یا تست ارسال را انتخاب کنید:",
        buttons: [
          { id: "c-1", label: "✍️ امضا و قالب محتوا", callback: "chcfg:signature", row: 1, enabled: true },
          { id: "c-2", label: "🖼 واترمارک / لوگو", callback: "chcfg:watermark", row: 1, enabled: true },
          {
            id: "c-3",
            label: "🧹 قواعد پاکسازی متن",
            callback: "chcfg:custom_rules",
            row: 2,
            enabled: true,
          },
          {
            id: "c-4",
            label: "🗑 پاکسازی پیش‌فرض",
            callback: "chcfg:default_rules",
            row: 2,
            enabled: true,
          },
          {
            id: "c-6",
            label: "🟢 اتصال به بله",
            callback: "chcfg:bale",
            row: 3,
            enabled: true,
            moduleGate: "bale",
          },
          {
            id: "c-8",
            label: "🔵 اتصال به سروش پلاس",
            callback: "chcfg:soroush",
            row: 3,
            enabled: true,
            moduleGate: "soroush",
          },
          {
            id: "c-7",
            label: "🟠 اتصال به ایتا",
            callback: "chcfg:eitaa",
            row: 4,
            enabled: true,
            moduleGate: "eitaa",
          },
          {
            id: "c-5",
            label: "🟣 اتصال به روبیکا",
            callback: "chcfg:rubika",
            row: 4,
            enabled: true,
            moduleGate: "rubika",
          },
          {
            id: "c-9",
            label: "🟩 اتصال به آیگپ",
            callback: "chcfg:igap",
            row: 5,
            enabled: true,
            moduleGate: "igap",
          },
          {
            id: "c-10",
            label: "🤖 ربات‌های انتقال",
            callback: "chtb:list",
            row: 5,
            enabled: true,
            moduleGate: "transfer_bots",
          },
          { id: "c-11", label: "🔤 فونت کانال", callback: "chcfg:font", row: 6, enabled: true },
          { id: "c-12", label: "⏱ صف انتشار", callback: "chcfg:queue", row: 6, enabled: true },
          { id: "c-13", label: "🔇 بی‌صدا / لینک", callback: "chcfg:delivery", row: 7, enabled: true },
          { id: "c-14", label: "📤 ارسال تست", callback: "chcfg:test_post", row: 7, enabled: true },
          {
            id: "c-back",
            label: "🔙 بازگشت به منوی اصلی",
            callback: "menu:home",
            row: 8,
            enabled: true,
            targetScreen: "main_panel",
          },
        ],
      },
      platform_admin: {
        id: "platform_admin",
        title: "🛡 پنل ادمین (/admin)",
        message: "🛡 <b>پنل مدیریت سطح پلتفرم</b>\nعملیات حساس فقط برای مدیر کل مجاز است و در گزارش رویدادها ثبت می‌شوند.",
        buttons: [
          { id: "a-1", label: "📊 داشبورد آمار", callback: "padmin:dashboard", row: 1, enabled: true },
          { id: "a-2", label: "👥 کاربران", callback: "padmin:users", row: 1, enabled: true },
          { id: "a-3", label: "🏢 فضاهای کاری", callback: "padmin:workspaces", row: 2, enabled: true },
          { id: "a-4", label: "💎 پلن‌ها", callback: "padmin:plans", row: 2, enabled: true },
          { id: "a-5", label: "💳 پرداخت‌ها", callback: "padmin:payments", row: 3, enabled: true },
          { id: "a-6", label: "🧩 ماژول‌ها و ویژگی‌ها", callback: "padmin:modules", row: 3, enabled: true },
          { id: "a-7", label: "🔒 عضویت اجباری", callback: "padmin:fsub_list", row: 4, enabled: true },
          { id: "a-8", label: "🔐 امنیت دو مرحله‌ای", callback: "padmin:2fa", row: 4, enabled: true },
          {
            id: "a-9",
            label: "🗄 بکاپ و گزارش",
            callback: "padmin:report_backup",
            row: 5,
            enabled: true,
          },
          { id: "a-10", label: "🛡 ممیزی و پایش", callback: "padmin:monitoring", row: 5, enabled: true },
        ],
      },
    },
    sampleCaption: DEFAULT_SAMPLE_CAPTION,
    includeSamplePhoto: true,
  };
}

const LEGACY_BUTTON_ICON_MAP: Record<string, string> = {
  "آموزش راه‌اندازی ربات": "📖 آموزش راه‌اندازی ربات",
  "معرفی ربات": "ℹ️ معرفی امکانات ربات",
  "اشتراک تستی ۳ روزه - رایگان": "🎁 اشتراک تستی ۳ روزه رایگان",
  "خرید اشتراک": "💎 خرید اشتراک",
  "ارتباط با پشتیبانی": "💬 ارتباط با پشتیبانی",
  "کانال اطلاع‌رسانی ربات": "📢 کانال اطلاع‌رسانی ربات",
  "آموزش کار با ربات": "📖 آموزش سریع کار با ربات",
  "مدیریت کانال‌ها": "📡 مدیریت کانال‌ها",
  "انتخاب کانال‌های پیش‌فرض": "⭐ کانال‌های پیش‌فرض",
  "مدیریت ادمین‌ها": "👥 مدیریت ادمین‌ها",
  "وضعیت اعتبار": "💳 وضعیت اشتراک",
  "گزارش‌ها": "📊 گزارش‌ها و آمار",
  "پشتیبانی": "💬 پشتیبانی",
  "پیام‌رسان‌های داخلی": "🌐 پیام‌رسان‌های داخلی",
  "تنظیمات": "⚙️ تنظیمات فضای کاری",
  "امضا و قالب محتوا": "✍️ امضا و قالب محتوا",
  "واترمارک/لوگو": "🖼 واترمارک / لوگو",
  "پاکسازی و قالب‌بندی متن": "🧹 قواعد پاکسازی متن",
  "پاکسازی پیش‌فرض متن": "🗑 پاکسازی پیش‌فرض",
  "اتصال به روبیکا": "🟣 اتصال به روبیکا",
  "اتصال به بله": "🟢 اتصال به بله",
  "اتصال به ایتا": "🟠 اتصال به ایتا",
  "اتصال به سروش پلاس": "🔵 اتصال به سروش پلاس",
  "اتصال به آیگپ": "🟩 اتصال به آیگپ",
  "ربات‌های انتقال": "🤖 ربات‌های انتقال",
  "فونت این کانال": "🔤 فونت کانال",
  "صف انتشار": "⏱ صف انتشار",
  "بازگشت به صفحه اصلی": "🔙 بازگشت به منوی اصلی",
  "داشبورد آمار": "📊 داشبورد آمار",
  "کاربران": "👥 کاربران",
  "فضاهای کاری": "🏢 فضاهای کاری",
  "پلن‌ها": "💎 پلن‌ها",
  "پرداخت‌ها": "💳 پرداخت‌ها",
  "ماژول‌ها و ویژگی‌ها": "🧩 ماژول‌ها و ویژگی‌ها",
  "ممیزی و پایش": "🛡 ممیزی و پایش",
};

const LEGACY_TITLE_ICON_MAP: Record<string, string> = {
  "عضویت اجباری": "🔐 عضویت اجباری",
  "نام‌گذاری فضای کاری": "✨ نام‌گذاری فضای کاری",
  "منوی پیش از اشتراک": "👋 منوی پیش از اشتراک",
  "منوی اصلی ربات": "🏠 منوی اصلی ربات",
  "تنظیمات کانال": "📡 تنظیمات کانال",
  "پنل ادمین (/admin)": "🛡 پنل ادمین (/admin)",
};

export const DEFAULT_SUBMENUS_BY_SCREEN: Partial<Record<MenuScreenId, BotSubmenuConfig[]>> = {
  pre_sub: [
    {
      id: "sub-pre-setup",
      triggerCallback: "onb:setup_guide",
      title: "📖 آموزش راه‌اندازی ربات",
      message:
        "📖 <b>راهنمای شروع سریع</b>\n\n۱. ربات را در کانال خود ادمین کنید.\n۲. از بخش «📡 مدیریت کانال‌ها» آی‌دی کانال را ثبت نمایید.\n۳. قواعد پاکسازی، امضا و واترمارک را تنظیم کنید و پیام را برای ربات بفرستید.",
      buttons: [
        { id: "sps-1", label: "🔙 بازگشت", callback: "submenu:back", row: 1, enabled: true },
      ],
    },
    {
      id: "sub-pre-intro",
      triggerCallback: "onb:intro",
      title: "ℹ️ معرفی امکانات ربات",
      message:
        "ℹ️ <b>امکانات دستیار هوشمند مدیر کانال</b>\n\n• پاکسازی خودکار آیدی، لینک و هشتگ‌ها\n• درج امضا و واترمارک متنی یا تصویری PNG\n• انتشار هم‌زمان به بله، سروش‌پلاس، ایتا، روبیکا و آیگپ",
      buttons: [
        { id: "spi-1", label: "🔙 بازگشت", callback: "submenu:back", row: 1, enabled: true },
      ],
    },
  ],
  main_panel: [
    {
      id: "sub-main-help",
      triggerCallback: "menu:help",
      title: "📖 آموزش سریع کار با ربات",
      message:
        "📖 <b>راهنمای سریع استفاده</b>\n\nهر متن، عکس یا پست فورواردی را همین‌جا برای ربات بفرستید تا پیش‌نمایش پاکسازی‌شده زیر پیام شما نمایش داده شود و به کانال‌های پیش‌فرض ارسال گردد.",
      buttons: [
        { id: "smh-1", label: "📡 رفتن به مدیریت کانال‌ها", callback: "menu:channels", row: 1, enabled: true },
        { id: "smh-2", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 2, enabled: true },
      ],
    },
    {
      id: "sub-main-default",
      triggerCallback: "menu:default_channels",
      title: "⭐ کانال‌های پیش‌فرض",
      message:
        "⭐ <b>انتخاب کانال‌های پیش‌فرض</b>\nهر پیام یا خبری که مستقیم در چت ربات بفرستید به کانال‌های ستاره‌دار منتشر می‌شود. برای تغییر وضعیت روی هر کانال بزنید:",
      buttons: [
        { id: "smd-1", label: "📡 مدیریت همه کانال‌ها", callback: "menu:channels", row: 1, enabled: true },
        { id: "smd-2", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 2, enabled: true },
      ],
    },
    {
      id: "sub-main-admins",
      triggerCallback: "menu:admins",
      title: "👥 مدیریت ادمین‌ها",
      message:
        "👥 <b>مدیریت دسترسی و ادمین‌ها</b>\nسطح دسترسی ادمین‌های فضای کاری و مدیر کل پلتفرم در این بخش نمایش داده می‌شود.",
      buttons: [
        { id: "sma-1", label: "⚙️ تنظیمات فضای کاری", callback: "menu:settings", row: 1, enabled: true },
        { id: "sma-2", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 2, enabled: true },
      ],
    },
    {
      id: "sub-main-credit",
      triggerCallback: "menu:subscription",
      title: "💳 وضعیت اشتراک",
      message:
        "💳 <b>وضعیت اعتبار و اشتراک فضای کاری</b>\nمی‌توانید اشتراک فعلی، ظرفیت کانال‌ها و درخواست ارتقای پلن را مشاهده و مدیریت کنید.",
      buttons: [
        { id: "smc-1", label: "💎 خرید یا تمدید اشتراک", callback: "sub:buy", row: 1, enabled: true },
        { id: "smc-2", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 2, enabled: true },
      ],
    },
    {
      id: "sub-main-reports",
      triggerCallback: "menu:reports",
      title: "📊 گزارش‌ها و آمار",
      message:
        "📊 <b>گزارش جامع عملکرد</b>\nبازهٔ زمانی و بخش مورد نظر برای مشاهده آمار انتشار در تلگرام و پیام‌رسان‌های داخلی را انتخاب کنید:",
      buttons: [
        { id: "smr-1", label: "📊 خلاصه آمار", callback: "rep:overview:7d", row: 1, enabled: true },
        { id: "smr-2", label: "📡 گزارش کانال‌ها", callback: "rep:channels:7d", row: 1, enabled: true },
        { id: "smr-3", label: "🌐 پیام‌رسان‌ها", callback: "rep:messengers:7d", row: 2, enabled: true },
        { id: "smr-4", label: "🕒 آخرین پست‌ها", callback: "rep:recent:7d", row: 2, enabled: true },
        { id: "smr-5", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 3, enabled: true },
      ],
    },
    {
      id: "sub-main-messengers",
      triggerCallback: "menu:messengers",
      title: "🌐 پیام‌رسان‌های داخلی",
      message:
        "🌐 <b>پیام‌رسان‌های داخلی و وضعیت درگاه‌ها</b>\nبرای مشاهده مراحل گام‌به‌گام فعال‌سازی یا خاموش/روشن کردن هر پیام‌رسان، گزینه مربوطه را انتخاب کنید:",
      buttons: [
        { id: "smm-1", label: "🟢 راهنمای بله", callback: "msg:guide:bale", row: 1, enabled: true },
        { id: "smm-2", label: "🔵 راهنمای سروش‌پلاس", callback: "msg:guide:soroush", row: 1, enabled: true },
        { id: "smm-3", label: "🟠 راهنمای ایتا", callback: "msg:guide:eitaa", row: 2, enabled: true },
        { id: "smm-4", label: "🟣 راهنمای روبیکا", callback: "msg:guide:rubika", row: 2, enabled: true },
        { id: "smm-5", label: "🟩 راهنمای آیگپ", callback: "msg:guide:igap", row: 3, enabled: true },
        { id: "smm-6", label: "📡 اتصال به کانال‌ها", callback: "menu:channels", row: 4, enabled: true },
        { id: "smm-7", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 5, enabled: true },
      ],
    },
    {
      id: "sub-main-settings",
      triggerCallback: "menu:settings",
      title: "⚙️ تنظیمات فضای کاری",
      message:
        "⚙️ <b>تنظیمات فضای کاری</b>\nنام فضای کاری، امضای پیش‌فرض و دسترسی عضویت اجباری از این زیرمنو مدیریت می‌شود:",
      buttons: [
        { id: "sms-1", label: "✏️ تغییر نام فضای کاری", callback: "set:rename", row: 1, enabled: true },
        { id: "sms-2", label: "✍️ تغییر امضای پیش‌فرض", callback: "set:signature", row: 1, enabled: true },
        { id: "sms-3", label: "🌐 پیام‌رسان‌های داخلی", callback: "menu:messengers", row: 2, enabled: true },
        { id: "sms-4", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 3, enabled: true },
      ],
    },
  ],
  channel_menu: [
    {
      id: "sub-ch-signature",
      triggerCallback: "chcfg:signature",
      title: "✍️ امضا و قالب محتوا",
      message: "✍️ <b>تنظیمات امضا و محل قرارگیری در متن</b>\nامضای اختصاصی و جایگاه قرارگیری (ابتدا، وسط یا انتها) را انتخاب کنید:",
      buttons: [
        { id: "scs-1", label: "✏️ نوشتن امضای اختصاصی", callback: "chsig:edit", row: 1, enabled: true },
        { id: "scs-2", label: "🔄 استفاده از امضای پیش‌فرض", callback: "chsig:default", row: 1, enabled: true },
        { id: "scs-3", label: "⬆️ ابتدای متن", callback: "chsig:pos:start", row: 2, enabled: true },
        { id: "scs-4", label: "↕️ وسط متن", callback: "chsig:pos:middle", row: 2, enabled: true },
        { id: "scs-5", label: "⬇️ انتهای متن", callback: "chsig:pos:end", row: 2, enabled: true },
        { id: "scs-6", label: "🔙 بازگشت به کانال", callback: "submenu:back", row: 3, enabled: true },
      ],
    },
    {
      id: "sub-ch-watermark",
      triggerCallback: "chcfg:watermark",
      title: "🖼 واترمارک / لوگو",
      message: "🖼 <b>تنظیمات واترمارک متنی و تصویری (PNG)</b>\nنوع واترمارک، فایل PNG، اندازه، شفافیت و جایگاه (ثابت یا تصادفی) را تنظیم کنید:",
      buttons: [
        { id: "scw-1", label: "📝 حالت متنی", callback: "chwm:mode:text", row: 1, enabled: true },
        { id: "scw-2", label: "🖼 حالت PNG/عکس", callback: "chwm:mode:image", row: 1, enabled: true },
        { id: "scw-3", label: "✏️ تغییر متن", callback: "chwm:text", row: 2, enabled: true },
        { id: "scw-4", label: "📤 ارسال فایل PNG", callback: "chwm:image", row: 2, enabled: true },
        { id: "scw-5", label: "🎲 جایگاه تصادفی (رندم)", callback: "chwm:pos:random", row: 3, enabled: true },
        { id: "scw-6", label: "🔙 بازگشت به کانال", callback: "submenu:back", row: 4, enabled: true },
      ],
    },
    {
      id: "sub-ch-delivery",
      triggerCallback: "chcfg:delivery",
      title: "🔇 بی‌صدا / لینک / جایگاه عکس",
      message: "🔇 <b>تنظیمات نحوهٔ انتشار</b>\nحالت بی‌صدا، پیش‌نمایش لینک و محل قرارگیری عکس (بالای متن یا پایین متن) را تعیین کنید:",
      buttons: [
        { id: "scd-1", label: "🖼 تغییر جایگاه عکس (بالا/پایین)", callback: "chdel:mediapos", row: 1, enabled: true },
        { id: "scd-2", label: "🔇 تغییر ارسال بی‌صدا", callback: "chdel:silent", row: 2, enabled: true },
        { id: "scd-3", label: "🔗 تغییر پیش‌نمایش لینک", callback: "chdel:preview", row: 2, enabled: true },
        { id: "scd-4", label: "🔙 بازگشت به کانال", callback: "submenu:back", row: 3, enabled: true },
      ],
    },
  ],
};

export function applyDefaultButtonIcons(
  screens: Record<MenuScreenId, MenuScreenConfig>
): Record<MenuScreenId, MenuScreenConfig> {
  const next = { ...screens };
  for (const id of SCREEN_ORDER) {
    const sc = screens[id];
    if (!sc) continue;
    const mappedButtons = sc.buttons.map((btn) => {
      const trimmed = btn.label.trim();
      const upgraded = LEGACY_BUTTON_ICON_MAP[trimmed];
      return upgraded ? { ...btn, label: upgraded } : btn;
    });
    if (id === "channel_menu") {
      const hasDelivery = mappedButtons.some((b) => b.callback === "chcfg:delivery");
      const hasTest = mappedButtons.some((b) => b.callback === "chcfg:test_post");
      const backBtn = mappedButtons.find((b) => b.callback === "menu:home");
      if (!hasDelivery) {
        mappedButtons.push({
          id: "c-13",
          label: "🔇 بی‌صدا / لینک",
          callback: "chcfg:delivery",
          row: 7,
          enabled: true,
        });
      }
      if (!hasTest) {
        mappedButtons.push({
          id: "c-14",
          label: "📤 ارسال تست",
          callback: "chcfg:test_post",
          row: 7,
          enabled: true,
        });
      }
      if (backBtn && backBtn.row <= 7) {
        backBtn.row = 8;
      }
    }
    const defaultSubs = DEFAULT_SUBMENUS_BY_SCREEN[id] ?? [];
    const existingSubs = Array.isArray(sc.submenus) ? sc.submenus : [];
    const existingMap = new Map(existingSubs.map((s) => [s.triggerCallback, s]));
    for (const defSub of defaultSubs) {
      if (!existingMap.has(defSub.triggerCallback)) {
        existingMap.set(defSub.triggerCallback, defSub);
      }
    }
    const trimmedTitle = sc.title.trim();
    next[id] = {
      ...sc,
      title: LEGACY_TITLE_ICON_MAP[trimmedTitle] ?? sc.title,
      buttons: mappedButtons,
      submenus: Array.from(existingMap.values()),
    };
  }
  return next;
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
  const sigPosition: SignaturePosition = channel.signaturePosition || "end";

  if (signature) {
    if (!text) {
      text = signature;
    } else if (sigPosition === "start") {
      text = `${signature}\n\n${text}`;
    } else if (sigPosition === "middle") {
      const paragraphs = text.split(/\n{2,}/);
      if (paragraphs.length >= 2) {
        const mid = Math.ceil(paragraphs.length / 2);
        text = [
          paragraphs.slice(0, mid).join("\n\n"),
          signature,
          paragraphs.slice(mid).join("\n\n"),
        ]
          .filter(Boolean)
          .join("\n\n");
      } else {
        const lines = text.split("\n");
        if (lines.length >= 2) {
          const mid = Math.ceil(lines.length / 2);
          text = [lines.slice(0, mid).join("\n"), signature, lines.slice(mid).join("\n")]
            .filter(Boolean)
            .join("\n\n");
        } else if (text.length >= 24) {
          const target = Math.floor(text.length / 2);
          const nextSpace = text.indexOf(" ", target);
          const prevSpace = text.lastIndexOf(" ", target);
          const cut =
            nextSpace !== -1 && nextSpace - target <= 16
              ? nextSpace
              : prevSpace > 6
                ? prevSpace
                : -1;
          text =
            cut > 0
              ? `${text.slice(0, cut).trim()}\n\n${signature}\n\n${text.slice(cut).trim()}`
              : `${text}\n\n${signature}`;
        } else {
          text = `${text}\n\n${signature}`;
        }
      }
    } else {
      text = `${text}\n\n${signature}`;
    }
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
