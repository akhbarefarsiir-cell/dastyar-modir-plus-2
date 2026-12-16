import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from "firebase/firestore";
import {
  applyDefaultButtonIcons,
  buildDefaultChannelFollowSignature,
  createDefaultStudioConfig,
  DEFAULT_TOPIC_GROUP_PRESETS,
  isValidWatermarkImageUrl,
  normalizeRoutingKeywordList,
  normalizeTelegramChatIdInput,
  normalizeTopicCategoryRegistry,
  normalizeTopicGroupList,
  SCREEN_ORDER,
  type ChannelConfig,
  type ChannelFontPreset,
  type CustomCleanupRule,
  type DomesticMessengerKey,
  type ForceSubChannel,
  type ForumTopicBinding,
  type ForumTopicTargetType,
  type MenuScreenConfig,
  type MenuScreenId,
  type NamedCleanupRule,
  type QueueMode,
  type SocialPlatformKey,
  type WatermarkPosition,
} from "../shared/studio";
import {
  DEFAULT_BOT_USERNAME,
  DEFAULT_PANEL_SUBTITLE,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_PHONE,
  SUPER_ADMIN_PHONE_E164,
} from "../shared/studio";
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from "./firebase";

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

function ruleToScope(rule: NamedCleanupRule): RuleScopeValue {
  return rule.enabled ? rule.scope : "off";
}

function scopeToRule(scope: RuleScopeValue | undefined): NamedCleanupRule {
  if (scope === "off") return { enabled: false, scope: "line" };
  if (scope === "match") return { enabled: true, scope: "match" };
  return { enabled: true, scope: "line" };
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, "");
}

function extractFirestoreErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof (error as { code?: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  return "";
}

function summarizeChannelPayloadShape(
  fields: ReturnType<typeof buildMutableChannelFields>
): Record<string, unknown> {
  return {
    nameLen: fields.name.length,
    chatIdLen: fields.chatId.length,
    chatIdMatchesRule: /^@[a-zA-Z0-9_]{3,32}$|^-?[0-9]{5,20}$/.test(fields.chatId),
    topicGroupsLen: fields.topicGroups.length,
    topicGroupsFirstLen: fields.topicGroups[0]?.length ?? 0,
    routingKeywordsLen: fields.routingKeywords.length,
    routingKeywordsFirstLen: fields.routingKeywords[0]?.length ?? 0,
    signatureLen: fields.signature.length,
    verifiedTitleLen: fields.verifiedTitle.length,
    customRulesLen: fields.customRules.length,
    watermarkTextLen: fields.watermarkText.length,
    watermarkImageUrlLen: fields.watermarkImageUrl.length,
    watermarkImageUrlPrefix: fields.watermarkImageUrl.slice(0, 24),
    watermarkOpacity: fields.watermarkOpacity,
    watermarkSize: fields.watermarkSize,
    queueMode: fields.queueMode,
  };
}

export function formatFirestoreErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === "string" && parsed.error) {
      detail = parsed.error;
    }
  } catch {
    // Plain error message
  }
  const lower = detail.toLowerCase();
  if (lower.includes("permission-denied") || lower.includes("missing or insufficient permissions")) {
    return `${fallback} (دسترسی یا اعتبارسنجی قوانین Firestore رد شد؛ لطفاً صفحه را نوسازی کنید یا ورود خود را بررسی نمایید.)`;
  }
  if (lower.includes("unavailable") || lower.includes("offline")) {
    return `${fallback} (ارتباط با پایگاه‌داده برقرار نیست؛ اینترنت یا فیلترشکن را بررسی کنید.)`;
  }
  return detail ? `${fallback}: ${detail.slice(0, 140)}` : fallback;
}

