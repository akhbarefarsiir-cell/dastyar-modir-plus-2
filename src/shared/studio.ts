export const SUPER_ADMIN_EMAIL = "akhbarefarsi.ir@gmail.com";
export const SUPER_ADMIN_PHONE = "09333129698";
export const SUPER_ADMIN_PHONE_E164 = "+989333129698";
export const DEFAULT_BOT_USERNAME = "Ai_modir_bot";
export const DEFAULT_PANEL_SUBTITLE =
  "مدیریت یکپارچهٔ کانال‌های تلگرام و پیام‌رسان‌های داخلی از یک پنل وب";

export type MessengerKey = "telegram" | "rubika" | "bale" | "eitaa" | "soroush" | "igap";
export type DomesticMessengerKey = Exclude<MessengerKey, "telegram">;
export type SocialPlatformKey =
  | "instagram"
  | "youtube"
  | "aparat"
  | "tiktok"
  | "twitter"
  | "virasty";
export type ExtendedMessengerKey = MessengerKey | SocialPlatformKey;
export type RemovalScope = "line" | "match";
export type QueueMode = "IMMEDIATE" | "SCHEDULED" | "RECURRING" | "DRAFT";
export type ScheduleKind = "delay" | "once" | "recurring";
export type RepeatScheduleUnit =
  | "minutes"
  | "hours"
  | "days"
  | "weeks"
  | "daily_time"
  | "weekly_time";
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

export type TopicRoutingMode = "defaults" | "ask" | "auto" | "group";

export const TOPIC_ROUTING_MODE_LABELS: Record<TopicRoutingMode, string> = {
  defaults: "فقط کانال‌های پیش‌فرض",
  ask: "انتخاب گروه هنگام ارسال (با دکمه)",
  auto: "تشخیص خودکار با هشتگ و کلیدواژه",
  group: "ارسال ثابت به یک گروه موضوعی",
};

export const DEFAULT_TOPIC_GROUP_PRESETS = [
  "عمومی",
  "سیاسی",
  "ورزشی",
  "اقتصادی",
  "فناوری",
  "فرهنگی",
  "بین‌الملل",
] as const;

export const TOPIC_GROUP_KEYWORD_PRESETS: Record<string, string[]> = {
  عمومی: [
    "فوری",
    "اطلاعیه",
    "گزارش",
    "شهر",
    "هواشناسی",
    "حوادث",
    "خبر",
    "شهرداری",
    "ترافیک",
    "استان",
    "خدمات",
    "سلامت",
    "آموزش",
    "زلزله",
    "تعطیلی",
    "پلیس",
  ],
  سیاسی: [
    "دولت",
    "مجلس",
    "رئیس‌جمهور",
    "وزارت",
    "انتخابات",
    "دیپلماسی",
    "سیاست",
    "قوه قضائیه",
    "قانون",
    "نماینده",
    "کابینه",
    "لایحه",
    "مصوبه",
    "وزیر",
    "شورا",
    "سخنگو",
  ],
  ورزشی: [
    "فوتبال",
    "لیگ برتر",
    "تیم ملی",
    "پرسپولیس",
    "استقلال",
    "المپیک",
    "مسابقات",
    "والیبال",
    "کشتی",
    "جام جهانی",
    "تراکتور",
    "سپاهان",
    "نقل و انتقالات",
    "فدراسیون",
    "مدال",
    "قهرمانی",
  ],
  اقتصادی: [
    "بورس",
    "دلار",
    "طلا",
    "سکه",
    "تورم",
    "بانک مرکزی",
    "اقتصاد",
    "قیمت",
    "ارز",
    "خودرو",
    "مسکن",
    "نفت",
    "یارانه",
    "وام",
    "مالیات",
    "گمرک",
  ],
  فناوری: [
    "هوش مصنوعی",
    "اپل",
    "گوگل",
    "اینترنت",
    "امنیت سایبری",
    "استارتاپ",
    "فناوری",
    "موبایل",
    "اندروید",
    "آیفون",
    "تلگرام",
    "مایکروسافت",
    "هک",
    "نرم‌افزار",
    "تراشه",
    "رباتیک",
  ],
  فرهنگی: [
    "سینما",
    "جشنواره",
    "کتاب",
    "موسیقی",
    "تئاتر",
    "نمایشگاه",
    "فرهنگ",
    "فیلم",
    "سریال",
    "هنر",
    "میراث فرهنگی",
    "کنسرت",
    "شعر",
    "ادبیات",
    "رسانه",
    "بازیگر",
  ],
  بین‌الملل: [
    "بین‌الملل",
    "جهان",
    "سازمان ملل",
    "اروپا",
    "آمریکا",
    "خاورمیانه",
    "دیپلماتیک",
    "تحریم",
    "مذاکره",
    "توافق",
    "کاخ سفید",
    "روسیه",
    "چین",
    "اتحادیه اروپا",
    "بحران",
    "اجلاس",
  ],
};

export interface KeywordBankCategory {
  category: string;
  description: string;
  sampleTag: string;
  keywords: string[];
}

