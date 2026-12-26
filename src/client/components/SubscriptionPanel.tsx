import { Save } from "lucide-react";
import React, { useState } from "react";
import {
  createDefaultStudioConfig,
  type ChannelConfig,
  type DomesticMessengerKey,
  type SocialPlatformKey,
} from "../../shared/studio";
import {
  createSubscriptionRequest,
  PLAN_LABELS,
  updateWorkspaceDoc,
  type PlanDoc,
  type SubscriptionRequestDoc,
  type UserProfileDoc,
  type WorkspaceDoc,
} from "../firestoreService";
import { DomesticMessengerGuide } from "./DomesticMessengerGuide";
import { PaymentsCard } from "../modules/PaymentsCard";
import { Security2FACard } from "../modules/Security2FACard";
import { TransferBotsCard } from "../modules/TransferBotsCard";
import { WorkspaceTeamCard } from "../modules/WorkspaceTeamCard";

type SettingsSectionTab = "overview" | "messengers" | "payments" | "team" | "security";

type StoredChannel = ChannelConfig & { verifiedTitle: string };

interface SubscriptionPanelProps {
  isAdmin: boolean;
  profile: UserProfileDoc;
  workspace: WorkspaceDoc;
  channels: StoredChannel[];
  relaysConfigured: Record<DomesticMessengerKey, boolean>;
  onRelaysConfiguredChange: (next: Record<DomesticMessengerKey, boolean>) => void;
  socialConfigured?: Record<SocialPlatformKey, boolean>;
  onSocialConfiguredChange?: (next: Record<SocialPlatformKey, boolean>) => void;
  onChannelsChange: (next: StoredChannel[]) => void | Promise<boolean>;
  plans: PlanDoc[];
  requests: SubscriptionRequestDoc[];
  initialSelectedPlanId: string | null;
  onWorkspaceChange: (next: WorkspaceDoc) => void;
  onRequestsChange: (next: SubscriptionRequestDoc[]) => void;
  onGoToChannels: () => void;
}

const REQ_STATUS: Record<SubscriptionRequestDoc["status"], { label: string; cls: string }> = {
  PENDING: { label: "در انتظار بررسی", cls: "text-amber-700" },
  APPROVED: { label: "تأیید و فعال‌شده", cls: "text-emerald-700" },
  REJECTED: { label: "رد شده", cls: "text-red-600" },
};

const MODULE_ITEMS: Array<{
  key: keyof WorkspaceDoc["modules"];
  label: string;
}> = [
  { key: "rubika", label: "روبیکا" },
  { key: "bale", label: "بله" },
  { key: "eitaa", label: "ایتا" },
  { key: "soroush", label: "سروش پلاس" },
  { key: "igap", label: "آیگپ" },
  { key: "transfer_bots", label: "ربات‌های انتقال" },
];