function sanitizeForumBindingsInput(raw: unknown): ForumTopicBinding[] {
  if (!Array.isArray(raw)) return [];
  const out: ForumTopicBinding[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const chatId = typeof rec.chatId === "string" ? rec.chatId.trim().slice(0, 64) : "";
    const groupName = typeof rec.groupName === "string" ? rec.groupName.trim().slice(0, 40) : "";
    if (!chatId || !groupName) continue;
    const threadId = Number.isFinite(Number(rec.threadId)) ? Math.max(0, Math.floor(Number(rec.threadId))) : 0;
    const key = `${chatId}:${threadId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const targetType: ForumTopicTargetType =
      rec.targetType === "channel" || rec.targetType === "reports" ? rec.targetType : "group";
    const targetChannelIds: string[] = [];
    if (Array.isArray(rec.targetChannelIds)) {
      for (const cidVal of rec.targetChannelIds) {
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
      typeof rec.targetChannelId === "string" && rec.targetChannelId.trim()
        ? rec.targetChannelId.trim().slice(0, 128)
        : undefined;
    if (legacyId && !targetChannelIds.includes(legacyId)) {
      targetChannelIds.unshift(legacyId);
    }
    const targetChannelId = targetChannelIds[0];
    out.push({
      id: typeof rec.id === "string" && rec.id ? rec.id.slice(0, 48) : makeDocId("ft"),
      chatId,
      chatTitle: typeof rec.chatTitle === "string" ? rec.chatTitle.trim().slice(0, 100) : chatId,
      threadId,
      topicTitle: typeof rec.topicTitle === "string" ? rec.topicTitle.trim().slice(0, 80) : `تاپیک ${threadId}`,
      groupName,
      targetType,
      ...(targetChannelId ? { targetChannelId } : {}),
      ...(targetChannelIds.length > 0 ? { targetChannelIds } : {}),
    });
    if (out.length >= 80) break;
  }
  return out;
}

export async function checkIsAdminUser(user: User): Promise<boolean> {
  return (
    (user.emailVerified === true &&
      user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) ||
    user.phoneNumber === SUPER_ADMIN_PHONE_E164
  );
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, "users", user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfileDoc;
      return {
        uid: data.uid,
        email: data.email,
        displayName: data.displayName || user.displayName || "کاربر",
        role: data.role,
        plan: data.plan,
        status: data.status,
        telegramUserId: data.telegramUserId || "",
      };
    }

    const email = (user.email || "").slice(0, 200);
    const displayName = (user.displayName || email.split("@")[0] || "کاربر").slice(0, 120);
    await setDoc(ref, {
      uid: user.uid,
      email,
      displayName,
      role: "user",
      plan: "free_trial",
      status: "ACTIVE",
      telegramUserId: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      uid: user.uid,
      email,
      displayName,
      role: "user",
      plan: "free_trial",
      status: "ACTIVE",
      telegramUserId: "",
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureDefaultWorkspace(user: User): Promise<WorkspaceDoc> {
  const path = "workspaces";
  try {
    const q = query(
      collection(db, "workspaces"),
      where("ownerId", "==", user.uid),
      limit(1)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const first = snap.docs[0];
      const d = first.data();
      return {
        id: first.id,
        ownerId: String(d.ownerId),
        name: String(d.name),
        defaultSignature: String(d.defaultSignature ?? ""),
        supportUsername: String(d.supportUsername ?? ""),
        announcementUsername: String(d.announcementUsername ?? ""),
        language: (d.language as "fa" | "ar" | "en") || "fa",
        status: (d.status as "ACTIVE" | "SUSPENDED") || "ACTIVE",
        modules: {
          rubika: Boolean(d.modules?.rubika ?? true),
          bale: Boolean(d.modules?.bale ?? true),
          eitaa: Boolean(d.modules?.eitaa ?? true),
          soroush: Boolean(d.modules?.soroush ?? true),
          igap: Boolean(d.modules?.igap ?? true),
          transfer_bots: Boolean(d.modules?.transfer_bots ?? true),
        },
        socialModules: {
          instagram: Boolean(d.socialModules?.instagram ?? true),
          youtube: Boolean(d.socialModules?.youtube ?? true),
          aparat: Boolean(d.socialModules?.aparat ?? true),
          tiktok: Boolean(d.socialModules?.tiktok ?? true),
          twitter: Boolean(d.socialModules?.twitter ?? true),
          virasty: Boolean(d.socialModules?.virasty ?? true),
        },
        topicForumBindings: sanitizeForumBindingsInput(d.topicForumBindings),
        topicCategories: Array.isArray(d.topicCategories)
          ? normalizeTopicCategoryRegistry(d.topicCategories)
          : [...DEFAULT_TOPIC_GROUP_PRESETS],
      };
    }

    const wsId = `ws_${user.uid.slice(0, 20).replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const workspaceName = `فضای کاری ${(user.displayName || "من").slice(0, 40)}`;
    const defaults = createDefaultStudioConfig();
    const docData = {
      ownerId: user.uid,
      name: workspaceName,
      defaultSignature: defaults.defaultChannelSignature,
      supportUsername: defaults.supportUsername,
      announcementUsername: defaults.announcementChannelUsername,
      language: "fa" as const,
      status: "ACTIVE" as const,
      modules: { ...defaults.modules },
      socialModules: { ...defaults.socialModules! },
      topicForumBindings: [] as ForumTopicBinding[],
      topicCategories: [...DEFAULT_TOPIC_GROUP_PRESETS],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, "workspaces", wsId), docData);
    return {
      id: wsId,
      ownerId: docData.ownerId,
      name: docData.name,
      defaultSignature: docData.defaultSignature,
      supportUsername: docData.supportUsername,
      announcementUsername: docData.announcementUsername,
      language: docData.language,
      status: docData.status,
      modules: docData.modules,
      socialModules: docData.socialModules,
      topicForumBindings: [],
      topicCategories: docData.topicCategories,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateWorkspaceDoc(
  workspaceId: string,
  patch: Partial<
    Pick<
      WorkspaceDoc,
      | "name"
      | "defaultSignature"
      | "supportUsername"
      | "announcementUsername"
      | "language"
      | "modules"
      | "socialModules"
      | "topicForumBindings"
      | "topicCategories"
    >
  >
): Promise<void> {
  const path = `workspaces/${workspaceId}`;
  const ref = doc(db, "workspaces", workspaceId);
  const mutablePatch = {
    ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 100) || "فضای کاری" } : {}),
    ...(patch.defaultSignature !== undefined
      ? { defaultSignature: patch.defaultSignature.slice(0, 600) }
      : {}),
    ...(patch.supportUsername !== undefined
      ? { supportUsername: patch.supportUsername.replace(/^@/, "").slice(0, 64) }
      : {}),
    ...(patch.announcementUsername !== undefined
      ? { announcementUsername: patch.announcementUsername.replace(/^@/, "").slice(0, 64) }
      : {}),
    ...(patch.language !== undefined ? { language: patch.language } : {}),
    ...(patch.modules !== undefined ? { modules: patch.modules } : {}),
    ...(patch.socialModules !== undefined ? { socialModules: patch.socialModules } : {}),
    ...(patch.topicForumBindings !== undefined
      ? { topicForumBindings: sanitizeForumBindingsInput(patch.topicForumBindings) }
      : {}),
    ...(patch.topicCategories !== undefined
      ? { topicCategories: normalizeTopicCategoryRegistry(patch.topicCategories) }
      : {}),
  };
  try {
    await updateDoc(ref, {
      ...mutablePatch,
      updatedAt: serverTimestamp(),
    });
  } catch (updateErr) {
    console.warn(`[Firestore] updateDoc(${path}) failed, trying setDoc fallback:`, updateErr);
    // Fallback: heal legacy workspace documents missing required fields or containing stale keys
    try {
      const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
      const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
      const defaults = createDefaultStudioConfig();
      const existingOwnerId =
        typeof existingData.ownerId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.ownerId)
          ? existingData.ownerId
          : auth.currentUser?.uid || "";
      const existingCreatedAt = existingData.createdAt;
      const hasValidCreatedAt =
        Boolean(existingCreatedAt) &&
        typeof (existingCreatedAt as { toMillis?: unknown }).toMillis === "function";

      const rawModules = (existingData.modules as Record<string, unknown> | undefined) ?? {};
      const baseModules = {
        rubika: Boolean(rawModules.rubika ?? defaults.modules.rubika),
        bale: Boolean(rawModules.bale ?? defaults.modules.bale),
        eitaa: Boolean(rawModules.eitaa ?? defaults.modules.eitaa),
        soroush: Boolean(rawModules.soroush ?? defaults.modules.soroush),
        igap: Boolean(rawModules.igap ?? defaults.modules.igap),
        transfer_bots: Boolean(rawModules.transfer_bots ?? defaults.modules.transfer_bots),
      };
      const rawSocial = (existingData.socialModules as Record<string, unknown> | undefined) ?? {};
      const baseSocial = {
        instagram: Boolean(rawSocial.instagram ?? true),
        youtube: Boolean(rawSocial.youtube ?? true),
        aparat: Boolean(rawSocial.aparat ?? true),
        tiktok: Boolean(rawSocial.tiktok ?? true),
        twitter: Boolean(rawSocial.twitter ?? true),
        virasty: Boolean(rawSocial.virasty ?? true),
      };

      const rawLang = existingData.language;
      const safeLang: "fa" | "ar" | "en" =
        rawLang === "ar" || rawLang === "en" ? rawLang : "fa";
      const safeStatus: "ACTIVE" | "SUSPENDED" =
        existingData.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";

      await setDoc(ref, {
        ownerId: existingOwnerId,
        name: String(existingData.name || "فضای کاری من").trim().slice(0, 100) || "فضای کاری من",
        defaultSignature: String(existingData.defaultSignature ?? defaults.defaultChannelSignature).slice(0, 600),
        supportUsername: String(existingData.supportUsername ?? defaults.supportUsername).replace(/^@/, "").slice(0, 64),
        announcementUsername: String(existingData.announcementUsername ?? defaults.announcementChannelUsername)
          .replace(/^@/, "")
          .slice(0, 64),
        language: safeLang,
        status: safeStatus,
        modules: baseModules,
        socialModules: baseSocial,
        topicForumBindings: sanitizeForumBindingsInput(existingData.topicForumBindings),
        topicCategories: Array.isArray(existingData.topicCategories)
          ? normalizeTopicCategoryRegistry(existingData.topicCategories)
          : [...DEFAULT_TOPIC_GROUP_PRESETS],
        ...mutablePatch,
        createdAt: hasValidCreatedAt ? existingCreatedAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path, {
        phase: "setDocFallback",
        updateErrorCode: extractFirestoreErrorCode(updateErr),
        updateErrorMessage: updateErr instanceof Error ? updateErr.message : String(updateErr),
        setDocErrorCode: extractFirestoreErrorCode(error),
        patchKeys: Object.keys(mutablePatch),
      });
    }
  }
}