export const TOPIC_KEYWORD_BANK: KeywordBankCategory[] = [
  {
    category: "عمومی",
    description: "اخبار شهری، اطلاع‌رسانی فوری، هواشناسی، حوادث و خدمات روزمره",
    sampleTag: "#عمومی",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["عمومی"],
  },
  {
    category: "سیاسی",
    description: "مصوبات دولت و مجلس، قوانین، انتخابات و مواضع رسمی",
    sampleTag: "#سیاسی",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["سیاسی"],
  },
  {
    category: "ورزشی",
    description: "نتایج زنده، لیگ برتر، تیم ملی، رشته‌های المپیکی و حواشی ورزشی",
    sampleTag: "#ورزشی",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["ورزشی"],
  },
  {
    category: "اقتصادی",
    description: "نرخ ارز، طلا و سکه، بورس، خودرو، مسکن، بانک و سیاست‌های مالی",
    sampleTag: "#اقتصادی",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["اقتصادی"],
  },
  {
    category: "فناوری",
    description: "هوش مصنوعی، گجت‌ها، موبایل، امنیت سایبری و اکوسیستم استارتاپی",
    sampleTag: "#فناوری",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["فناوری"],
  },
  {
    category: "فرهنگی",
    description: "سینما، تلویزیون، جشنواره‌ها، کتاب، موسیقی و رویدادهای هنری",
    sampleTag: "#فرهنگی",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["فرهنگی"],
  },
  {
    category: "بین‌الملل",
    description: "تحولات جهانی، مذاکرات، نهادهای بین‌المللی و اخبار منطقه",
    sampleTag: "#بین‌الملل",
    keywords: TOPIC_GROUP_KEYWORD_PRESETS["بین‌الملل"],
  },
];

export const TOPIC_ROUTING_SAMPLE_TEXTS: Array<{ label: string; text: string }> = [
  {
    label: "نمونه سیاسی",
    text: "گزارش جدید از نشست امروز مجلس و دولت درباره بودجه سال آینده و برنامه‌های دیپلماسی منتشر شد.\n#سیاسی",
  },
  {
    label: "نمونه ورزشی",
    text: "پیروزی پرگل تیم ملی فوتبال در رقابت‌های انتخابی و صعود در رده‌بندی لیگ برتر.",
  },
  {
    label: "نمونه اقتصادی",
    text: "آخرین نرخ دلار، طلا و سکه در بازار امروز همراه با تحلیل شاخص بورس تهران.",
  },
  {
    label: "نمونه بین‌الملل",
    text: "گزارش تحولات مهم بین‌الملل و نشست جدید سازمان ملل درباره توافق‌های منطقه‌ای در اروپا و خاورمیانه.",
  },
];

export type ForumTopicTargetType = "group" | "channel" | "reports";

export interface ForumTopicBinding {
  id: string;
  chatId: string;
  chatTitle: string;
  threadId: number;
  topicTitle: string;
  groupName: string;
  targetType?: ForumTopicTargetType;
  targetChannelId?: string;
  targetChannelIds?: string[];
}

export interface ChannelConfig {
  id: string;
  name: string;
  chatId: string;
  isDefault: boolean;
  topicGroups?: string[];
  routingKeywords?: string[];
  queueMode: QueueMode;
  useDefaultSignature: boolean;
  signature: string;
  signaturePosition?: SignaturePosition;
  mediaPosition?: MediaPosition;
  boldFirstLine?: boolean;
  cleanup: ChannelCleanupConfig;
  watermark: WatermarkConfig;
  fontPreset?: ChannelFontPreset;
  silentMode?: boolean;
  disableWebPagePreview?: boolean;
  relays: Record<DomesticMessengerKey, { enabled: boolean; target: string }>;
  socialRelays?: Record<SocialPlatformKey, { enabled: boolean; target: string }>;
}

export interface ScheduledPublishJobSummary {
  id: string;
  workspaceId: string;
  ownerUid: string;
  channelIds: string[];
  channelNames: string[];
  rawText: string;
  mediaType?: "photo" | "video" | "document";
  mediaUrl?: string;
  boldFirstLine?: boolean;
  kind: ScheduleKind;
  delayMinutes?: number;
  repeatIntervalMinutes?: number;
  repeatUnit?: RepeatScheduleUnit;
  repeatEvery?: number;
  scheduledTime?: string;
  scheduledWeekday?: number;
  timezoneOffsetMinutes?: number;
  nextRunAt: string;
  lastRunAt?: string | null;
  runCount: number;
  maxRuns?: number | null;
  paused: boolean;
  lastStatus?: string;
  createdAt: string;
}

export const PERSIAN_WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 6, label: "شنبه" },
  { value: 0, label: "یکشنبه" },
  { value: 1, label: "دوشنبه" },
  { value: 2, label: "سه‌شنبه" },
  { value: 3, label: "چهارشنبه" },
  { value: 4, label: "پنج‌شنبه" },
  { value: 5, label: "جمعه" },
];

export const REPEAT_UNIT_LABELS: Record<RepeatScheduleUnit, string> = {
  minutes: "هر چند دقیقه",
  hours: "هر چند ساعت",
  days: "هر چند روز",
  weeks: "هر چند هفته",
  daily_time: "روزانه در ساعت مشخص",
  weekly_time: "هفتگی در روز و ساعت مشخص",
};

export function parseClockTime(raw?: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec((raw || "").trim());
  const hour = m ? Math.max(0, Math.min(23, Number(m[1]))) : 9;
  const minute = m ? Math.max(0, Math.min(59, Number(m[2]))) : 0;
  return { hour, minute };
}

