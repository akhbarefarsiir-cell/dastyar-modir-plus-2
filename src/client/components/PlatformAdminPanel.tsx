import {
  Check,
  ExternalLink,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackupCenterCard } from "../modules/BackupCenterCard";
import {
  createDefaultStudioConfig,
  DEFAULT_BOT_USERNAME,
  DEFAULT_PANEL_SUBTITLE,
  SCREEN_ORDER,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_PHONE,
  SUPER_ADMIN_PHONE_E164,
  type DomesticMessengerKey,
  type ForceSubChannel,
  type MenuScreenConfig,
  type MenuScreenId,
  type SocialPlatformKey,
  type StudioConfig,
} from "../../shared/studio";
import {
  adminReviewSubscriptionRequest,
  adminUpdateUser,
  deleteForceSubChannelDoc,
  listAllAdminData,
  normalizeTelegramUsername,
  saveAdminMeta,
  saveForceSubChannel,
  savePlanDoc,
  savePlatformConfig,
  savePlatformScreen,
  type PlanDoc,
  type PlatformAdminMetaDoc,
  type PlatformSettingsDoc,
  type SubscriptionRequestDoc,
  type UserProfileDoc,
  type WorkspaceDoc,
} from "../firestoreService";
import { MenuStudio } from "./MenuStudio";
import { TelegramPhone } from "./TelegramPhone";

interface PlatformAdminPanelProps {
  currentUserEmail: string;
  currentUserEmailVerified: boolean;
  currentUserPhone: string;
  platform: PlatformSettingsDoc;
  adminMeta: PlatformAdminMetaDoc;
  screens: Record<MenuScreenId, MenuScreenConfig>;
  forceSubChannels: ForceSubChannel[];
  plans: PlanDoc[];
  onAdminMetaChange: (next: PlatformAdminMetaDoc) => void;
  onPlatformBundleChange: (next: {
    platform: PlatformSettingsDoc;
    screens: Record<MenuScreenId, MenuScreenConfig>;
    forceSubChannels: ForceSubChannel[];
    plans: PlanDoc[];
  }) => void;
  onSyncRuntime: (override?: {
    platform: PlatformSettingsDoc;
    screens: Record<MenuScreenId, MenuScreenConfig>;
    forceSubChannels: ForceSubChannel[];
    adminMeta?: PlatformAdminMetaDoc;
  }) => Promise<boolean>;
  onGoToBotSetup: () => void;
}

type AdminSubTab = "settings" | "requests" | "users" | "menus" | "plans" | "backup";

const MODULE_LABELS: Array<{ key: DomesticMessengerKey | "transfer_bots"; label: string }> = [
  { key: "rubika", label: "روبیکا" },
  { key: "bale", label: "بله" },
  { key: "eitaa", label: "ایتا" },
  { key: "soroush", label: "سروش پلاس" },
  { key: "igap", label: "آیگپ" },
  { key: "transfer_bots", label: "ربات‌های انتقال" },
];

const SOCIAL_MODULE_LABELS: Array<{ key: SocialPlatformKey; label: string }> = [
  { key: "instagram", label: "اینستاگرام" },
  { key: "youtube", label: "یوتیوب" },
  { key: "aparat", label: "آپارات" },
  { key: "tiktok", label: "تیک‌تاک" },
  { key: "twitter", label: "توییتر (X)" },
  { key: "virasty", label: "ویراستی" },
];