export function mapDocToChannel(id: string, d: Record<string, unknown>): ChannelConfig & { verifiedTitle: string } {
  const relays = (d.relays as Record<string, string> | undefined) ?? {};
  const socialRelays = (d.socialRelays as Record<string, string> | undefined) ?? {};
  const rawCustom = Array.isArray(d.customRules) ? (d.customRules as CustomCleanupRule[]) : [];
  const customRules: CustomCleanupRule[] = rawCustom
    .slice(0, 20)
    .filter((r) => r && typeof r.pattern === "string")
    .map((r, i) => ({
      id: typeof r.id === "string" && r.id ? r.id.slice(0, 48) : `cr-${i}`,
      label: typeof r.label === "string" ? r.label.slice(0, 60) : "",
      pattern: r.pattern.slice(0, 160),
      isRegex: Boolean(r.isRegex),
      scope: r.scope === "match" ? "match" : "line",
      enabled: Boolean(r.enabled ?? true),
    }));
  const fontRaw = d.fontPreset;
  const fontPreset: ChannelFontPreset =
    fontRaw === "vazirmatn_bold" || fontRaw === "vazirmatn_medium" || fontRaw === "mono"
      ? fontRaw
      : "default";

  return {
    id,
    name: String(d.name ?? ""),
    chatId: String(d.chatId ?? ""),
    isDefault: Boolean(d.isDefault),
    topicGroups: normalizeTopicGroupList(d.topicGroups),
    routingKeywords: normalizeRoutingKeywordList(d.routingKeywords),
    queueMode: (d.queueMode as QueueMode) || "IMMEDIATE",
    useDefaultSignature: Boolean(d.useDefaultSignature ?? true),
    signature: String(d.signature ?? ""),
    signaturePosition:
      d.signaturePosition === "start" || d.signaturePosition === "middle"
        ? d.signaturePosition
        : "end",
    mediaPosition: d.mediaPosition === "bottom" ? "bottom" : "top",
    boldFirstLine: d.boldFirstLine !== false,
    verifiedTitle: String(d.verifiedTitle ?? ""),
    cleanup: {
      generalBundle: Boolean(d.generalCleanup ?? true),
      rules: {
        telegramIds: scopeToRule(d.removeTelegramIds as RuleScopeValue),
        hashtags: scopeToRule(d.removeHashtags as RuleScopeValue),
        internalLinks: scopeToRule(d.removeInternalLinks as RuleScopeValue),
        externalLinks: scopeToRule(d.removeExternalLinks as RuleScopeValue),
        internalHyperlinks: scopeToRule(d.removeInternalHyperlinks as RuleScopeValue),
        externalHyperlinks: scopeToRule(d.removeExternalHyperlinks as RuleScopeValue),
      },
      customRules,
    },
    watermark: {
      enabled: Boolean(d.watermarkEnabled ?? false),
      mode: d.watermarkMode === "image" ? "image" : "text",
      text: String(d.watermarkText ?? ""),
      imageDataUrl: typeof d.watermarkImageUrl === "string" ? d.watermarkImageUrl : "",
      position:
        d.watermarkPosition === "bottom-right" ||
        d.watermarkPosition === "bottom-left" ||
        d.watermarkPosition === "top-right" ||
        d.watermarkPosition === "top-left" ||
        d.watermarkPosition === "center" ||
        d.watermarkPosition === "random"
          ? d.watermarkPosition
          : "bottom-left",
      opacity: Math.max(20, Math.min(100, Number(d.watermarkOpacity ?? 75))),
      size: Math.max(50, Math.min(200, Number(d.watermarkSize ?? 100))),
    },
    fontPreset,
    silentMode: Boolean(d.silentMode ?? false),
    disableWebPagePreview: Boolean(d.disableWebPagePreview ?? false),
    relays: {
      rubika: { enabled: Boolean(relays.rubika), target: relays.rubika || "" },
      bale: { enabled: Boolean(relays.bale), target: relays.bale || "" },
      eitaa: { enabled: Boolean(relays.eitaa), target: relays.eitaa || "" },
      soroush: { enabled: Boolean(relays.soroush), target: relays.soroush || "" },
      igap: { enabled: Boolean(relays.igap), target: relays.igap || "" },
    },
    socialRelays: {
      instagram: { enabled: Boolean(socialRelays.instagram), target: socialRelays.instagram || "" },
      youtube: { enabled: Boolean(socialRelays.youtube), target: socialRelays.youtube || "" },
      aparat: { enabled: Boolean(socialRelays.aparat), target: socialRelays.aparat || "" },
      tiktok: { enabled: Boolean(socialRelays.tiktok), target: socialRelays.tiktok || "" },
      twitter: { enabled: Boolean(socialRelays.twitter), target: socialRelays.twitter || "" },
      virasty: { enabled: Boolean(socialRelays.virasty), target: socialRelays.virasty || "" },
    },
  };
}