export function computeNextRecurringRunMs(options: {
  repeatUnit?: RepeatScheduleUnit;
  repeatEvery?: number;
  repeatIntervalMinutes?: number;
  scheduledTime?: string;
  scheduledWeekday?: number;
  timezoneOffsetMinutes?: number;
  fromMs?: number;
}): number {
  const fromMs = options.fromMs ?? Date.now();
  const unit: RepeatScheduleUnit = options.repeatUnit ?? "minutes";
  const every = Math.max(1, Math.round(options.repeatEvery ?? options.repeatIntervalMinutes ?? 60));
  const tzOffsetMin = Number.isFinite(options.timezoneOffsetMinutes)
    ? Math.max(-720, Math.min(840, Math.round(options.timezoneOffsetMinutes!)))
    : 210; // Asia/Tehran +03:30 default
  const tzOffsetMs = tzOffsetMin * 60_000;

  const hasExplicitClockTime =
    typeof options.scheduledTime === "string" &&
    /^\d{1,2}:\d{1,2}$/.test(options.scheduledTime.trim());

  if (unit === "minutes") {
    return fromMs + Math.min(525_600, every) * 60_000;
  }
  if (unit === "hours") {
    return fromMs + Math.min(8760, every) * 3_600_000;
  }
  if (unit === "days" && !hasExplicitClockTime) {
    return fromMs + Math.min(365, every) * 86_400_000;
  }
  if (unit === "weeks" && !hasExplicitClockTime) {
    return fromMs + Math.min(52, every) * 7 * 86_400_000;
  }

  const { hour, minute } = parseClockTime(options.scheduledTime);
  const shifted = new Date(fromMs + tzOffsetMs);
  const candidate = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
      hour,
      minute,
      0,
      0
    )
  );

  if (unit === "days") {
    const stepDays = Math.min(365, every);
    if (candidate.getTime() <= shifted.getTime() + 60_000) {
      candidate.setUTCDate(candidate.getUTCDate() + stepDays);
    }
    return candidate.getTime() - tzOffsetMs;
  }

  if (unit === "weeks") {
    const stepDays = Math.min(52, every) * 7;
    if (candidate.getTime() <= shifted.getTime() + 60_000) {
      candidate.setUTCDate(candidate.getUTCDate() + stepDays);
    }
    return candidate.getTime() - tzOffsetMs;
  }

  if (unit === "daily_time") {
    if (candidate.getTime() <= shifted.getTime() + 15_000) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
    return candidate.getTime() - tzOffsetMs;
  }

  // weekly_time: scheduledWeekday is JS weekday 0 (Sun) .. 6 (Sat)
  const targetDay =
    typeof options.scheduledWeekday === "number" &&
    options.scheduledWeekday >= 0 &&
    options.scheduledWeekday <= 6
      ? Math.round(options.scheduledWeekday)
      : 6; // Saturday default
  const currentDay = candidate.getUTCDay();
  let diffDays = (targetDay - currentDay + 7) % 7;
  if (diffDays === 0 && candidate.getTime() <= shifted.getTime() + 15_000) {
    diffDays = 7;
  }
  candidate.setUTCDate(candidate.getUTCDate() + diffDays);
  return candidate.getTime() - tzOffsetMs;
}

export function formatScheduleRecurrenceLabel(job: Pick<
  ScheduledPublishJobSummary,
  "kind" | "delayMinutes" | "repeatUnit" | "repeatEvery" | "repeatIntervalMinutes" | "scheduledTime" | "scheduledWeekday"
>): string {
  if (job.kind === "delay") {
    return `با تاخیر ${job.delayMinutes ?? 15} دقیقه`;
  }
  if (job.kind === "once") {
    return "زمان مشخص (یک‌بار)";
  }
  const unit = job.repeatUnit ?? "minutes";
  const every = Math.max(1, job.repeatEvery ?? job.repeatIntervalMinutes ?? 60);
  if (unit === "daily_time") {
    return `هر روز ساعت ${job.scheduledTime || "09:00"}`;
  }
  if (unit === "weekly_time") {
    const wdLabel = PERSIAN_WEEKDAYS.find((w) => w.value === (job.scheduledWeekday ?? 6))?.label ?? "شنبه";
    return `هر ${wdLabel} ساعت ${job.scheduledTime || "09:00"}`;
  }
  if (unit === "weeks") {
    return job.scheduledTime
      ? `هر ${every} هفته ساعت ${job.scheduledTime}`
      : `هر ${every} هفته`;
  }
  if (unit === "days") {
    return job.scheduledTime
      ? `هر ${every} روز ساعت ${job.scheduledTime}`
      : `هر ${every} روز`;
  }
  if (unit === "hours") return `هر ${every} ساعت`;
  if (every >= 1440 && every % 1440 === 0) return `هر ${every / 1440} روز`;
  if (every >= 60 && every % 60 === 0) return `هر ${every / 60} ساعت`;
  return `هر ${every} دقیقه`;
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
  socialModules?: Record<SocialPlatformKey, boolean>;
  forceSubChannels: ForceSubChannel[];
  channels: ChannelConfig[];
  topicForumBindings?: ForumTopicBinding[];
  topicCategories?: string[];
  defaultRoutingMode?: TopicRoutingMode;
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
  ExtendedMessengerKey,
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
  instagram: {
    nameFa: "اینستاگرام",
    supportsMediaHtml: false,
    note: "انتشار در اینستاگرام از طریق Graph API نیازمند عکس یا ویدیو است (متن بدون رسانه ارسال نمی‌شود).",
  },
  youtube: {
    nameFa: "یوتیوب",
    supportsMediaHtml: false,
    note: "خط اول متن به‌عنوان عنوان ویدیو و ادامه متن به‌عنوان توضیحات (Description) ارسال می‌شود؛ ویدیو الزامی است.",
  },
  aparat: {
    nameFa: "آپارات",
    supportsMediaHtml: false,
    note: "خط اول تیتر ویدیو در آپارات و متن بعدی شرح ویدیو خواهد بود؛ آپلود ویدیو الزامی است.",
  },
  tiktok: {
    nameFa: "تیک‌تاک",
    supportsMediaHtml: false,
    note: "تیک‌تاک فقط انتشار ویدیو به همراه کپشن ساده (حداکثر ۲۲۰۰ کاراکتر) را می‌پذیرد.",
  },
  twitter: {
    nameFa: "توییتر (X)",
    supportsMediaHtml: false,
    note: "پیام‌ها به متن ساده تبدیل می‌شوند (محدودیت ۲۸۰ کاراکتر در پست استاندارد؛ متن بلندتر خلاصه یا بریده می‌شود).",
  },
  virasty: {
    nameFa: "ویراستی",
    supportsMediaHtml: false,
    note: "متن ساده به‌همراه عکس یا ویدیوی ضمیمه از طریق درگاه ویراستی ارسال می‌شود.",
  },
};