export const PlatformAdminPanel: React.FC<PlatformAdminPanelProps> = ({
  currentUserEmail,
  currentUserEmailVerified,
  currentUserPhone,
  platform,
  adminMeta,
  screens,
  forceSubChannels,
  plans,
  onAdminMetaChange,
  onPlatformBundleChange,
  onSyncRuntime,
  onGoToBotSetup,
}) => {
  const isExclusiveSuperAdmin =
    (currentUserEmailVerified &&
      currentUserEmail.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) ||
    currentUserPhone === SUPER_ADMIN_PHONE_E164;

  const [subTab, setSubTab] = useState<AdminSubTab>("settings");
  const [activeScreen, setActiveScreen] = useState<MenuScreenId>("main_panel");
  const [activeSubmenuCallback, setActiveSubmenuCallback] = useState<string | null>(null);
  const [draftPlatform, setDraftPlatform] = useState<PlatformSettingsDoc>(platform);
  const [draftMeta, setDraftMeta] = useState<PlatformAdminMetaDoc>(adminMeta);
  const [users, setUsers] = useState<UserProfileDoc[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceDoc[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequestDoc[]>([]);
  const [editablePlans, setEditablePlans] = useState<PlanDoc[]>(plans);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const persistedForceSubIdsRef = useRef<string[]>(forceSubChannels.map((c) => c.id));

  useEffect(() => {
    setDraftPlatform(platform);
  }, [platform]);

  useEffect(() => {
    setDraftMeta(adminMeta);
  }, [adminMeta]);

  useEffect(() => {
    setEditablePlans(plans);
  }, [plans]);

  const loadAdmin = useCallback(async () => {
    if (!isExclusiveSuperAdmin) return;
    setLoading(true);
    try {
      const data = await listAllAdminData();
      setUsers(data.users);
      setWorkspaces(data.workspaces);
      setRequests(data.requests);
    } finally {
      setLoading(false);
    }
  }, [isExclusiveSuperAdmin]);

  useEffect(() => {
    void loadAdmin();
  }, [loadAdmin]);

  if (!isExclusiveSuperAdmin) {
    return (
      <section className="rounded-xl border border-red-200 bg-white p-8 text-center">
        <Lock className="mx-auto h-7 w-7 text-red-600" />
        <h1 className="mt-3 text-base font-bold text-slate-900">عدم دسترسی به پنل مدیریت کل</h1>
        <p className="mt-1.5 text-sm text-slate-600">
          این بخش منحصراً برای اکانت مدیر کل سیستم قابل مشاهده است.
        </p>
      </section>
    );
  }

  const normalizedBotUsername = normalizeTelegramUsername(
    draftPlatform.botUsername,
    DEFAULT_BOT_USERNAME
  );

  const handleSaveGeneralSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setNotice(null);

    const nextPlatform: PlatformSettingsDoc = {
      ...draftPlatform,
      botName: draftPlatform.botName.trim().slice(0, 80) || "دستیار مدیر پلاس",
      botUsername: normalizeTelegramUsername(draftPlatform.botUsername, DEFAULT_BOT_USERNAME),
      panelSubtitle: draftPlatform.panelSubtitle.trim().slice(0, 200) || DEFAULT_PANEL_SUBTITLE,
      supportUsername: draftPlatform.supportUsername.replace(/^@/, "").trim().slice(0, 64),
      announcementUsername: draftPlatform.announcementUsername.replace(/^@/, "").trim().slice(0, 64),
      defaultSignature: draftPlatform.defaultSignature.slice(0, 600),
    };

    const cleanPhone = draftMeta.adminPhone.replace(/[^0-9+\-\s]/g, "").trim().slice(0, 24);
    const cleanTelegramId = draftMeta.adminTelegramId.replace(/[^0-9]/g, "").slice(0, 20);
    if (cleanTelegramId.length > 0 && cleanTelegramId.length < 5) {
      setSaving(false);
      setNotice({ ok: false, text: "شناسه عددی تلگرام مدیر کل باید حداقل ۵ رقم باشد یا خالی بماند." });
      return;
    }

    const nextMeta: PlatformAdminMetaDoc = {
      adminPhone: cleanPhone.length >= 7 ? cleanPhone : SUPER_ADMIN_PHONE,
      adminTelegramId: cleanTelegramId,
    };

    try {
      await Promise.all([savePlatformConfig(nextPlatform), saveAdminMeta(nextMeta)]);
      setDraftPlatform(nextPlatform);
      setDraftMeta(nextMeta);
      onAdminMetaChange(nextMeta);
      onPlatformBundleChange({
        platform: nextPlatform,
        screens,
        forceSubChannels,
        plans,
      });
      const synced = await onSyncRuntime({
        platform: nextPlatform,
        screens,
        forceSubChannels,
        adminMeta: nextMeta,
      });
      setNotice({
        ok: true,
        text: synced
          ? "اطلاعات ربات و پنل مدیریت ذخیره و با موتور زنده تلگرام همگام شد."
          : "اطلاعات در پایگاه‌داده ذخیره شد (همگام‌سازی فوری سرور انجام نشد).",
      });
    } catch {
      setNotice({ ok: false, text: "ذخیره‌سازی اطلاعات با خطا مواجه شد. لطفاً دوباره تلاش کنید." });
    } finally {
      setSaving(false);
    }
  };

  const menuStudioAdapter: StudioConfig = {
    ...createDefaultStudioConfig(),
    botName: platform.botName,
    botUsername: platform.botUsername || DEFAULT_BOT_USERNAME,
    panelSubtitle: platform.panelSubtitle || DEFAULT_PANEL_SUBTITLE,
    adminPhone: adminMeta.adminPhone || SUPER_ADMIN_PHONE,
    adminTelegramId: adminMeta.adminTelegramId || "",
    supportUsername: platform.supportUsername,
    announcementChannelUsername: platform.announcementUsername,
    defaultChannelSignature: platform.defaultSignature,
    forceSubscriptionEnabled: platform.forceSubscriptionEnabled,
    reportBackupEnabled: platform.reportBackupEnabled,
    modules: platform.modules,
    socialModules: platform.socialModules ?? createDefaultStudioConfig().socialModules,
    forceSubChannels,
    screens,
  };

  const handleMenuStudioUpdate = (updater: (prev: StudioConfig) => StudioConfig) => {
    const next = updater(menuStudioAdapter);
    onPlatformBundleChange({
      platform: {
        botName: next.botName,
        botUsername: next.botUsername || platform.botUsername || DEFAULT_BOT_USERNAME,
        panelSubtitle: next.panelSubtitle || platform.panelSubtitle || DEFAULT_PANEL_SUBTITLE,
        supportUsername: next.supportUsername,
        announcementUsername: next.announcementChannelUsername,
        defaultSignature: next.defaultChannelSignature,
        forceSubscriptionEnabled: next.forceSubscriptionEnabled,
        reportBackupEnabled: next.reportBackupEnabled,
        modules: next.modules,
        socialModules: next.socialModules ?? platform.socialModules,
      },
      screens: next.screens,
      forceSubChannels: next.forceSubChannels,
      plans,
    });
  };

  const handleSaveAllMenusToCloud = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await savePlatformConfig(platform);
      await Promise.all(SCREEN_ORDER.map((id) => savePlatformScreen(screens[id])));
      const currentIds = new Set(forceSubChannels.map((c) => c.id));
      const removedIds = persistedForceSubIdsRef.current.filter((id) => !currentIds.has(id));
      await Promise.all(removedIds.map((id) => deleteForceSubChannelDoc(id).catch(() => undefined)));
      await Promise.all(forceSubChannels.map((ch, idx) => saveForceSubChannel(ch, idx)));
      persistedForceSubIdsRef.current = forceSubChannels.map((c) => c.id);
      const synced = await onSyncRuntime({ platform, screens, forceSubChannels, adminMeta });
      setNotice({
        ok: true,
        text: synced
          ? "منوهای ربات در Firestore ذخیره و با موتور زندهٔ تلگرام همگام شد."
          : "در Firestore ذخیره شد (همگام‌سازی سرور زنده انجام نشد).",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetMenus = async () => {
    const d = createDefaultStudioConfig();
    for (const old of forceSubChannels) {
      await deleteForceSubChannelDoc(old.id).catch(() => undefined);
    }
    const nextPlatform: PlatformSettingsDoc = {
      botName: d.botName,
      botUsername: DEFAULT_BOT_USERNAME,
      panelSubtitle: DEFAULT_PANEL_SUBTITLE,
      supportUsername: d.supportUsername,
      announcementUsername: d.announcementChannelUsername,
      defaultSignature: d.defaultChannelSignature,
      forceSubscriptionEnabled: d.forceSubscriptionEnabled,
      reportBackupEnabled: d.reportBackupEnabled,
      modules: d.modules,
      socialModules: d.socialModules,
    };
    onPlatformBundleChange({
      platform: nextPlatform,
      screens: d.screens,
      forceSubChannels: d.forceSubChannels,
      plans,
    });
  };

  const handleSavePlans = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await Promise.all(editablePlans.map((p) => savePlanDoc(p)));
      onPlatformBundleChange({ platform, screens, forceSubChannels, plans: editablePlans });
      setNotice({ ok: true, text: "پلن‌های عمومی سایت در Firestore ذخیره شدند." });
    } finally {
      setSaving(false);
    }
  };

  const pendingCount = requests.filter((r) => r.status === "PENDING").length;

  return (
    <div className="space-y-6">
      {/* Exclusive Super-Admin Identity Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-950">حساب مدیر کل انحصاری</h1>
              <p className="mt-0.5 text-xs text-slate-500">
                دسترسی به پنل مدیریت کل، تنظیمات ربات و داده‌های کاربران در سرور و پایگاه‌داده
                منحصراً به همین حساب قفل شده است و هیچ اکانت دیگری امکان دسترسی ندارد.
              </p>
            </div>
          </div>

          <a
            href={`https://t.me/${normalizedBotUsername}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs font-semibold text-slate-800 hover:bg-slate-50"
            dir="ltr"
          >
            <span>@{normalizedBotUsername}</span>
            <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
          </a>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3">
          <div className="flex items-center gap-2 text-slate-700">
            <Mail className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="text-slate-500">جیمیل مجاز:</span>
            <span className="font-mono font-semibold text-slate-900" dir="ltr">
              {SUPER_ADMIN_EMAIL}
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <Phone className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="text-slate-500">شماره مدیر کل:</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900" dir="ltr">
              {SUPER_ADMIN_PHONE}
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <Lock className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="text-emerald-700 font-semibold">وضعیت دسترسی: انحصاری و تأییدشده</span>
          </div>
        </div>
      </section>

      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4">
        <div>
          <div className="text-xs text-slate-500">کاربران ثبت‌شده</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-950">
            {users.length}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">فضاهای کاری</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-950">
            {workspaces.length}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">درخواست‌های در انتظار</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {pendingCount}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">پلن‌های فعال</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-950">
            {plans.length}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg bg-slate-200/75 p-1">
          {(
            [
              ["settings", "اطلاعات ربات و پنل"],
              ["requests", "درخواست‌های اشتراک"],
              ["users", "کاربران"],
              ["menus", "منوهای زنده ربات"],
              ["plans", "پلن‌ها"],
              ["backup", "بکاپ و گزارش"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                setNotice(null);
              }}
              className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                subTab === id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          {notice && (
            <span
              className={`text-xs font-semibold ${notice.ok ? "text-emerald-700" : "text-red-600"}`}
            >
              {notice.text}
            </span>
          )}
          {subTab === "settings" ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveGeneralSettings()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "در حال ذخیره..." : "ذخیره و همگام‌سازی با ربات"}</span>
            </button>
          ) : subTab === "menus" ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAllMenusToCloud()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "در حال انتشار..." : "ذخیره و انتشار روی ربات زنده"}</span>
            </button>
          ) : subTab === "plans" ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSavePlans()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "در حال ذخیره..." : "ذخیره پلن‌ها"}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadAdmin()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>بروزرسانی</span>
            </button>
          )}
        </div>
      </div>

      {subTab === "settings" && (
        <form onSubmit={(e) => void handleSaveGeneralSettings(e)} className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Bot & Public Panel Branding */}
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <div>
                <h2 className="text-base font-bold text-slate-900">تنظیمات ربات اصلی و پنل وب</h2>
                <p className="mt-1 text-xs text-slate-500">
                  این اطلاعات پس از ذخیره، در صفحهٔ عمومی سایت، پنل کاربران و موتور زندهٔ ربات اعمال
                  می‌شوند.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  <span>نام برند / پنل</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={draftPlatform.botName}
                    onChange={(e) =>
                      setDraftPlatform((prev) => ({ ...prev, botName: e.target.value }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  <span>آی‌دی ربات اصلی تلگرام</span>
                  <div className="mt-1.5 flex items-center rounded-lg border border-slate-300 focus-within:border-sky-600" dir="ltr">
                    <span className="pr-1 pl-3 font-mono text-sm text-slate-400">@</span>
                    <input
                      type="text"
                      required
                      maxLength={32}
                      placeholder={DEFAULT_BOT_USERNAME}
                      value={draftPlatform.botUsername.replace(/^@/, "")}
                      onChange={(e) =>
                        setDraftPlatform((prev) => ({
                          ...prev,
                          botUsername: e.target.value.replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, ""),
                        }))
                      }
                      className="w-full rounded-r-lg py-2 pr-3 pl-0 font-mono text-sm font-normal text-slate-900 focus:outline-none"
                    />
                  </div>
                </label>
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                <span>تیتر اصلی صفحهٔ عمومی سایت</span>
                <input
                  type="text"
                  maxLength={200}
                  value={draftPlatform.panelSubtitle}
                  onChange={(e) =>
                    setDraftPlatform((prev) => ({ ...prev, panelSubtitle: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  <span>آی‌دی پشتیبانی تلگرام</span>
                  <div className="mt-1.5 flex items-center rounded-lg border border-slate-300 focus-within:border-sky-600" dir="ltr">
                    <span className="pr-1 pl-3 font-mono text-sm text-slate-400">@</span>
                    <input
                      type="text"
                      maxLength={64}
                      value={draftPlatform.supportUsername.replace(/^@/, "")}
                      onChange={(e) =>
                        setDraftPlatform((prev) => ({
                          ...prev,
                          supportUsername: e.target.value.replace(/^@/, ""),
                        }))
                      }
                      className="w-full rounded-r-lg py-2 pr-3 pl-0 font-mono text-sm font-normal text-slate-900 focus:outline-none"
                    />
                  </div>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  <span>آی‌دی کانال اطلاع‌رسانی</span>
                  <div className="mt-1.5 flex items-center rounded-lg border border-slate-300 focus-within:border-sky-600" dir="ltr">
                    <span className="pr-1 pl-3 font-mono text-sm text-slate-400">@</span>
                    <input
                      type="text"
                      maxLength={64}
                      value={draftPlatform.announcementUsername.replace(/^@/, "")}
                      onChange={(e) =>
                        setDraftPlatform((prev) => ({
                          ...prev,
                          announcementUsername: e.target.value.replace(/^@/, ""),
                        }))
                      }
                      className="w-full rounded-r-lg py-2 pr-3 pl-0 font-mono text-sm font-normal text-slate-900 focus:outline-none"
                    />
                  </div>
                </label>
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                <span>امضای پیش‌فرض کانال‌های جدید (پشتیبانی از HTML تلگرام)</span>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={draftPlatform.defaultSignature}
                  onChange={(e) =>
                    setDraftPlatform((prev) => ({ ...prev, defaultSignature: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal leading-6 text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </label>
            </section>

            {/* Exclusive Super-Admin Contact & Modules */}
            <div className="space-y-6 lg:col-span-5">
              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
                <div>
                  <h2 className="text-base font-bold text-slate-900">اطلاعات مالک و مدیر کل</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    این اطلاعات فقط برای خود شما قابل مشاهده است و در صفحهٔ عمومی نمایش داده نمی‌شود.
                  </p>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  <span>جیمیل مدیر کل (قفل‌شده برای امنیت)</span>
                  <input
                    type="email"
                    readOnly
                    value={SUPER_ADMIN_EMAIL}
                    dir="ltr"
                    className="mt-1.5 w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-600"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  <span>شماره تماس مدیر کل</span>
                  <input
                    type="tel"
                    maxLength={24}
                    dir="ltr"
                    value={draftMeta.adminPhone}
                    onChange={(e) =>
                      setDraftMeta((prev) => ({ ...prev, adminPhone: e.target.value }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                  <span className="mt-1 block text-[11px] font-normal text-slate-500">
                    شماره مجاز اصلی ثبت‌شده در هسته امنیتی:{" "}
                    <span className="font-mono font-semibold text-slate-700" dir="ltr">
                      {SUPER_ADMIN_PHONE}
                    </span>
                  </span>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  <span>شناسه عددی تلگرام مدیر کل (برای دستور admin/ در ربات)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={20}
                    dir="ltr"
                    placeholder="مثلاً 123456789"
                    value={draftMeta.adminTelegramId}
                    onChange={(e) =>
                      setDraftMeta((prev) => ({
                        ...prev,
                        adminTelegramId: e.target.value.replace(/[^0-9]/g, ""),
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                  <span className="mt-1 block text-[11px] font-normal text-slate-500">
                    تا زمانی که این عدد تنظیم نشود، هیچ کاربری داخل تلگرام به دستور{" "}
                    <span className="font-mono">/admin</span> دسترسی نخواهد داشت.
                  </span>
                </label>
              </section>

              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-base font-bold text-slate-900">امکانات و ماژول‌های سراسری</h2>
                <div className="space-y-2.5 text-sm text-slate-800">
                  <label className="flex items-center justify-between gap-3">
                    <span>دروازهٔ عضویت اجباری</span>
                    <input
                      type="checkbox"
                      checked={draftPlatform.forceSubscriptionEnabled}
                      onChange={(e) =>
                        setDraftPlatform((prev) => ({
                          ...prev,
                          forceSubscriptionEnabled: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>گزارش و بکاپ دوره‌ای</span>
                    <input
                      type="checkbox"
                      checked={draftPlatform.reportBackupEnabled}
                      onChange={(e) =>
                        setDraftPlatform((prev) => ({
                          ...prev,
                          reportBackupEnabled: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 text-xs font-semibold text-slate-700">
                  {MODULE_LABELS.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={draftPlatform.modules[item.key]}
                        onChange={(e) =>
                          setDraftPlatform((prev) => ({
                            ...prev,
                            modules: { ...prev.modules, [item.key]: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 accent-sky-600"
                      />
                    </label>
                  ))}
                  {SOCIAL_MODULE_LABELS.map((item) => {
                    const currentSocial =
                      draftPlatform.socialModules ?? createDefaultStudioConfig().socialModules!;
                    return (
                      <label
                        key={item.key}
                        className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                      >
                        <span>{item.label}</span>
                        <input
                          type="checkbox"
                          checked={currentSocial[item.key] !== false}
                          onChange={(e) =>
                            setDraftPlatform((prev) => ({
                              ...prev,
                              socialModules: {
                                ...(prev.socialModules ??
                                  createDefaultStudioConfig().socialModules!),
                                [item.key]: e.target.checked,
                              },
                            }))
                          }
                          className="h-4 w-4 accent-sky-600"
                        />
                      </label>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>

          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-5 py-4">
            <p className="text-xs leading-6 text-slate-600">
              برای حفظ امنیت، توکن محرمانهٔ ربات{" "}
              <span className="font-mono font-semibold text-slate-900" dir="ltr">
                @{normalizedBotUsername}
              </span>{" "}
              (<span className="font-mono">TELEGRAM_BOT_TOKEN</span>) و رمز وبهوک در مرورگر ذخیره
              نمی‌شوند و باید از بخش <span className="font-semibold text-slate-800">Settings → Secrets</span>{" "}
              تنظیم شوند.
            </p>
            <button
              type="button"
              onClick={onGoToBotSetup}
              className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              مشاهده وضعیت اتصال و Secrets
            </button>
          </section>
        </form>
      )}

      {subTab === "requests" && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-slate-900">درخواست‌های فعال‌سازی و ارتقای اشتراک</h2>
          {requests.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">هیچ درخواستی ثبت نشده است.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[600px] text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2">فضای کاری</th>
                    <th className="py-2 pr-3">پلن درخواستی</th>
                    <th className="py-2 pr-3">توضیح</th>
                    <th className="py-2 pr-3">وضعیت</th>
                    <th className="w-28 py-2 pr-3 text-left">اقدام</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requests.map((req) => (
                    <tr key={req.id}>
                      <td className="py-3 font-semibold text-slate-900">{req.workspaceName}</td>
                      <td className="py-3 pr-3 text-slate-700">{req.planName}</td>
                      <td className="py-3 pr-3 text-xs text-slate-600">{req.note || "—"}</td>
                      <td className="py-3 pr-3 text-xs font-semibold">
                        {req.status === "PENDING" ? (
                          <span className="text-amber-700">در انتظار</span>
                        ) : req.status === "APPROVED" ? (
                          <span className="text-emerald-700">تأییدشده</span>
                        ) : (
                          <span className="text-red-600">رد شده</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-left">
                        {req.status === "PENDING" && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="تأیید"
                              onClick={async () => {
                                await adminReviewSubscriptionRequest(req, "APPROVED");
                                await loadAdmin();
                              }}
                              className="rounded p-1.5 text-emerald-700 hover:bg-emerald-50"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="رد"
                              onClick={async () => {
                                await adminReviewSubscriptionRequest(req, "REJECTED");
                                await loadAdmin();
                              }}
                              className="rounded p-1.5 text-red-600 hover:bg-red-50"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {subTab === "users" && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-slate-900">کاربران پلتفرم</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2">نام</th>
                  <th className="py-2 pr-3">ایمیل</th>
                  <th className="py-2 pr-3">نقش</th>
                  <th className="py-2 pr-3">پلن</th>
                  <th className="py-2 pr-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isOwnerRow = u.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
                  return (
                    <tr key={u.uid}>
                      <td className="py-3 font-semibold text-slate-900">{u.displayName}</td>
                      <td className="py-3 pr-3 font-mono text-xs text-slate-600" dir="ltr">
                        {u.email}
                      </td>
                      <td className="py-3 pr-3 text-xs font-semibold">
                        {isOwnerRow ? (
                          <span className="text-sky-700">مدیر کل (انحصاری)</span>
                        ) : (
                          <span className="text-slate-500">کاربر عادی</span>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <select
                          value={u.plan}
                          onChange={async (e) => {
                            const plan = e.target.value as UserProfileDoc["plan"];
                            await adminUpdateUser(u.uid, { plan });
                            setUsers((prev) =>
                              prev.map((item) => (item.uid === u.uid ? { ...item, plan } : item))
                            );
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold"
                        >
                          <option value="free_trial">آزمایشی ۳ روزه</option>
                          <option value="starter">پایه</option>
                          <option value="pro">حرفه‌ای رسانه</option>
                          <option value="enterprise">سازمانی</option>
                        </select>
                      </td>
                      <td className="py-3 pr-3">
                        <select
                          value={u.status}
                          disabled={isOwnerRow}
                          onChange={async (e) => {
                            const status = e.target.value as UserProfileDoc["status"];
                            await adminUpdateUser(u.uid, { status });
                            setUsers((prev) =>
                              prev.map((item) => (item.uid === u.uid ? { ...item, status } : item))
                            );
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                        >
                          <option value="ACTIVE">فعال</option>
                          <option value="SUSPENDED">معلق</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subTab === "menus" && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <MenuStudio
              config={menuStudioAdapter}
              activeScreen={activeScreen}
              onChangeScreen={(screen) => {
                setActiveScreen(screen);
                setActiveSubmenuCallback(null);
              }}
              activeSubmenuCallback={activeSubmenuCallback}
              onChangeSubmenuCallback={setActiveSubmenuCallback}
              onUpdateConfig={handleMenuStudioUpdate}
              onResetDefaults={() => {
                setActiveSubmenuCallback(null);
                void handleResetMenus();
              }}
              onExportJson={() => {
                const blob = new Blob([JSON.stringify({ platform, screens, forceSubChannels }, null, 2)], {
                  type: "application/json",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "dastyar-platform-menus.json";
                a.click();
                URL.revokeObjectURL(url);
              }}
              onImportJson={async (file) => {
                try {
                  const parsed = JSON.parse(await file.text()) as Partial<{
                    platform: PlatformSettingsDoc;
                    screens: Record<MenuScreenId, MenuScreenConfig>;
                    forceSubChannels: ForceSubChannel[];
                  }>;
                  if (parsed.platform && parsed.screens) {
                    onPlatformBundleChange({
                      platform: {
                        ...platform,
                        ...parsed.platform,
                      },
                      screens: parsed.screens,
                      forceSubChannels: parsed.forceSubChannels ?? forceSubChannels,
                      plans,
                    });
                  }
                } catch {
                  setNotice({ ok: false, text: "فایل JSON معتبر نیست." });
                }
              }}
            />
          </div>
          <aside className="xl:sticky xl:top-20 xl:col-span-4">
            <TelegramPhone
              mode="menu"
              botName={platform.botName}
              botUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
              config={menuStudioAdapter}
              activeScreen={activeScreen}
              onChangeScreen={(screen) => {
                setActiveScreen(screen);
                setActiveSubmenuCallback(null);
              }}
              activeSubmenuCallback={activeSubmenuCallback}
              onChangeSubmenuCallback={setActiveSubmenuCallback}
            />
          </aside>
        </div>
      )}

      {subTab === "plans" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {editablePlans.map((plan, idx) => (
            <div key={plan.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <label className="block text-xs font-semibold text-slate-700">
                <span>نام پلن</span>
                <input
                  type="text"
                  value={plan.name}
                  onChange={(e) =>
                    setEditablePlans((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, name: e.target.value } : p))
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                <span>قیمت (تومان)</span>
                <input
                  type="number"
                  min={0}
                  value={plan.priceToman}
                  onChange={(e) =>
                    setEditablePlans((prev) =>
                      prev.map((p, i) =>
                        i === idx ? { ...p, priceToman: Math.max(0, Number(e.target.value) || 0) } : p
                      )
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  <span>مدت (روز)</span>
                  <input
                    type="number"
                    min={1}
                    value={plan.durationDays}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p, i) =>
                          i === idx
                            ? { ...p, durationDays: Math.max(1, Number(e.target.value) || 1) }
                            : p
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  <span>سقف کانال</span>
                  <input
                    type="number"
                    min={1}
                    value={plan.maxChannels}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p, i) =>
                          i === idx
                            ? { ...p, maxChannels: Math.max(1, Number(e.target.value) || 1) }
                            : p
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
      {subTab === "backup" && <BackupCenterCard />}
    </div>
  );
};
