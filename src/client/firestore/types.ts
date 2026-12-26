/**
 * @file src/client/firestore/types.ts
 * @summary انواع داده‌ای، پلن‌های پیش‌فرض و توابع کمکی مشترک لایه Firestore کلاینت.
 * @description
 * از `src/client/firestoreService.ts` تفکیک شده است تا ساختار اسناد و تنظیمات پایه
 * به‌صورت متمرکز نگهداری و بدون تغییر مسیر importهای موجود در برنامه استفاده شوند.
 */
import type { Timestamp } from "firebase/firestore";
import type {
  DomesticMessengerKey,
  ForumTopicBinding,
  SocialPlatformKey,
} from "../../shared/studio";

export type RuleScopeValue = "off" | "line" | "match";

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
  plan: "free_trial" | "starter" | "pro" | "enterprise";
  status: "ACTIVE" | "SUSPENDED";
  telegramUserId?: string;
}

export interface WorkspaceDoc {
  id: string;
  ownerId: string;
  name: string;
  defaultSignature: string;
  supportUsername: string;
  announcementUsername: string;
  language: "fa" | "ar" | "en";
  status: "ACTIVE" | "SUSPENDED";
  modules: Record<DomesticMessengerKey | "transfer_bots", boolean>;
  socialModules?: Record<SocialPlatformKey, boolean>;
  topicForumBindings?: ForumTopicBinding[];
  topicCategories?: string[];
}

export interface PublishedPostDoc {
  id: string;
  workspaceId: string;
  ownerId: string;
  channelId: string;
  channelName: string;
  chatId: string;
  rawText: string;
  formattedText: string;
  status: "DRAFT" | "PUBLISHED" | "EDITED" | "DELETED" | "FAILED";
  telegramMessageId: number;
  errorMessage: string;
  mediaType?: "" | "photo" | "video";
  mediaUrl?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PlanDoc {
  id: string;
  name: string;
  subtitle: string;
  priceToman: number;
  durationDays: number;
  maxChannels: number;
  domesticRelaysIncluded: boolean;
  features: string[];
  order: number;
  isActive: boolean;
}

export interface SubscriptionRequestDoc {
  id: string;
  ownerId: string;
  workspaceId: string;
  workspaceName: string;
  planId: string;
  planName: string;
  note: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt?: Timestamp;
}

export interface PlatformSettingsDoc {
  botName: string;
  botUsername: string;
  panelSubtitle: string;
  supportUsername: string;
  announcementUsername: string;
  defaultSignature: string;
  forceSubscriptionEnabled: boolean;
  reportBackupEnabled: boolean;
  modules: Record<DomesticMessengerKey | "transfer_bots", boolean>;
  socialModules?: Record<SocialPlatformKey, boolean>;
}

export interface PlatformAdminMetaDoc {
  adminPhone: string;
  adminTelegramId: string;
}

export const DEFAULT_PLANS: PlanDoc[] = [
  {
    id: "free_trial",
    name: "آزمایشی ۳ روزه",
    subtitle: "برای تست رایگان امکانات اصلی پیش از خرید",
    priceToman: 0,
    durationDays: 3,
    maxChannels: 2,
    domesticRelaysIncluded: true,
    features: [
      "اتصال تا ۲ کانال تلگرام",
      "قواعد کامل پاکسازی و امضای خودکار",
      "ارسال مستقیم و ویرایش پست پس از انتشار",
      "پیش‌نمایش خروجی ۵ پیام‌رسان داخلی",
    ],
    order: 1,
    isActive: true,
  },
  {
    id: "starter",
    name: "پایه",
    subtitle: "مناسب کانال‌های شخصی و تیم‌های کوچک",
    priceToman: 190000,
    durationDays: 30,
    maxChannels: 5,
    domesticRelaysIncluded: false,
    features: [
      "اتصال تا ۵ کانال تلگرام مستقل",
      "قواعد پاکسازی اختصاصی برای هر کانال",
      "واترمارک متنی روی پیش‌نمایش تصاویر",
      "تاریخچه کامل پیام‌های منتشرشده",
    ],
    order: 2,
    isActive: true,
  },
  {
    id: "pro",
    name: "حرفه‌ای رسانه",
    subtitle: "مناسب رسانه‌ها و شبکه‌های چندکاناله فعال",
    priceToman: 490000,
    durationDays: 30,
    maxChannels: 25,
    domesticRelaysIncluded: true,
    features: [
      "اتصال تا ۲۵ کانال تلگرام مستقل",
      "ارسال هم‌زمان به پیام‌رسان‌های داخلی فعال",
      "مدیریت منوها و عضویت اجباری اختصاصی",
      "پشتیبانی مستقیم و اولویت‌دار",
    ],
    order: 3,
    isActive: true,
  },
];

export const PLAN_LABELS: Record<UserProfileDoc["plan"], string> = {
  free_trial: "آزمایشی ۳ روزه",
  starter: "پایه",
  pro: "حرفه‌ای رسانه",
  enterprise: "سازمانی",
};

export function normalizeTelegramUsername(raw: string, fallback = ""): string {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, "")
    .replace(/^@/, "")
    .replace(/[^a-zA-Z0-9_]/g, "")
    .slice(0, 32);
  if (cleaned.length >= 3) return cleaned;
  return cleaned.length === 0 ? fallback : fallback;
}