export const DOMESTIC_MESSENGERS: DomesticMessengerKey[] = [
  "bale",
  "soroush",
  "eitaa",
  "rubika",
  "igap",
];

export const SOCIAL_PLATFORMS: SocialPlatformKey[] = [
  "instagram",
  "youtube",
  "aparat",
  "tiktok",
  "twitter",
  "virasty",
];

export interface SocialPlatformGuide {
  key: SocialPlatformKey;
  nameFa: string;
  emoji: string;
  mode: "direct_api" | "relay_worker";
  modeLabel: string;
  envName: string;
  apiHost: string;
  requiresMedia: "none" | "photo_or_video" | "video";
  mediaRequirementLabel: string;
  maxTextLength: number;
  targetPlaceholder: string;
  targetHelp: string;
  steps: string[];
}

export const SOCIAL_PLATFORM_GUIDES: SocialPlatformGuide[] = [
  {
    key: "instagram",
    nameFa: "اینستاگرام",
    emoji: "📸",
    mode: "direct_api",
    modeLabel: "Instagram Graph API (یا Worker)",
    envName: "INSTAGRAM_ACCESS_TOKEN",
    apiHost: "graph.facebook.com",
    requiresMedia: "photo_or_video",
    mediaRequirementLabel: "عکس یا ویدیو الزامی (متن خالی قابل انتشار نیست)",
    maxTextLength: 2200,
    targetPlaceholder: "IG Business Account ID (مثلاً 178414...)",
    targetHelp: "شناسه عددی اکانت بیزینس اینستاگرام متصل به Meta Graph API",
    steps: [
      "صفحه اینستاگرام را به نوع Business یا Creator تبدیل کرده و به Facebook Page متصل کنید.",
      "توکن دسترسی دارای مجوز instagram_content_publish را از Meta Developer دریافت کنید.",
      "توکن را در بخش تنظیمات اتصال پلتفرم‌ها وارد کنید و شناسه IG User ID را در تنظیمات کانال ثبت نمایید.",
      "به خاطر محدودیت رسمی اینستاگرام، فقط پست‌های دارای عکس یا ویدیو به این پلتفرم ارسال می‌شوند.",
    ],
  },
  {
    key: "youtube",
    nameFa: "یوتیوب",
    emoji: "▶️",
    mode: "relay_worker",
    modeLabel: "YouTube Data API v3 / Worker",
    envName: "YOUTUBE_ACCESS_TOKEN",
    apiHost: "www.googleapis.com",
    requiresMedia: "video",
    mediaRequirementLabel: "ویدیو الزامی (خط اول = عنوان ویدیو)",
    maxTextLength: 5000,
    targetPlaceholder: "Channel ID یا Playlist ID (مثلاً UC...)",
    targetHelp: "شناسه کانال یوتیوب یا پلی‌لیست مقصد برای انتشار ویدیوها",
    steps: [
      "در Google Cloud Console پروژه بسازید و YouTube Data API v3 را فعال کنید.",
      "توکن OAuth دارای دسترسی youtube.upload یا آدرس Worker آپلودر را در بخش اعتبارنامه‌ها ذخیره کنید.",
      "شناسه کانال یوتیوب را در تنظیمات کانال ثبت کنید تا پست‌های ویدیویی همراه با تیتر خط اول منتشر شوند.",
    ],
  },
  {
    key: "aparat",
    nameFa: "آپارات",
    emoji: "🎬",
    mode: "relay_worker",
    modeLabel: "وب‌سرویس آپارات / Worker",
    envName: "APARAT_API_TOKEN",
    apiHost: "www.aparat.com",
    requiresMedia: "video",
    mediaRequirementLabel: "ویدیو الزامی (خط اول = عنوان، مابقی = توضیحات)",
    maxTextLength: 3000,
    targetPlaceholder: "نام کاربری کانال آپارات یا کد دسته‌بندی",
    targetHelp: "نام کاربری کانال آپارات شما (مثلاً news_channel)",
    steps: [
      "وارد حساب کاربری آپارات شوید و توکن وب‌سرویس بارگذاری ویدیو را از پشتیبانی/پنل API دریافت کنید.",
      "توکن و در صورت نیاز آدرس Worker واسط را در تب پیام‌رسان‌ها و شبکه‌ها ثبت کنید.",
      "نام کانال آپارات را در تنظیمات کانال وارد کنید تا فایل‌های ویدیویی به‌صورت خودکار ارسال شوند.",
    ],
  },
  {
    key: "tiktok",
    nameFa: "تیک‌تاک",
    emoji: "🎵",
    mode: "relay_worker",
    modeLabel: "TikTok Content Posting API / Worker",
    envName: "TIKTOK_ACCESS_TOKEN",
    apiHost: "open.tiktokapis.com",
    requiresMedia: "video",
    mediaRequirementLabel: "ویدیو الزامی (کپشن ساده تا ۲۲۰۰ کاراکتر)",
    maxTextLength: 2200,
    targetPlaceholder: "@tiktok_username یا Open ID",
    targetHelp: "نام کاربری یا Open ID حساب تیک‌تاک متصل به Content Posting API",
    steps: [
      "اپلیکیشن خود را در TikTok for Developers ثبت کرده و دسترسی video.publish را بگیرید.",
      "توکن دسترسی یا آدرس Worker واسط را در بخش تنظیمات اتصال ذخیره کنید.",
      "آی‌دی مقصد تیک‌تاک را در تنظیمات کانال قرار دهید تا پست‌های ویدیویی با واترمارک اختصاصی ارسال شوند.",
    ],
  },
  {
    key: "twitter",
    nameFa: "توییتر (X)",
    emoji: "𝕏",
    mode: "direct_api",
    modeLabel: "X API v2 / Worker",
    envName: "TWITTER_BEARER_TOKEN",
    apiHost: "api.x.com",
    requiresMedia: "none",
    mediaRequirementLabel: "متن، عکس و ویدیو پشتیبانی می‌شود (محدودیت ۲۸۰ کاراکتر)",
    maxTextLength: 280,
    targetPlaceholder: "@x_handle یا Account Key",
    targetHelp: "نام کاربری X (برای نگهداری و اتصال به Worker یا توییت مستقیم)",
    steps: [
      "در Developer Portal پلتفرم X یک اپلیکیشن با سطح دسترسی Read & Write بسازید.",
      "توکن Bearer / OAuth 2.0 User Context را در بخش اتصال شبکه‌ها وارد نمایید.",
      "در صورت انتشار متن بالای ۲۸۰ کاراکتر، سیستم به‌صورت خودکار خلاصه + تیتر خط اول را تنظیم می‌کند.",
    ],
  },
  {
    key: "virasty",
    nameFa: "ویراستی",
    emoji: "🕊️",
    mode: "relay_worker",
    modeLabel: "درگاه اختصاصی ویراستی (Worker)",
    envName: "VIRASTY_API_TOKEN",
    apiHost: "virasty.com",
    requiresMedia: "none",
    mediaRequirementLabel: "متن، عکس و ویدیو پشتیبانی می‌شود",
    maxTextLength: 2000,
    targetPlaceholder: "@virasty_username",
    targetHelp: "نام کاربری صفحه ویراستی برای انتشار خودکار ویراست‌ها",
    steps: [
      "توکن دسترسی یا نشست ربات انتقال ویراستی را در Worker اختصاصی راه‌اندازی کنید.",
      "توکن و آدرس Worker ویراستی را در تنظیمات اتصال پلتفرم ذخیره کنید.",
      "نام کاربری صفحه ویراستی را در تنظیمات کانال وارد کنید تا مطالب هم‌زمان در ویراستی منتشر شوند.",
    ],
  },
];