export async function listWorkspaceChannels(
  workspaceId: string
): Promise<Array<ChannelConfig & { verifiedTitle: string }>> {
  const path = `workspaces/${workspaceId}/channels`;
  try {
    const q = query(collection(db, "workspaces", workspaceId, "channels"), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToChannel(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkspaceChannel(
  workspaceId: string,
  ownerId: string,
  input: { name: string; chatId: string; isDefault: boolean; verifiedTitle?: string }
): Promise<ChannelConfig & { verifiedTitle: string }> {
  const id = makeDocId("ch");
  const path = `workspaces/${workspaceId}/channels/${id}`;
  const cleanName = input.name.trim().slice(0, 100);
  const cleanChatId = normalizeTelegramChatIdInput(input.chatId);
  const cleanVerified = (input.verifiedTitle || "").trim().slice(0, 140);
  const defaultFollowSignature = buildDefaultChannelFollowSignature(cleanName, cleanChatId);
  const payload = {
    workspaceId,
    ownerId,
    name: cleanName,
    chatId: cleanChatId,
    isDefault: input.isDefault,
    topicGroups: [] as string[],
    routingKeywords: [] as string[],
    queueMode: "IMMEDIATE" as QueueMode,
    useDefaultSignature: false,
    signature: defaultFollowSignature,
    signaturePosition: "end" as const,
    mediaPosition: "top" as const,
    boldFirstLine: true,
    verifiedTitle: cleanVerified,
    generalCleanup: true,
    removeTelegramIds: "line" as RuleScopeValue,
    removeHashtags: "match" as RuleScopeValue,
    removeInternalLinks: "line" as RuleScopeValue,
    removeExternalLinks: "line" as RuleScopeValue,
    removeInternalHyperlinks: "match" as RuleScopeValue,
    removeExternalHyperlinks: "match" as RuleScopeValue,
    customRules: [] as CustomCleanupRule[],
    watermarkEnabled: true,
    watermarkMode: "text" as const,
    watermarkText: cleanChatId.slice(0, 80),
    watermarkImageUrl: "",
    watermarkPosition: "bottom-left" as WatermarkPosition,
    watermarkOpacity: 75,
    watermarkSize: 100,
    fontPreset: "default" as ChannelFontPreset,
    silentMode: false,
    disableWebPagePreview: false,
    relays: { rubika: "", bale: "", eitaa: "", soroush: "", igap: "" },
    socialRelays: {
      instagram: "",
      youtube: "",
      aparat: "",
      tiktok: "",
      twitter: "",
      virasty: "",
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, "workspaces", workspaceId, "channels", id), payload);
    return mapDocToChannel(id, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function buildMutableChannelFields(channel: ChannelConfig & { verifiedTitle?: string }) {
  const sr = channel.socialRelays;
  const rawImageUrl =
    typeof channel.watermark?.imageDataUrl === "string"
      ? channel.watermark.imageDataUrl.trim()
      : "";
  const safeWatermarkImageUrl =
    rawImageUrl && rawImageUrl.length <= 80_000 && isValidWatermarkImageUrl(rawImageUrl)
      ? rawImageUrl
      : "";
  const safeOpacity = Number.isFinite(Number(channel.watermark?.opacity))
    ? Math.max(20, Math.min(100, Math.round(Number(channel.watermark.opacity))))
    : 75;
  const safeSize = Number.isFinite(Number(channel.watermark?.size ?? 100))
    ? Math.max(50, Math.min(200, Math.round(Number(channel.watermark?.size ?? 100))))
    : 100;
  const safeQueueMode: QueueMode =
    channel.queueMode === "SCHEDULED" ||
    channel.queueMode === "RECURRING" ||
    channel.queueMode === "DRAFT"
      ? channel.queueMode
      : "IMMEDIATE";
  const safeFontPreset: ChannelFontPreset =
    channel.fontPreset === "vazirmatn_bold" ||
    channel.fontPreset === "vazirmatn_medium" ||
    channel.fontPreset === "mono"
      ? channel.fontPreset
      : "default";
  const safeWatermarkPos: WatermarkPosition =
    channel.watermark?.position === "bottom-right" ||
    channel.watermark?.position === "bottom-left" ||
    channel.watermark?.position === "top-right" ||
    channel.watermark?.position === "top-left" ||
    channel.watermark?.position === "center" ||
    channel.watermark?.position === "random"
      ? channel.watermark.position
      : "bottom-left";
  const safeChatId = normalizeTelegramChatIdInput(channel.chatId || "");

  return {
    name: channel.name.trim().slice(0, 100) || "کانال",
    chatId: safeChatId,
    isDefault: Boolean(channel.isDefault),
    topicGroups: normalizeTopicGroupList(channel.topicGroups),
    routingKeywords: normalizeRoutingKeywordList(channel.routingKeywords),
    queueMode: safeQueueMode,
    useDefaultSignature: Boolean(channel.useDefaultSignature),
    signature: (channel.signature || "").slice(0, 600),
    signaturePosition:
      channel.signaturePosition === "start" || channel.signaturePosition === "middle"
        ? channel.signaturePosition
        : ("end" as const),
    mediaPosition: channel.mediaPosition === "bottom" ? ("bottom" as const) : ("top" as const),
    boldFirstLine: channel.boldFirstLine !== false,
    verifiedTitle: (channel.verifiedTitle || "").slice(0, 140),
    generalCleanup: Boolean(channel.cleanup?.generalBundle ?? true),
    removeTelegramIds: ruleToScope(channel.cleanup?.rules?.telegramIds),
    removeHashtags: ruleToScope(channel.cleanup?.rules?.hashtags),
    removeInternalLinks: ruleToScope(channel.cleanup?.rules?.internalLinks),
    removeExternalLinks: ruleToScope(channel.cleanup?.rules?.externalLinks),
    removeInternalHyperlinks: ruleToScope(channel.cleanup?.rules?.internalHyperlinks),
    removeExternalHyperlinks: ruleToScope(channel.cleanup?.rules?.externalHyperlinks),
    customRules: (channel.cleanup?.customRules ?? []).slice(0, 20).map((r) => ({
      id: (r.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || makeDocId("cr"),
      label: (r.label || "").trim().slice(0, 60),
      pattern: (r.pattern || "").trim().slice(0, 160),
      isRegex: Boolean(r.isRegex),
      scope: r.scope === "match" ? ("match" as const) : ("line" as const),
      enabled: Boolean(r.enabled),
    })),
    watermarkEnabled: Boolean(channel.watermark?.enabled),
    watermarkMode: channel.watermark?.mode === "image" ? ("image" as const) : ("text" as const),
    watermarkText: (channel.watermark?.text || "").slice(0, 80),
    watermarkImageUrl: safeWatermarkImageUrl,
    watermarkPosition: safeWatermarkPos,
    watermarkOpacity: safeOpacity,
    watermarkSize: safeSize,
    fontPreset: safeFontPreset,
    silentMode: Boolean(channel.silentMode),
    disableWebPagePreview: Boolean(channel.disableWebPagePreview),
    relays: {
      rubika: channel.relays?.rubika?.enabled ? channel.relays.rubika.target.trim().slice(0, 100) : "",
      bale: channel.relays?.bale?.enabled ? channel.relays.bale.target.trim().slice(0, 100) : "",
      eitaa: channel.relays?.eitaa?.enabled ? channel.relays.eitaa.target.trim().slice(0, 100) : "",
      soroush: channel.relays?.soroush?.enabled ? channel.relays.soroush.target.trim().slice(0, 100) : "",
      igap: channel.relays?.igap?.enabled ? channel.relays.igap.target.trim().slice(0, 100) : "",
    },
    socialRelays: {
      instagram: sr?.instagram?.enabled ? sr.instagram.target.trim().slice(0, 160) : "",
      youtube: sr?.youtube?.enabled ? sr.youtube.target.trim().slice(0, 160) : "",
      aparat: sr?.aparat?.enabled ? sr.aparat.target.trim().slice(0, 160) : "",
      tiktok: sr?.tiktok?.enabled ? sr.tiktok.target.trim().slice(0, 160) : "",
      twitter: sr?.twitter?.enabled ? sr.twitter.target.trim().slice(0, 160) : "",
      virasty: sr?.virasty?.enabled ? sr.virasty.target.trim().slice(0, 160) : "",
    },
  };
}

export async function saveWorkspaceChannel(
  workspaceId: string,
  channel: ChannelConfig & { verifiedTitle?: string }
): Promise<void> {
  const path = `workspaces/${workspaceId}/channels/${channel.id}`;
  const ref = doc(db, "workspaces", workspaceId, "channels", channel.id);
  const fields = buildMutableChannelFields(channel);
  try {
    await updateDoc(ref, {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (updateErr) {
    console.warn(`[Firestore] updateDoc(${path}) failed, trying setDoc fallback:`, updateErr);
    // Fallback: cleanly replace legacy channel documents containing stale keys or missing required fields
    try {
      const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
      const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
      const existingOwnerId =
        typeof existingData.ownerId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.ownerId)
          ? existingData.ownerId
          : auth.currentUser?.uid || "";
      const existingCreatedAt = existingData.createdAt;
      const hasValidCreatedAt =
        Boolean(existingCreatedAt) &&
        typeof (existingCreatedAt as { toMillis?: unknown }).toMillis === "function";

      try {
        await setDoc(ref, {
          workspaceId,
          ownerId: existingOwnerId,
          ...fields,
          createdAt: hasValidCreatedAt ? existingCreatedAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (setErr) {
        handleFirestoreError(setErr, OperationType.UPDATE, path, {
          phase: "setDocFallback",
          updateErrorCode: extractFirestoreErrorCode(updateErr),
          updateErrorMessage: updateErr instanceof Error ? updateErr.message : String(updateErr),
          setDocErrorCode: extractFirestoreErrorCode(setErr),
          snapExists: snap.exists(),
          snapFromCache: snap.metadata.fromCache,
          existingKeys: Object.keys(existingData),
          existingOwnerMatchesAuth: existingOwnerId === (auth.currentUser?.uid || ""),
          existingWorkspaceMatches: existingData.workspaceId === workspaceId,
          hasValidCreatedAt,
          payloadShape: summarizeChannelPayloadShape(fields),
        });
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("{")) {
        throw error;
      }
      handleFirestoreError(error, OperationType.UPDATE, path, {
        phase: "getDocBeforeSetDocFallback",
        updateErrorCode: extractFirestoreErrorCode(updateErr),
        updateErrorMessage: updateErr instanceof Error ? updateErr.message : String(updateErr),
        payloadShape: summarizeChannelPayloadShape(fields),
      });
    }
  }
}

export async function updateWorkspaceChannelCategories(
  workspaceId: string,
  channel: ChannelConfig & { verifiedTitle?: string },
  patch: { topicGroups?: string[]; routingKeywords?: string[] }
): Promise<void> {
  const cleanGroups =
    patch.topicGroups !== undefined ? normalizeTopicGroupList(patch.topicGroups) : undefined;
  const cleanKeywords =
    patch.routingKeywords !== undefined ? normalizeRoutingKeywordList(patch.routingKeywords) : undefined;
  try {
    await updateDoc(doc(db, "workspaces", workspaceId, "channels", channel.id), {
      ...(cleanGroups !== undefined ? { topicGroups: cleanGroups } : {}),
      ...(cleanKeywords !== undefined ? { routingKeywords: cleanKeywords } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (updateErr) {
    console.warn(
      `[Firestore] updateWorkspaceChannelCategories(${workspaceId}/${channel.id}) updateDoc failed, falling back to saveWorkspaceChannel:`,
      updateErr
    );
    await saveWorkspaceChannel(workspaceId, {
      ...channel,
      ...(cleanGroups !== undefined ? { topicGroups: cleanGroups } : {}),
      ...(cleanKeywords !== undefined ? { routingKeywords: cleanKeywords } : {}),
    });
  }
}

export async function setDefaultChannelExclusive(
  workspaceId: string,
  channels: Array<ChannelConfig & { verifiedTitle: string }>,
  targetChannelId: string
): Promise<Array<ChannelConfig & { verifiedTitle: string }>> {
  const nextList = channels.map((ch) => ({
    ...ch,
    isDefault: ch.id === targetChannelId,
  }));
  for (let i = 0; i < channels.length; i += 1) {
    const prev = channels[i];
    const next = nextList[i];
    if (Boolean(prev.isDefault) === Boolean(next.isDefault)) continue;
    try {
      await updateDoc(doc(db, "workspaces", workspaceId, "channels", prev.id), {
        isDefault: next.isDefault,
        updatedAt: serverTimestamp(),
      });
    } catch (updateErr) {
      console.warn(
        `[Firestore] setDefaultChannelExclusive(${workspaceId}/${prev.id}) updateDoc failed, falling back to saveWorkspaceChannel:`,
        updateErr
      );
      await saveWorkspaceChannel(workspaceId, next);
    }
  }
  return nextList;
}

export async function deleteWorkspaceChannel(workspaceId: string, channelId: string): Promise<void> {
  const path = `workspaces/${workspaceId}/channels/${channelId}`;
  try {
    await deleteDoc(doc(db, "workspaces", workspaceId, "channels", channelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listWorkspacePosts(workspaceId: string): Promise<PublishedPostDoc[]> {
  const path = `workspaces/${workspaceId}/posts`;
  try {
    const q = query(
      collection(db, "workspaces", workspaceId, "posts"),
      orderBy("createdAt", "desc"),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublishedPostDoc, "id">) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkspacePost(
  input: Omit<PublishedPostDoc, "id" | "createdAt" | "updatedAt">
): Promise<PublishedPostDoc> {
  const id = makeDocId("post");
  const path = `workspaces/${input.workspaceId}/posts/${id}`;
  const mediaType =
    input.mediaType === "photo" || input.mediaType === "video" ? input.mediaType : "";
  const mediaUrl =
    typeof input.mediaUrl === "string" &&
    (input.mediaUrl.startsWith("https://") || input.mediaUrl.startsWith("/api/media/"))
      ? input.mediaUrl.trim().slice(0, 2000)
      : "";
  const clean = {
    workspaceId: input.workspaceId,
    ownerId: input.ownerId,
    channelId: input.channelId,
    channelName: input.channelName.slice(0, 100),
    chatId: input.chatId.slice(0, 64),
    rawText: input.rawText.slice(0, 4096),
    formattedText: input.formattedText.slice(0, 4096),
    status: input.status,
    telegramMessageId: Math.max(0, Math.floor(input.telegramMessageId || 0)),
    errorMessage: input.errorMessage.slice(0, 300),
    mediaType,
    mediaUrl,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, "workspaces", input.workspaceId, "posts", id), clean);
    return { id, ...input, mediaType, mediaUrl };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkspacePost(
  workspaceId: string,
  postId: string,
  patch: Partial<
    Pick<
      PublishedPostDoc,
      "rawText" | "formattedText" | "status" | "telegramMessageId" | "errorMessage" | "mediaType" | "mediaUrl"
    >
  >
): Promise<void> {
  const path = `workspaces/${workspaceId}/posts/${postId}`;
  try {
    const cleanMediaUrl =
      patch.mediaUrl === ""
        ? ""
        : typeof patch.mediaUrl === "string" &&
            (patch.mediaUrl.startsWith("https://") || patch.mediaUrl.startsWith("/api/media/"))
          ? patch.mediaUrl.trim().slice(0, 2000)
          : undefined;
    await updateDoc(doc(db, "workspaces", workspaceId, "posts", postId), {
      ...(patch.rawText !== undefined ? { rawText: patch.rawText.slice(0, 4096) } : {}),
      ...(patch.formattedText !== undefined ? { formattedText: patch.formattedText.slice(0, 4096) } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.telegramMessageId !== undefined ? { telegramMessageId: patch.telegramMessageId } : {}),
      ...(patch.errorMessage !== undefined ? { errorMessage: patch.errorMessage.slice(0, 300) } : {}),
      ...(patch.mediaType !== undefined ? { mediaType: patch.mediaType } : {}),
      ...(cleanMediaUrl !== undefined ? { mediaUrl: cleanMediaUrl } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadPublicPlatformBundle(): Promise<{
  platform: PlatformSettingsDoc;
  screens: Record<MenuScreenId, MenuScreenConfig>;
  forceSubChannels: ForceSubChannel[];
  plans: PlanDoc[];
}> {
  const defaults = createDefaultStudioConfig();
  const fallback: PlatformSettingsDoc = {
    botName: defaults.botName,
    botUsername: DEFAULT_BOT_USERNAME,
    panelSubtitle: DEFAULT_PANEL_SUBTITLE,
    supportUsername: defaults.supportUsername,
    announcementUsername: defaults.announcementChannelUsername,
    defaultSignature: defaults.defaultChannelSignature,
    forceSubscriptionEnabled: defaults.forceSubscriptionEnabled,
    reportBackupEnabled: defaults.reportBackupEnabled,
    modules: { ...defaults.modules },
    socialModules: { ...defaults.socialModules! },
  };

  try {
    const [cfgSnap, screensSnap, fsubSnap, plansSnap] = await Promise.all([
      getDoc(doc(db, "platform", "config")),
      getDocs(query(collection(db, "platformScreens"), limit(10))),
      getDocs(query(collection(db, "forceSubChannels"), limit(30))),
      getDocs(query(collection(db, "plans"), limit(20))),
    ]);

    const platform = cfgSnap.exists()
      ? ({ ...fallback, ...(cfgSnap.data() as Partial<PlatformSettingsDoc>) } as PlatformSettingsDoc)
      : fallback;

    const rawScreens = { ...defaults.screens };
    for (const d of screensSnap.docs) {
      const id = d.id as MenuScreenId;
      if (SCREEN_ORDER.includes(id)) {
        const data = d.data();
        rawScreens[id] = {
          id,
          title: String(data.title || rawScreens[id].title),
          message: String(data.message || rawScreens[id].message),
          buttons: Array.isArray(data.buttons) ? data.buttons : rawScreens[id].buttons,
          submenus: Array.isArray(data.submenus) ? data.submenus : rawScreens[id].submenus,
        };
      }
    }
    const screens = applyDefaultButtonIcons(rawScreens);

    const forceSubChannels: ForceSubChannel[] = fsubSnap.empty
      ? defaults.forceSubChannels
      : fsubSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              title: String(data.title || ""),
              usernameOrLink: String(data.usernameOrLink || ""),
              enabled: Boolean(data.enabled),
              simulatedJoined: false,
              _order: Number(data.order ?? 0),
            };
          })
          .sort((a, b) => a._order - b._order)
          .map(({ _order: _, ...rest }) => rest);

    const plans: PlanDoc[] = plansSnap.empty
      ? DEFAULT_PLANS
      : plansSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PlanDoc, "id">) }))
          .filter((p) => p.isActive)
          .sort((a, b) => a.order - b.order);

    return { platform, screens, forceSubChannels, plans };
  } catch {
    return {
      platform: fallback,
      screens: defaults.screens,
      forceSubChannels: defaults.forceSubChannels,
      plans: DEFAULT_PLANS,
    };
  }
}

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

export async function savePlatformConfig(cfg: PlatformSettingsDoc): Promise<void> {
  const path = "platform/config";
  try {
    await setDoc(doc(db, "platform", "config"), {
      botName: cfg.botName.trim().slice(0, 80) || "دستیار مدیر پلاس",
      botUsername: normalizeTelegramUsername(cfg.botUsername, DEFAULT_BOT_USERNAME),
      panelSubtitle: cfg.panelSubtitle.trim().slice(0, 200) || DEFAULT_PANEL_SUBTITLE,
      supportUsername: cfg.supportUsername.replace(/^@/, "").trim().slice(0, 64),
      announcementUsername: cfg.announcementUsername.replace(/^@/, "").trim().slice(0, 64),
      defaultSignature: cfg.defaultSignature.slice(0, 600),
      forceSubscriptionEnabled: cfg.forceSubscriptionEnabled,
      reportBackupEnabled: cfg.reportBackupEnabled,
      modules: cfg.modules,
      ...(cfg.socialModules ? { socialModules: cfg.socialModules } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadAdminMeta(): Promise<PlatformAdminMetaDoc> {
  const path = "platform/adminMeta";
  try {
    const snap = await getDoc(doc(db, "platform", "adminMeta"));
    if (!snap.exists()) {
      return { adminPhone: SUPER_ADMIN_PHONE, adminTelegramId: "" };
    }
    const data = snap.data();
    return {
      adminPhone: String(data.adminPhone || SUPER_ADMIN_PHONE),
      adminTelegramId: String(data.adminTelegramId || ""),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAdminMeta(meta: PlatformAdminMetaDoc): Promise<void> {
  const path = "platform/adminMeta";
  const cleanPhone = meta.adminPhone.replace(/[^0-9+\-\s]/g, "").trim().slice(0, 24);
  const cleanTelegramId = meta.adminTelegramId.replace(/[^0-9]/g, "").slice(0, 20);
  try {
    await setDoc(doc(db, "platform", "adminMeta"), {
      adminPhone: cleanPhone.length >= 7 ? cleanPhone : SUPER_ADMIN_PHONE,
      adminTelegramId: cleanTelegramId.length >= 5 ? cleanTelegramId : "",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePlatformScreen(screen: MenuScreenConfig): Promise<void> {
  const path = `platformScreens/${screen.id}`;
  try {
    await setDoc(doc(db, "platformScreens", screen.id), {
      screenId: screen.id,
      title: screen.title.trim().slice(0, 80),
      message: screen.message.trim().slice(0, 2000) || " ",
      buttons: screen.buttons.slice(0, 20),
      submenus: (screen.submenus ?? []).slice(0, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveForceSubChannel(item: ForceSubChannel, order: number): Promise<void> {
  const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, "") || makeDocId("fsub");
  const path = `forceSubChannels/${safeId}`;
  try {
    const ref = doc(db, "forceSubChannels", safeId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        title: item.title.trim().slice(0, 100),
        usernameOrLink: item.usernameOrLink.trim().slice(0, 200),
        enabled: item.enabled,
        order,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: item.title.trim().slice(0, 100),
        usernameOrLink: item.usernameOrLink.trim().slice(0, 200),
        enabled: item.enabled,
        order,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteForceSubChannelDoc(id: string): Promise<void> {
  const path = `forceSubChannels/${id}`;
  try {
    await deleteDoc(doc(db, "forceSubChannels", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePlanDoc(plan: PlanDoc): Promise<void> {
  const safeId = plan.id.replace(/[^a-zA-Z0-9_-]/g, "") || makeDocId("plan");
  const path = `plans/${safeId}`;
  try {
    await setDoc(doc(db, "plans", safeId), {
      name: plan.name.trim().slice(0, 80),
      subtitle: plan.subtitle.trim().slice(0, 160),
      priceToman: Math.max(0, Math.min(500_000_000, Math.round(plan.priceToman))),
      durationDays: Math.max(1, Math.min(3650, Math.round(plan.durationDays))),
      maxChannels: Math.max(1, Math.min(500, Math.round(plan.maxChannels))),
      domesticRelaysIncluded: plan.domesticRelaysIncluded,
      features: plan.features.slice(0, 10).map((f) => f.slice(0, 120)),
      order: Math.max(0, Math.min(100, Math.round(plan.order))),
      isActive: plan.isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createSubscriptionRequest(input: {
  ownerId: string;
  workspaceId: string;
  workspaceName: string;
  planId: string;
  planName: string;
  note: string;
}): Promise<SubscriptionRequestDoc> {
  const id = makeDocId("req");
  const path = `subscriptionRequests/${id}`;
  const clean = {
    ownerId: input.ownerId,
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName.trim().slice(0, 100) || "فضای کاری",
    planId: input.planId.replace(/[^a-zA-Z0-9_-]/g, ""),
    planName: input.planName.trim().slice(0, 80),
    note: input.note.trim().slice(0, 400),
    status: "PENDING" as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, "subscriptionRequests", id), clean);
    return { id, ...input, status: "PENDING" };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listMySubscriptionRequests(uid: string): Promise<SubscriptionRequestDoc[]> {
  const path = "subscriptionRequests";
  try {
    const q = query(
      collection(db, "subscriptionRequests"),
      where("ownerId", "==", uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SubscriptionRequestDoc, "id">) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAllAdminData(): Promise<{
  users: UserProfileDoc[];
  workspaces: WorkspaceDoc[];
  requests: SubscriptionRequestDoc[];
}> {
  try {
    const [uSnap, wSnap, rSnap] = await Promise.all([
      getDocs(query(collection(db, "users"), limit(50))),
      getDocs(query(collection(db, "workspaces"), limit(50))),
      getDocs(query(collection(db, "subscriptionRequests"), limit(50))),
    ]);
    return {
      users: uSnap.docs.map((d) => d.data() as UserProfileDoc),
      workspaces: wSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceDoc, "id">) })),
      requests: rSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SubscriptionRequestDoc, "id">),
      })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "users|workspaces|subscriptionRequests");
  }
}

export async function adminUpdateUser(
  uid: string,
  patch: Partial<Pick<UserProfileDoc, "status" | "plan">>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, "users", uid), {
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.plan ? { plan: patch.plan } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminReviewSubscriptionRequest(
  request: SubscriptionRequestDoc,
  decision: "APPROVED" | "REJECTED"
): Promise<void> {
  const path = `subscriptionRequests/${request.id}`;
  try {
    await updateDoc(doc(db, "subscriptionRequests", request.id), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
    if (
      decision === "APPROVED" &&
      (request.planId === "free_trial" ||
        request.planId === "starter" ||
        request.planId === "pro" ||
        request.planId === "enterprise")
    ) {
      await adminUpdateUser(request.ownerId, { plan: request.planId });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