export const SubscriptionPanel: React.FC<SubscriptionPanelProps> = ({
  isAdmin,
  profile,
  workspace,
  channels,
  relaysConfigured,
  onRelaysConfiguredChange,
  socialConfigured,
  onSocialConfiguredChange,
  onChannelsChange,
  plans,
  requests,
  initialSelectedPlanId,
  onWorkspaceChange,
  onRequestsChange,
  onGoToChannels,
}) => {
  const channelCount = channels.length;
  const [sectionTab, setSectionTab] = useState<SettingsSectionTab>("overview");
  const [wsName, setWsName] = useState(workspace.name);
  const [defaultSig, setDefaultSig] = useState(workspace.defaultSignature);
  const [language, setLanguage] = useState<WorkspaceDoc["language"]>(workspace.language);
  const [supportUsername, setSupportUsername] = useState(workspace.supportUsername);
  const [announcementUsername, setAnnouncementUsername] = useState(workspace.announcementUsername);
  const [modules, setModules] = useState<WorkspaceDoc["modules"]>(workspace.modules);
  const [socialModules, setSocialModules] = useState<Record<SocialPlatformKey, boolean>>(
    workspace.socialModules ?? createDefaultStudioConfig().socialModules!
  );
  const [savingWs, setSavingWs] = useState(false);
  const [wsNotice, setWsNotice] = useState<string | null>(null);

  const [selectedPlanId, setSelectedPlanId] = useState(
    initialSelectedPlanId || plans.find((p) => p.id !== profile.plan)?.id || plans[0]?.id || "pro"
  );
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reqNotice, setReqNotice] = useState<string | null>(null);

  const currentPlan = plans.find((p) => p.id === profile.plan);

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWs(true);
    setWsNotice(null);
    try {
      const cleanName = wsName.trim().slice(0, 100) || workspace.name;
      const patch = {
        name: cleanName,
        defaultSignature: defaultSig.slice(0, 600),
        language,
        supportUsername: supportUsername.replace(/^@/, "").trim().slice(0, 64),
        announcementUsername: announcementUsername.replace(/^@/, "").trim().slice(0, 64),
        modules,
        socialModules,
      };
      await updateWorkspaceDoc(workspace.id, patch);
      onWorkspaceChange({
        ...workspace,
        ...patch,
      });
      setWsNotice("تمام تنظیمات فضای کاری و ماژول‌ها ذخیره شد.");
    } finally {
      setSavingWs(false);
    }
  };

  const handleToggleModule = async (
    key: DomesticMessengerKey | "transfer_bots",
    enabled: boolean
  ) => {
    const nextModules = { ...modules, [key]: enabled };
    setModules(nextModules);
    await updateWorkspaceDoc(workspace.id, { modules: nextModules });
    onWorkspaceChange({ ...workspace, modules: nextModules });
  };

  const handleToggleSocialModule = async (key: SocialPlatformKey, enabled: boolean) => {
    const nextSocial = { ...socialModules, [key]: enabled };
    setSocialModules(nextSocial);
    await updateWorkspaceDoc(workspace.id, { socialModules: nextSocial });
    onWorkspaceChange({ ...workspace, socialModules: nextSocial });
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPlan = plans.find((p) => p.id === selectedPlanId);
    if (!targetPlan) return;
    setSubmitting(true);
    setReqNotice(null);
    try {
      const created = await createSubscriptionRequest({
        ownerId: profile.uid,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        planId: targetPlan.id,
        planName: targetPlan.name,
        note: note.trim(),
      });
      onRequestsChange([created, ...requests]);
      setNote("");
      setReqNotice("درخواست اشتراک شما ثبت شد و توسط مدیر پلتفرم بررسی می‌شود.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Unified sub-navigation eliminating duplicate top-level tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2">
        {(
          [
            ["overview", "عمومی و اشتراک"],
            ["messengers", "پیام‌رسان‌ها و ربات انتقال"],
            ["payments", "درگاه آبان‌گیت‌وی"],
            ["team", "تیم و دسترسی"],
            ["security", "تأیید دومرحله‌ای (2FA)"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSectionTab(id)}
            className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              sectionTab === id
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {sectionTab === "overview" && (
        <>
      {/* Workspace Settings */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">تنظیمات فضای کاری و اشتراک</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {profile.email} · پلن فعلی:{" "}
              <span className="font-semibold text-slate-800">{PLAN_LABELS[profile.plan]}</span> ·
              مصرف کانال:{" "}
              <span className="font-mono tabular-nums">
                {channelCount} / {currentPlan?.maxChannels ?? 2}
              </span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveWorkspace} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">
            <span>نام فضای کاری</span>
            <input
              type="text"
              maxLength={100}
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            <span>زبان رابط ربات فضای کاری</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as WorkspaceDoc["language"])}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
            >
              <option value="fa">فارسی</option>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            <span>آی‌دی پشتیبانی اختصاصی (اختیاری)</span>
            <input
              type="text"
              dir="ltr"
              maxLength={64}
              value={supportUsername}
              onChange={(e) => setSupportUsername(e.target.value.replace(/^@/, ""))}
              placeholder="username"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            <span>کانال اطلاع‌رسانی اختصاصی (اختیاری)</span>
            <input
              type="text"
              dir="ltr"
              maxLength={64}
              value={announcementUsername}
              onChange={(e) => setAnnouncementUsername(e.target.value.replace(/^@/, ""))}
              placeholder="channel_username"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700 md:col-span-2">
            <span>امضای پیش‌فرض کانال‌های این فضای کاری</span>
            <textarea
              rows={2}
              maxLength={600}
              value={defaultSig}
              onChange={(e) => setDefaultSig(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 p-2.5 text-sm font-normal"
            />
          </label>
          <div className="md:col-span-2">
            <div className="mb-2 text-xs font-semibold text-slate-700">
              پیام‌رسان‌های داخلی فعال در این فضای کاری
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
              {MODULE_ITEMS.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={modules[item.key]}
                    onChange={(e) =>
                      setModules((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3 md:col-span-2">
            <button
              type="submit"
              disabled={savingWs}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savingWs ? "در حال ذخیره..." : "ذخیره تنظیمات"}</span>
            </button>
            {wsNotice && <span className="text-xs font-semibold text-emerald-700">{wsNotice}</span>}
          </div>
        </form>
      </section>

      {/* Upgrade Request */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">درخواست ارتقا یا تمدید اشتراک</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          پلن مورد نظر و در صورت وجود، شماره پیگیری یا آیدی تلگرام خود را ثبت کنید تا مدیر پلتفرم
          آن را تأیید کند.
        </p>

        <form onSubmit={handleSubmitRequest} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
          <select
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold sm:col-span-4"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} —{" "}
                {p.priceToman === 0 ? "رایگان" : `${p.priceToman.toLocaleString("fa-IR")} تومان`}
              </option>
            ))}
          </select>
          <input
            type="text"
            maxLength={400}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="توضیح، آیدی تلگرام یا کد پیگیری پرداخت..."
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-6"
          />
          <button
            type="submit"
            disabled={submitting}
            className="whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 sm:col-span-2"
          >
            {submitting ? "در حال ثبت..." : "ثبت درخواست"}
          </button>
        </form>
        {reqNotice && <p className="mt-3 text-xs font-semibold text-emerald-700">{reqNotice}</p>}

        {requests.length > 0 && (
          <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">پلن</th>
                  <th className="py-2 pr-3">توضیح</th>
                  <th className="py-2 pr-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 font-semibold text-slate-900">{r.planName}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{r.note || "—"}</td>
                    <td className={`py-2.5 pr-3 font-semibold ${REQ_STATUS[r.status].cls}`}>
                      {REQ_STATUS[r.status].label}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}

      {sectionTab === "messengers" && (
        <div className="space-y-6">
          <DomesticMessengerGuide
            isAdmin={isAdmin}
            workspaceId={workspace.id}
            relaysConfigured={relaysConfigured}
            onRelaysConfiguredChange={onRelaysConfiguredChange}
            socialConfigured={socialConfigured}
            onSocialConfiguredChange={onSocialConfiguredChange}
            modules={modules}
            onToggleModule={(key, next) => void handleToggleModule(key, next)}
            socialModules={socialModules}
            onToggleSocialModule={(key, next) => void handleToggleSocialModule(key, next)}
            channels={channels}
            onChannelsChange={onChannelsChange}
            onGoToChannels={onGoToChannels}
          />
          <TransferBotsCard workspaceId={workspace.id} />
        </div>
      )}

      {sectionTab === "payments" && (
        <PaymentsCard
          workspaceId={workspace.id}
          plans={plans.map((p) => ({ id: p.id, name: p.name, priceToman: p.priceToman }))}
        />
      )}

      {sectionTab === "team" && <WorkspaceTeamCard workspaceId={workspace.id} />}

      {sectionTab === "security" && <Security2FACard />}
    </div>
  );
};