export const SOCIAL_GUIDE_MAP: Record<SocialPlatformKey, SocialPlatformGuide> = {
  instagram: SOCIAL_PLATFORM_GUIDES[0],
  youtube: SOCIAL_PLATFORM_GUIDES[1],
  aparat: SOCIAL_PLATFORM_GUIDES[2],
  tiktok: SOCIAL_PLATFORM_GUIDES[3],
  twitter: SOCIAL_PLATFORM_GUIDES[4],
  virasty: SOCIAL_PLATFORM_GUIDES[5],
};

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

export function buildDefaultChannelFollowSignature(name: string, chatId: string): string {
  const cleanId = normalizeTelegramChatIdInput(chatId);
  const cleanName = name.trim() || cleanId || "کانال";
  const targetHandle = cleanId || cleanName;
  return `${cleanName} را دنبال کنید:\n${targetHandle}`.slice(0, 600);
}

export function createDefaultChannel(
  id: string,
  name: string,
  chatId: string,
  isDefault = false
): ChannelConfig {
  const normalizedChatId = normalizeTelegramChatIdInput(chatId);
  return {
    id,
    name,
    chatId: normalizedChatId,
    isDefault,
    topicGroups: [],
    routingKeywords: [],
    queueMode: "IMMEDIATE",
    useDefaultSignature: false,
    signature: buildDefaultChannelFollowSignature(name, normalizedChatId),
    signaturePosition: "end",
    mediaPosition: "top",
    boldFirstLine: true,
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
    socialRelays: {
      instagram: { enabled: false, target: "" },
      youtube: { enabled: false, target: "" },
      aparat: { enabled: false, target: "" },
      tiktok: { enabled: false, target: "" },
      twitter: { enabled: false, target: "" },
      virasty: { enabled: false, target: "" },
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
    socialModules: {
      instagram: true,
      youtube: true,
      aparat: true,
      tiktok: true,
      twitter: true,
      virasty: true,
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
    topicForumBindings: [],
    topicCategories: [...DEFAULT_TOPIC_GROUP_PRESETS],
    defaultRoutingMode: "auto",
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
          {
            id: "m-11",
            label: "🎯 گروه‌ها و هدایت موضوعی",
            callback: "menu:routing",
            row: 6,
            enabled: true,
          },
          {
            id: "m-12",
            label: "⏰ زمان‌بندی و تکرار",
            callback: "menu:schedule",
            row: 7,
            enabled: true,
          },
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
          { id: "c-15", label: "🏷 گروه‌ها و کلیدواژه", callback: "chcfg:groups", row: 8, enabled: true },
          { id: "c-16", label: "📰 تیتر بولد خط اول", callback: "chcfg:headline", row: 8, enabled: true },
          { id: "c-17", label: "📱 شبکه‌های اجتماعی", callback: "chcfg:social", row: 9, enabled: true },
          { id: "c-18", label: "⭐ کانال پیش‌فرض", callback: "chcfg:toggle_default", row: 9, enabled: true },
          {
            id: "c-back",
            label: "🔙 بازگشت به منوی اصلی",
            callback: "menu:home",
            row: 10,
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
    {
      id: "sub-main-routing",
      triggerCallback: "menu:routing",
      title: "🎯 گروه‌ها و هدایت موضوعی",
      message:
        "🎯 <b>انتشار چندکاناله و دسته‌بندی موضوعی</b>\nبرای تفکیک کانال‌ها (مثلاً سیاسی ۱ تا ۳ و ورزشی ۴ تا ۶)، ساخت خودکار تاپیک‌های گروه تلگرام، و مدیریت کانال گزارش خطا از دکمه‌های زیر استفاده کنید:",
      buttons: [
        { id: "smrt-1", label: "⭐ حالت پیش‌فرض‌ها", callback: "rt:mode:defaults", row: 1, enabled: true },
        { id: "smrt-2", label: "🎛 انتخاب با دکمه هنگام ارسال", callback: "rt:mode:ask", row: 1, enabled: true },
        { id: "smrt-3", label: "🤖 تشخیص خودکار هشتگ/کلیدواژه", callback: "rt:mode:auto", row: 2, enabled: true },
        { id: "smrt-4", label: "💬 ساخت و مدیریت تاپیک‌های گروه", callback: "rt:topics", row: 2, enabled: true },
        { id: "smrt-5", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 3, enabled: true },
      ],
    },
    {
      id: "sub-main-schedule",
      triggerCallback: "menu:schedule",
      title: "⏰ زمان‌بندی و تکرار",
      message:
        "⏰ <b>صف ارسال با تاخیر، زمان‌دار و تکرارشونده</b>\nبا دستور <code>/delay دقیقه | متن</code> یا <code>/repeat دقیقه | متن</code> پیام زمان‌دار بسازید، یا صف فعلی را مدیریت کنید:",
      buttons: [
        { id: "smsc-1", label: "📋 لیست و مدیریت صف", callback: "sched:list", row: 1, enabled: true },
        { id: "smsc-2", label: "⏱ ثبت ارسال با تاخیر", callback: "sched:new_delay", row: 2, enabled: true },
        { id: "smsc-3", label: "🔁 ثبت ارسال تکرارشونده", callback: "sched:new_repeat", row: 2, enabled: true },
        { id: "smsc-4", label: "🔙 بازگشت به منوی اصلی", callback: "menu:home", row: 3, enabled: true },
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
    {
      id: "sub-ch-groups",
      triggerCallback: "chcfg:groups",
      title: "🏷 گروه‌ها و کلیدواژه",
      message: "🏷 <b>گروه‌های موضوعی و کلیدواژه‌های هدایت خودکار</b>\nاین کانال را در دسته‌هایی مثل «سیاسی» یا «ورزشی» عضو کنید تا با یک کلیک، دستور گروهی یا تاپیک تلگرام هم‌زمان با کانال‌های هم‌گروه منتشر شود:",
      buttons: [
        { id: "scg-1", label: "➕ افزودن نام گروه دلخواه", callback: "chgrp:custom", row: 1, enabled: true },
        { id: "scg-2", label: "🔑 تنظیم کلیدواژه‌های خودکار", callback: "chgrp:keywords", row: 1, enabled: true },
        { id: "scg-3", label: "🔙 بازگشت به کانال", callback: "submenu:back", row: 2, enabled: true },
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
    if (id === "main_panel") {
      const hasRouting = mappedButtons.some((b) => b.callback === "menu:routing");
      const hasSchedule = mappedButtons.some((b) => b.callback === "menu:schedule");
      if (!hasRouting) {
        mappedButtons.push({
          id: "m-11",
          label: "🎯 گروه‌ها و هدایت موضوعی",
          callback: "menu:routing",
          row: 6,
          enabled: true,
        });
      }
      if (!hasSchedule) {
        mappedButtons.push({
          id: "m-12",
          label: "⏰ زمان‌بندی و تکرار",
          callback: "menu:schedule",
          row: 7,
          enabled: true,
        });
      }
    }
    if (id === "channel_menu") {
      const hasDelivery = mappedButtons.some((b) => b.callback === "chcfg:delivery");
      const hasTest = mappedButtons.some((b) => b.callback === "chcfg:test_post");
      const hasGroups = mappedButtons.some((b) => b.callback === "chcfg:groups");
      const hasHeadline = mappedButtons.some((b) => b.callback === "chcfg:headline");
      const hasSocial = mappedButtons.some((b) => b.callback === "chcfg:social");
      const hasToggleDefault = mappedButtons.some((b) => b.callback === "chcfg:toggle_default");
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
      if (!hasGroups) {
        mappedButtons.push({
          id: "c-15",
          label: "🏷 گروه‌ها و کلیدواژه",
          callback: "chcfg:groups",
          row: 8,
          enabled: true,
        });
      }
      if (!hasHeadline) {
        mappedButtons.push({
          id: "c-16",
          label: "📰 تیتر بولد خط اول",
          callback: "chcfg:headline",
          row: 8,
          enabled: true,
        });
      }
      if (!hasSocial) {
        mappedButtons.push({
          id: "c-17",
          label: "📱 شبکه‌های اجتماعی",
          callback: "chcfg:social",
          row: 9,
          enabled: true,
        });
      }
      if (!hasToggleDefault) {
        mappedButtons.push({
          id: "c-18",
          label: "⭐ کانال پیش‌فرض",
          callback: "chcfg:toggle_default",
          row: 9,
          enabled: true,
        });
      }
      if (backBtn && backBtn.row <= 9) {
        backBtn.row = 10;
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

function isDisallowedPrivateHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function safeExternalUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !isDisallowedPrivateHost(parsed.hostname)
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeTelegramChatIdInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const tgUrlMatch = /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{5,32})(?:\/.*|\?.*)?$/i.exec(
    trimmed
  );
  if (tgUrlMatch) {
    return `@${tgUrlMatch[1]}`.slice(0, 64);
  }
  return trimmed.slice(0, 64);
}

export function isValidTelegramChatId(raw: string): boolean {
  const value = normalizeTelegramChatIdInput(raw);
  return /^@[a-zA-Z0-9_]{5,32}$/.test(value) || /^-?\d{5,20}$/.test(value);
}

export function normalizeTopicGroupName(raw: string): string {
  return raw
    .trim()
    .replace(/^[#!]+/, "")
    .replace(/\s+/g, " ")
    .slice(0, 40);
}

export function normalizeTopicGroupList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const clean = normalizeTopicGroupName(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 10) break;
  }
  return out;
}

export function normalizeTopicCategoryRegistry(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const clean = normalizeTopicGroupName(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 30) break;
  }
  return out;
}

export function normalizeRoutingKeywordList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 20) break;
  }
  return out;
}

export interface ChannelGroupSummary {
  name: string;
  count: number;
  channelIds: string[];
}

export function collectChannelGroups(channels: ChannelConfig[]): ChannelGroupSummary[] {
  const map = new Map<string, { name: string; channelIds: string[] }>();
  for (const ch of channels) {
    const groups = normalizeTopicGroupList(ch.topicGroups);
    for (const g of groups) {
      const key = g.toLowerCase();
      const entry = map.get(key) ?? { name: g, channelIds: [] };
      if (!entry.channelIds.includes(ch.id)) {
        entry.channelIds.push(ch.id);
      }
      map.set(key, entry);
    }
  }
  return Array.from(map.values()).map((entry) => ({
    name: entry.name,
    count: entry.channelIds.length,
    channelIds: entry.channelIds,
  }));
}

export function getChannelsForGroup(
  channels: ChannelConfig[],
  groupName: string
): ChannelConfig[] {
  const target = normalizeTopicGroupName(groupName).toLowerCase();
  if (!target) return [];
  return channels.filter((ch) =>
    normalizeTopicGroupList(ch.topicGroups).some((g) => g.toLowerCase() === target)
  );
}

export interface TopicRoutingMatch {
  source: "forum_topic" | "explicit_tag" | "keyword" | "none";
  matchedGroups: string[];
  channels: ChannelConfig[];
  matchedKeywords: string[];
  forumBinding?: ForumTopicBinding;
  cleanedText: string;
}

function normalizePersianChars(raw: string): string {
  return raw
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ");
}

function normalizeTagToken(raw: string): string {
  return normalizePersianChars(raw)
    .trim()
    .replace(/^[#!]+/, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function matchTopicRouting(options: {
  rawText: string;
  channels: ChannelConfig[];
  forumBindings?: ForumTopicBinding[];
  chatId?: string | number;
  threadId?: number;
  topicTitle?: string;
}): TopicRoutingMatch {
  const { rawText, channels, forumBindings = [], chatId, threadId, topicTitle } = options;

  // 1. Telegram Supergroup Forum Topic binding
  if (chatId !== undefined && chatId !== null && String(chatId).trim() !== "") {
    const cid = String(chatId).trim().toLowerCase();
    const tid = Number.isFinite(threadId) ? Math.max(0, Number(threadId)) : 0;
    const normTitle = topicTitle ? normalizePersianChars(topicTitle).trim().toLowerCase() : "";

    let binding = forumBindings.find(
      (b) => String(b.chatId).trim().toLowerCase() === cid && Number(b.threadId || 0) === tid
    );
    // Telegram General topic sometimes reports message_thread_id = 1 or omitted (0)
    if (!binding && tid === 1) {
      binding = forumBindings.find(
        (b) => String(b.chatId).trim().toLowerCase() === cid && Number(b.threadId || 0) === 0
      );
    } else if (!binding && tid === 0) {
      binding = forumBindings.find(
        (b) => String(b.chatId).trim().toLowerCase() === cid && Number(b.threadId || 0) === 1
      );
    }
    // Self-heal match by exact topic title inside the same chat if threadId differs
    if (!binding && normTitle) {
      binding = forumBindings.find(
        (b) =>
          String(b.chatId).trim().toLowerCase() === cid &&
          normalizePersianChars(b.topicTitle || "").trim().toLowerCase() === normTitle
      );
    }

    if (binding) {
      if (binding.targetType === "reports") {
        return {
          source: "forum_topic",
          matchedGroups: [binding.groupName || "گزارشات ربات"],
          channels: [],
          matchedKeywords: [],
          forumBinding: binding,
          cleanedText: rawText,
        };
      }
      if (binding.targetType === "channel") {
        const targetIds = new Set<string>();
        if (Array.isArray(binding.targetChannelIds)) {
          for (const cidVal of binding.targetChannelIds) {
            if (typeof cidVal === "string" && cidVal.trim()) {
              targetIds.add(cidVal.trim());
            }
          }
        }
        if (binding.targetChannelId && binding.targetChannelId.trim()) {
          targetIds.add(binding.targetChannelId.trim());
        }
        const targetGroupKey = normalizePersianChars(binding.groupName || "").trim().toLowerCase();
        const directChannels =
          targetIds.size > 0
            ? channels.filter((ch) => targetIds.has(ch.id))
            : channels.filter(
                (ch) =>
                  normalizePersianChars(ch.name).trim().toLowerCase() === targetGroupKey ||
                  ch.chatId.trim().toLowerCase() === targetGroupKey
              );
        return {
          source: "forum_topic",
          matchedGroups:
            directChannels.length > 0
              ? directChannels.map((c) => c.name)
              : [binding.groupName],
          channels: directChannels,
          matchedKeywords: [],
          forumBinding: binding,
          cleanedText: rawText,
        };
      }
      const groupChannels = getChannelsForGroup(channels, binding.groupName);
      return {
        source: "forum_topic",
        matchedGroups: [binding.groupName],
        channels: groupChannels,
        matchedKeywords: [],
        forumBinding: binding,
        cleanedText: rawText,
      };
    }
  }

  // 2. Explicit routing directives (!گروه) or group hashtags (#گروه) checked BEFORE cleanup strips hashtags
  const groups = collectChannelGroups(channels);
  const groupByToken = new Map<string, string>();
  for (const g of groups) {
    groupByToken.set(normalizeTagToken(g.name), g.name);
  }

  let workingText = rawText;
  const matchedGroupSet = new Map<string, string>();

  // Standalone directive lines or tokens like !سیاسی or >>ورزشی are stripped after matching
  const directiveRegex = /(?:^|\s)(?:!|>>)([\p{L}\p{N}_\u200c]{2,40})(?=\s|$)/gu;
  workingText = workingText.replace(directiveRegex, (full, token: string) => {
    const found = groupByToken.get(normalizeTagToken(token));
    if (found) {
      matchedGroupSet.set(found.toLowerCase(), found);
      return "";
    }
    return full;
  });
  workingText = workingText.replace(/[ \t]{2,}/g, " ").replace(/^\s+|\s+$/g, "");

  // Hashtag matching (#سیاسی, #اخبار_ورزشی) — kept in text for normal cleanup rules to govern
  const hashtagRegex = /#([\p{L}\p{N}_\u200c]{2,40})/gu;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = hashtagRegex.exec(rawText)) !== null) {
    const found = groupByToken.get(normalizeTagToken(tagMatch[1]));
    if (found) {
      matchedGroupSet.set(found.toLowerCase(), found);
    }
  }

  if (matchedGroupSet.size > 0) {
    const matchedGroups = Array.from(matchedGroupSet.values());
    const channelMap = new Map<string, ChannelConfig>();
    for (const grp of matchedGroups) {
      for (const ch of getChannelsForGroup(channels, grp)) {
        channelMap.set(ch.id, ch);
      }
    }
    return {
      source: "explicit_tag",
      matchedGroups,
      channels: Array.from(channelMap.values()),
      matchedKeywords: [],
      cleanedText: workingText,
    };
  }

  // 3. Per-channel auto-routing keywords (case-insensitive & Arabic/Persian normalized substring match)
  const lowerText = normalizePersianChars(rawText).toLowerCase();
  if (lowerText.trim()) {
    const channelMap = new Map<string, ChannelConfig>();
    const kwMatched = new Set<string>();
    const grpMatched = new Map<string, string>();

    for (const ch of channels) {
      const keywords = normalizeRoutingKeywordList(ch.routingKeywords);
      let hit = false;
      for (const kw of keywords) {
        const normKw = normalizePersianChars(kw).toLowerCase();
        if (normKw && lowerText.includes(normKw)) {
          kwMatched.add(kw);
          hit = true;
        }
      }
      if (hit) {
        channelMap.set(ch.id, ch);
        for (const g of normalizeTopicGroupList(ch.topicGroups)) {
          grpMatched.set(g.toLowerCase(), g);
        }
      }
    }

    if (channelMap.size > 0) {
      const matchedGroups = Array.from(grpMatched.values());
      for (const grp of matchedGroups) {
        for (const ch of getChannelsForGroup(channels, grp)) {
          channelMap.set(ch.id, ch);
        }
      }
      return {
        source: "keyword",
        matchedGroups,
        channels: Array.from(channelMap.values()),
        matchedKeywords: Array.from(kwMatched),
        cleanedText: rawText,
      };
    }
  }

  return {
    source: "none",
    matchedGroups: [],
    channels: [],
    matchedKeywords: [],
    cleanedText: rawText,
  };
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

export function applyBoldFirstLine(text: string): { text: string; applied: boolean } {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const plain = stripHtmlTags(line).trim();
    if (!plain) continue;
    if (/^\s*<(?:b|strong)\b[^>]*>[\s\S]*<\/(?:b|strong)>\s*$/i.test(line)) {
      return { text, applied: false };
    }
    const cleanInside = line.replace(/<\/?(?:b|strong)\b[^>]*>/gi, "").trim();
    if (!cleanInside) return { text, applied: false };
    lines[i] = `<b>${cleanInside}</b>`;
    return { text: lines.join("\n"), applied: true };
  }
  return { text, applied: false };
}

export function formatCaption(options: {
  rawText: string;
  channel: ChannelConfig;
  defaultChannelSignature: string;
  messenger: ExtendedMessengerKey;
  hasMedia: boolean;
  boldFirstLine?: boolean;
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

  const shouldBoldFirstLine =
    typeof options.boldFirstLine === "boolean"
      ? options.boldFirstLine
      : channel.boldFirstLine !== false;
  if (shouldBoldFirstLine && text) {
    const bolded = applyBoldFirstLine(text);
    text = bolded.text;
    if (bolded.applied) {
      applied.add("تیتر بولد خط اول");
    }
  }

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
  const isSocial = (SOCIAL_PLATFORMS as readonly string[]).includes(messenger);
  if ((messenger === "rubika" && hasMedia) || isSocial) {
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
