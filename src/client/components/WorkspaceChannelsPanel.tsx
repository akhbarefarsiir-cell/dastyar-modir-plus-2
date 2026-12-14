import { CheckCircle2, Plus, Save, ShieldCheck, Shuffle, Trash2, Upload, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import {
  CHANNEL_FONT_LABELS,
  collectChannelGroups,
  DEFAULT_SAMPLE_CAPTION,
  DEFAULT_TOPIC_GROUP_PRESETS,
  DOMESTIC_GUIDE_MAP,
  DOMESTIC_MESSENGERS,
  getChannelsForGroup,
  isValidTelegramChatId,
  isValidWatermarkImageUrl,
  MEDIA_POSITION_LABELS,
  MESSENGER_META,
  NAMED_RULE_META,
  normalizeRoutingKeywordList,
  normalizeTopicGroupList,
  normalizeTopicGroupName,
  QUEUE_MODE_LABELS,
  SIGNATURE_POSITION_LABELS,
  SOCIAL_GUIDE_MAP,
  SOCIAL_PLATFORMS,
  WATERMARK_POSITION_LABELS,
  type ChannelConfig,
  type ChannelFontPreset,
  type DomesticMessengerKey,
  type ExtendedMessengerKey,
  type ForumTopicBinding,
  type MediaPosition,
  type NamedRuleKey,
  type QueueMode,
  type RemovalScope,
  type SignaturePosition,
  type SocialPlatformKey,
  type WatermarkMode,
  type WatermarkPosition,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import {
  createWorkspaceChannel,
  deleteWorkspaceChannel,
  saveWorkspaceChannel,
} from "../firestoreService";
import { TelegramPhone } from "./TelegramPhone";

type StoredChannel = ChannelConfig & { verifiedTitle: string };

interface WorkspaceChannelsPanelProps {
  botName: string;
  botUsername: string;
  isAdmin: boolean;
  workspaceId: string;
  ownerId: string;
  maxChannels: number;
  channels: StoredChannel[];
  activeChannel: StoredChannel | null;
  onSelectChannel: (id: string) => void;
  onChannelsChange: (next: StoredChannel[]) => void | Promise<boolean>;
  defaultSignature: string;
  botConfigured: boolean;
  relaysConfigured: Record<DomesticMessengerKey, boolean>;
  socialConfigured?: Record<SocialPlatformKey, boolean>;
  onGoToMessengerGuide: () => void;
  platformModules: Record<"rubika" | "bale" | "eitaa" | "soroush" | "igap" | "transfer_bots", boolean>;
  socialModules?: Record<SocialPlatformKey, boolean>;
  topicForumBindings: ForumTopicBinding[];
  onForumBindingsChange: (next: ForumTopicBinding[]) => Promise<boolean> | void;
}

const RULE_KEYS: NamedRuleKey[] = [
  "telegramIds",
  "hashtags",
  "internalLinks",
  "externalLinks",
  "internalHyperlinks",
  "externalHyperlinks",
];

const QUEUE_MODES: QueueMode[] = ["IMMEDIATE", "SCHEDULED", "RECURRING", "DRAFT"];
const WM_POSITIONS: WatermarkPosition[] = [
  "top-right",
  "top-left",
  "center",
  "bottom-right",
  "bottom-left",
  "random",
];

const FONT_PRESETS: ChannelFontPreset[] = ["default", "vazirmatn_bold", "vazirmatn_medium", "mono"];

async function compressWatermarkImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("فقط فایل تصویری (ترجیحاً PNG شفاف) مجاز است.");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("حجم فایل انتخاب‌شده نباید بیشتر از ۸ مگابایت باشد.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("خواندن فایل تصویر ناموفق بود."));
      el.src = objectUrl;
    });

    const maxSizes = [280, 210, 160, 120, 88];
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("مرورگر امکان پردازش تصویر را ندارد.");
    }

    for (const maxSide of maxSizes) {
      const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || maxSide) * ratio));
      const height = Math.max(1, Math.round((img.height || maxSide) * ratio));
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const pngUrl = canvas.toDataURL("image/png");
      if (pngUrl.length <= 75_000) {
        return pngUrl;
      }
      const webpUrl = canvas.toDataURL("image/webp", 0.82);
      if (webpUrl.startsWith("data:image/webp;base64,") && webpUrl.length <= 75_000) {
        return webpUrl;
      }
    }
    throw new Error("حجم تصویر واترمارک پس از فشرده‌سازی هنوز بالاست؛ لطفاً PNG سبک‌تری انتخاب کنید.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const WorkspaceChannelsPanel: React.FC<WorkspaceChannelsPanelProps> = ({
  botName,
  botUsername,
  isAdmin,
  workspaceId,
  ownerId,
  maxChannels,
  channels,
  activeChannel,
  onSelectChannel,
  onChannelsChange,
  defaultSignature,
  botConfigured,
  relaysConfigured,
  socialConfigured,
  onGoToMessengerGuide,
  platformModules,
  socialModules,
  topicForumBindings,
  onForumBindingsChange,
}) => {
  const [newName, setNewName] = useState("");
  const [newChatId, setNewChatId] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifiedInfo, setVerifiedInfo] = useState<{
    title: string;
    isAdmin: boolean;
    botStatus: string;
  } | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<StoredChannel | null>(activeChannel);
  const [previewMessenger, setPreviewMessenger] = useState<ExtendedMessengerKey>("telegram");
  const [watermarkError, setWatermarkError] = useState<string | null>(null);
  const [watermarkRandomSeed, setWatermarkRandomSeed] = useState(0);
  const [customGroupInput, setCustomGroupInput] = useState("");
  const [keywordsInput, setKeywordsInput] = useState(
    (activeChannel?.routingKeywords ?? []).join("، ")
  );
  const [forumGroupChatId, setForumGroupChatId] = useState(() => topicForumBindings[0]?.chatId ?? "");
  const [forumOnlyMissing, setForumOnlyMissing] = useState(true);
  const [forumSetupBusy, setForumSetupBusy] = useState(false);
  const [forumSetupResult, setForumSetupResult] = useState<{
    ok: boolean;
    message: string;
    steps?: string[];
    summaryLines?: string[];
  } | null>(null);

  // Custom rule creator state
  const [newRuleLabel, setNewRuleLabel] = useState("");
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleScope, setNewRuleScope] = useState<RemovalScope>("line");
  const [newRuleRegex, setNewRuleRegex] = useState(false);

  useEffect(() => {
    setDraft(activeChannel);
    setKeywordsInput((activeChannel?.routingKeywords ?? []).join("، "));
    setCustomGroupInput("");
    setSaveNotice(null);
    setWatermarkError(null);
  }, [activeChannel]);

  const availableGroupOptions = React.useMemo(() => {
    const set = new Map<string, string>();
    for (const preset of DEFAULT_TOPIC_GROUP_PRESETS) {
      set.set(preset.toLowerCase(), preset);
    }
    for (const summary of collectChannelGroups(channels)) {
      set.set(summary.name.toLowerCase(), summary.name);
    }
    for (const grp of normalizeTopicGroupList(draft?.topicGroups)) {
      set.set(grp.toLowerCase(), grp);
    }
    return Array.from(set.values());
  }, [channels, draft?.topicGroups]);

  const toggleDraftGroup = (groupName: string) => {
    if (!draft) return;
    const clean = normalizeTopicGroupName(groupName);
    if (!clean) return;
    const current = normalizeTopicGroupList(draft.topicGroups);
    const exists = current.some((g) => g.toLowerCase() === clean.toLowerCase());
    const next = exists
      ? current.filter((g) => g.toLowerCase() !== clean.toLowerCase())
      : normalizeTopicGroupList([...current, clean]);
    setDraft({ ...draft, topicGroups: next });
  };

  const handleAddCustomGroup = () => {
    if (!draft) return;
    const clean = normalizeTopicGroupName(customGroupInput);
    if (!clean) return;
    const next = normalizeTopicGroupList([...(draft.topicGroups ?? []), clean]);
    setDraft({ ...draft, topicGroups: next });
    setCustomGroupInput("");
  };

  const handleAddCustomRule = () => {
    if (!draft) return;
    const pattern = newRulePattern.trim().slice(0, 160);
    if (!pattern) return;
    if (draft.cleanup.customRules.length >= 20) return;
    setDraft({
      ...draft,
      cleanup: {
        ...draft.cleanup,
        customRules: [
          ...draft.cleanup.customRules,
          {
            id: `cr-${Date.now().toString(36)}`,
            label: newRuleLabel.trim().slice(0, 60) || pattern.slice(0, 30),
            pattern,
            isRegex: newRuleRegex,
            scope: newRuleScope,
            enabled: true,
          },
        ],
      },
    });
    setNewRuleLabel("");
    setNewRulePattern("");
    setNewRuleRegex(false);
  };

  const handleVerifyNewChat = async () => {
    setAddError(null);
    setVerifiedInfo(null);
    const clean = newChatId.trim();
    if (!isValidTelegramChatId(clean)) {
      setAddError("شناسه کانال معتبر نیست. مثال: @my_channel یا -1001234567890");
      return;
    }
    setVerifying(true);
    try {
      const res = await authedFetch("/api/telegram/verify-chat", {
        method: "POST",
        body: JSON.stringify({ chatId: clean }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        chat?: { title: string; isAdmin: boolean; botStatus: string };
        error?: string;
      };
      if (res.ok && data.ok && data.chat) {
        setVerifiedInfo(data.chat);
        if (!newName.trim()) {
          setNewName(data.chat.title.slice(0, 100));
        }
      } else {
        setAddError(data.error || "بررسی کانال در تلگرام ناموفق بود.");
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (channels.length >= maxChannels) {
      setAddError(`سقف پلن فعلی شما ${maxChannels} کانال است. برای افزودن بیشتر پلن را ارتقا دهید.`);
      return;
    }
    const cleanName = newName.trim();
    const cleanChatId = newChatId.trim();
    if (!cleanName) {
      setAddError("نام کانال را وارد کنید.");
      return;
    }
    if (!isValidTelegramChatId(cleanChatId)) {
      setAddError("شناسه کانال باید با @ (حداقل ۵ کاراکتر) یا عدد شناسه تلگرام (-100...) باشد.");
      return;
    }

    setSaving(true);
    try {
      const created = await createWorkspaceChannel(workspaceId, ownerId, {
        name: cleanName,
        chatId: cleanChatId,
        isDefault: channels.length === 0,
        verifiedTitle: verifiedInfo?.isAdmin ? verifiedInfo.title : "",
      });
      const next = [...channels, created];
      onChannelsChange(next);
      onSelectChannel(created.id);
      setNewName("");
      setNewChatId("");
      setVerifiedInfo(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    if (!isValidTelegramChatId(draft.chatId)) {
      setSaveNotice("شناسه چت کانال نامعتبر است.");
      return;
    }
    setSaving(true);
    setSaveNotice(null);
    try {
      await saveWorkspaceChannel(workspaceId, draft);
      const synced = await onChannelsChange(channels.map((c) => (c.id === draft.id ? draft : c)));
      setSaveNotice(
        isAdmin && synced
          ? "تنظیمات کانال ذخیره و با ربات زنده همگام شد."
          : "تنظیمات کانال با موفقیت در فضای کاری ذخیره شد."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ch: StoredChannel) => {
    setSaving(true);
    try {
      await deleteWorkspaceChannel(workspaceId, ch.id);
      const remaining = channels.filter((c) => c.id !== ch.id);
      onChannelsChange(remaining);
      if (activeChannel?.id === ch.id) {
        onSelectChannel(remaining[0]?.id ?? "");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAutoSetupForumTopics = async (e: React.FormEvent) => {
    e.preventDefault();
    setForumSetupResult(null);
    const cleanChatId = forumGroupChatId.trim();
    if (!isValidTelegramChatId(cleanChatId)) {
      setForumSetupResult({
        ok: false,
        message: "شناسه گروه تلگرام معتبر نیست. مثال: -1001234567890 یا @group_username",
      });
      return;
    }

    setForumSetupBusy(true);
    try {
      const res = await authedFetch("/api/telegram/forum/setup-topics", {
        method: "POST",
        body: JSON.stringify({ chatId: cleanChatId, onlyMissing: forumOnlyMissing }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        steps?: string[];
        chatTitle?: string;
        createdCount?: number;
        skippedCount?: number;
        summaryLines?: string[];
        bindings?: ForumTopicBinding[];
      };

      if (!res.ok || !data.ok) {
        setForumSetupResult({
          ok: false,
          message: data.error || "ساخت خودکار تاپیک‌ها انجام نشد.",
          steps: data.steps,
        });
        return;
      }

      if (Array.isArray(data.bindings)) {
        await onForumBindingsChange(data.bindings);
      }
      setForumSetupResult({
        ok: true,
        message: `گروه «${data.chatTitle || cleanChatId}» آماده شد: ${data.createdCount ?? 0} تاپیک ساخته شد (${data.skippedCount ?? 0} مورد از قبل متصل بود).`,
        summaryLines: data.summaryLines,
      });
    } catch {
      setForumSetupResult({
        ok: false,
        message: "ارتباط با سرور برای ساخت تاپیک‌ها برقرار نشد.",
      });
    } finally {
      setForumSetupBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add & list channels */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">کانال‌های تلگرام</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              ربات{" "}
              <span className="font-mono font-semibold text-slate-800" dir="ltr">
                @{botUsername.replace(/^@/, "")}
              </span>{" "}
              را در کانال خود ادمین کنید، دسترسی را بررسی نمایید و تمام قواعد هر کانال را جداگانه
              تنظیم و در پیش‌نمایش زنده ببینید.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {channels.length} / {maxChannels} کانال
          </span>
        </div>

        <form onSubmit={handleAddChannel} className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <input
            type="text"
            dir="ltr"
            maxLength={64}
            value={newChatId}
            onChange={(e) => {
              setNewChatId(e.target.value);
              setVerifiedInfo(null);
            }}
            placeholder="@channel_username یا -100..."
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none sm:col-span-4"
          />
          <input
            type="text"
            maxLength={100}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="نام نمایشی کانال"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none sm:col-span-4"
          />
          <button
            type="button"
            disabled={verifying || !botConfigured || !newChatId.trim()}
            onClick={() => void handleVerifyNewChat()}
            className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-2"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{verifying ? "در حال بررسی..." : "تأیید در تلگرام"}</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 sm:col-span-2"
          >
            <Plus className="h-4 w-4" />
            <span>افزودن</span>
          </button>
        </form>

        {verifiedInfo && (
          <p
            className={`mt-2.5 flex items-center gap-1.5 text-xs font-semibold ${
              verifiedInfo.isAdmin ? "text-emerald-700" : "text-amber-700"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              کانال «{verifiedInfo.title}» پیدا شد · وضعیت ربات:{" "}
              {verifiedInfo.isAdmin ? "ادمین (آماده انتشار)" : verifiedInfo.botStatus}
            </span>
          </p>
        )}
        {addError && <p className="mt-2.5 text-xs font-semibold text-red-600">{addError}</p>}

        {channels.length > 0 && (
          <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full min-w-[540px] text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2">کانال</th>
                  <th className="py-2 pr-3">شناسه</th>
                  <th className="py-2 pr-3">صف انتشار</th>
                  <th className="py-2 pr-3">وضعیت</th>
                  <th className="w-10 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {channels.map((ch) => {
                  const selected = ch.id === draft?.id;
                  return (
                    <tr key={ch.id} className={selected ? "bg-sky-50/50" : "hover:bg-slate-50"}>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="font-semibold text-slate-900 hover:text-sky-700"
                        >
                          {ch.name}
                        </button>
                        {ch.isDefault && (
                          <span className="mr-2 text-xs text-sky-700">· پیش‌فرض</span>
                        )}
                        {ch.topicGroups && ch.topicGroups.length > 0 && (
                          <span className="mr-2 text-xs text-slate-500">
                            · {ch.topicGroups.join("، ")}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-600" dir="ltr">
                        {ch.chatId}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600">
                        {QUEUE_MODE_LABELS[ch.queueMode]}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {ch.verifiedTitle ? (
                          <span className="font-semibold text-emerald-700">تأییدشده در تلگرام</span>
                        ) : (
                          "ثبت دستی"
                        )}
                      </td>
                      <td className="py-2.5 text-left">
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={`حذف ${ch.name}`}
                          onClick={() => void handleDelete(ch)}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Per-channel detailed settings + Sticky live preview */}
      {draft && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <section className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">تنظیمات اختصاصی «{draft.name}»</h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500" dir="ltr">
                {draft.chatId}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {saveNotice && (
                <span className="text-xs font-semibold text-emerald-700">{saveNotice}</span>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveDraft()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? "در حال ذخیره..." : "ذخیره تنظیمات کانال"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-4 p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-700">
                <span>نام کانال</span>
                <input
                  type="text"
                  maxLength={100}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                <span>حالت صف انتشار</span>
                <select
                  value={draft.queueMode}
                  onChange={(e) => setDraft({ ...draft, queueMode: e.target.value as QueueMode })}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  {QUEUE_MODES.map((m) => (
                    <option key={m} value={m}>
                      {QUEUE_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                <span>فونت نمایشی کانال</span>
                <select
                  value={draft.fontPreset || "default"}
                  onChange={(e) =>
                    setDraft({ ...draft, fontPreset: e.target.value as ChannelFontPreset })
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  {FONT_PRESETS.map((f) => (
                    <option key={f} value={f}>
                      {CHANNEL_FONT_LABELS[f]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 text-xs font-semibold text-slate-800">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.isDefault}
                  onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>مقصد پیش‌فرض پیام‌ها</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(draft.silentMode)}
                  onChange={(e) => setDraft({ ...draft, silentMode: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>ارسال بی‌صدا (بدون اعلان)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(draft.disableWebPagePreview)}
                  onChange={(e) => setDraft({ ...draft, disableWebPagePreview: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>غیرفعال‌سازی پیش‌نمایش لینک</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.boldFirstLine !== false}
                  onChange={(e) => setDraft({ ...draft, boldFirstLine: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>تیتر بولد خودکار خط اول (تیتر خبری)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <span className="text-xs font-semibold text-slate-700">
                چیدمان عکس / رسانه نسبت به متن:
              </span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                {(["top", "bottom"] as MediaPosition[]).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setDraft({ ...draft, mediaPosition: pos })}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                      (draft.mediaPosition || "top") === pos
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {MEDIA_POSITION_LABELS[pos]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Topic Groups & Auto-Routing Keywords */}
          <div className="space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  دسته‌بندی موضوعی و کلیدواژه‌های هدایت هوشمند
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  کانال‌ها را در گروه‌های موضوعی (مثلاً «سیاسی» یا «ورزشی») دسته‌بندی کنید تا در وب و
                  ربات تلگرام با یک انتخاب یا هشتگ <span className="font-mono" dir="ltr">#سیاسی</span> به همهٔ کانال‌های همان موضوع ارسال شود.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {(draft.topicGroups ?? []).length} / 10 گروه
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {availableGroupOptions.map((grp) => {
                const active = (draft.topicGroups ?? []).some(
                  (g) => g.toLowerCase() === grp.toLowerCase()
                );
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => toggleDraftGroup(grp)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? "border-sky-600 bg-sky-50 text-sky-800"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                    }`}
                  >
                    {active ? `✓ ${grp}` : grp}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="flex gap-2 sm:col-span-5">
                <input
                  type="text"
                  maxLength={40}
                  value={customGroupInput}
                  onChange={(e) => setCustomGroupInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomGroup();
                    }
                  }}
                  placeholder="نام گروه دلخواه (مثلاً اقتصادی)..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!customGroupInput.trim() || (draft.topicGroups ?? []).length >= 10}
                  onClick={handleAddCustomGroup}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>افزودن</span>
                </button>
              </div>
              <label className="block sm:col-span-7">
                <input
                  type="text"
                  maxLength={400}
                  value={keywordsInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setKeywordsInput(val);
                    const parsed = normalizeRoutingKeywordList(val.split(/[،,\n]+/));
                    setDraft({ ...draft, routingKeywords: parsed });
                  }}
                  placeholder="کلیدواژه‌های تشخیص خودکار (با کاما جدا کنید: مجلس، انتخابات، دولت)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-500">
              در حالت «تشخیص خودکار» یا با نوشتن <span className="font-mono" dir="ltr">!نام_گروه</span> / <span className="font-mono" dir="ltr">#نام_گروه</span> در متن ارسالی به ربات، پیام خودکار به همهٔ کانال‌های عضو آن گروه فرستاده می‌شود.
            </p>
          </div>

          {/* Cleanup rules */}
          <div className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">قواعد پاکسازی پیش‌فرض متن</h3>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={draft.cleanup.generalBundle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cleanup: { ...draft.cleanup, generalBundle: e.target.checked },
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>بسته عمومی (منبع / ادامه مطلب / لینک انتهایی)</span>
              </label>
            </div>

            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {RULE_KEYS.map((key) => {
                const rule = draft.cleanup.rules[key];
                const mode = !rule.enabled ? "off" : rule.scope;
                return (
                  <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {NAMED_RULE_META[key].label}
                      </div>
                      <div className="text-xs text-slate-500">{NAMED_RULE_META[key].description}</div>
                    </div>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                      {(["off", "line", "match"] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              cleanup: {
                                ...draft.cleanup,
                                rules: {
                                  ...draft.cleanup.rules,
                                  [key]:
                                    opt === "off"
                                      ? { enabled: false, scope: "line" }
                                      : { enabled: true, scope: opt },
                                },
                              },
                            })
                          }
                          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${
                            mode === opt
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {opt === "off" ? "خاموش" : opt === "line" ? "کل خط" : "فقط متن"}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom Cleanup Rules */}
          <div className="p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">قواعد پاکسازی سفارشی متن</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  کلمات، جملات تبلیغاتی یا الگوهای Regex دلخواه را تعریف کنید تا پیش از انتشار حذف
                  شوند.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {draft.cleanup.customRules.length} / 20
              </span>
            </div>

            {draft.cleanup.customRules.length > 0 && (
              <ul className="mb-3 divide-y divide-slate-100 border-t border-b border-slate-100">
                {draft.cleanup.customRules.map((rule) => (
                  <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            cleanup: {
                              ...draft.cleanup,
                              customRules: draft.cleanup.customRules.map((r) =>
                                r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                              ),
                            },
                          })
                        }
                        className="h-4 w-4 shrink-0 accent-sky-600"
                      />
                      <span className="truncate font-semibold text-slate-900">{rule.label}</span>
                      <code className="truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600" dir="ltr">
                        {rule.pattern}
                      </code>
                    </label>
                    <div className="flex items-center gap-2 text-slate-500">
                      <span>{rule.scope === "line" ? "کل خط" : "فقط متن"}</span>
                      {rule.isRegex && <span className="font-mono text-sky-700">Regex</span>}
                      <button
                        type="button"
                        aria-label={`حذف ${rule.label}`}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            cleanup: {
                              ...draft.cleanup,
                              customRules: draft.cleanup.customRules.filter((r) => r.id !== rule.id),
                            },
                          })
                        }
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                maxLength={60}
                value={newRuleLabel}
                onChange={(e) => setNewRuleLabel(e.target.value)}
                placeholder="عنوان (اختیاری)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-3"
              />
              <input
                type="text"
                maxLength={160}
                value={newRulePattern}
                onChange={(e) => setNewRulePattern(e.target.value)}
                placeholder="عبارت یا الگوی حذفی..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-4"
              />
              <select
                value={newRuleScope}
                onChange={(e) => setNewRuleScope(e.target.value as RemovalScope)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs sm:col-span-2"
              >
                <option value="line">کل خط</option>
                <option value="match">فقط متن</option>
              </select>
              <label className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs text-slate-700 sm:col-span-1">
                <input
                  type="checkbox"
                  checked={newRuleRegex}
                  onChange={(e) => setNewRuleRegex(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-600"
                />
                <span className="font-mono text-[11px]">.*</span>
              </label>
              <button
                type="button"
                disabled={!newRulePattern.trim() || draft.cleanup.customRules.length >= 20}
                onClick={handleAddCustomRule}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 sm:col-span-2"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>افزودن</span>
              </button>
            </div>
          </div>

          {/* Signature + Watermark */}
          <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">امضای پیام</h3>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.useDefaultSignature}
                    onChange={(e) =>
                      setDraft({ ...draft, useDefaultSignature: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                  />
                  <span>استفاده از امضای پیش‌فرض فضای کاری</span>
                </label>
              </div>
              <textarea
                rows={3}
                maxLength={600}
                disabled={draft.useDefaultSignature}
                value={draft.useDefaultSignature ? defaultSignature : draft.signature}
                onChange={(e) => setDraft({ ...draft, signature: e.target.value })}
                className="w-full rounded-lg border border-slate-300 p-3 text-sm disabled:bg-slate-50 disabled:text-slate-500"
              />
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  محل قرارگیری امضا در متن:
                </span>
                <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5">
                  {(["start", "middle", "end"] as SignaturePosition[]).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setDraft({ ...draft, signaturePosition: pos })}
                      className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        (draft.signaturePosition || "end") === pos
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {SIGNATURE_POSITION_LABELS[pos]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">واترمارک (متن یا تصویر PNG)</h3>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.watermark.enabled}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        watermark: { ...draft.watermark, enabled: e.target.checked },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                  />
                  <span>فعال</span>
                </label>
              </div>

              {/* Watermark mode switch: text vs image/PNG */}
              <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5">
                {(
                  [
                    { id: "text", label: "واترمارک متنی" },
                    { id: "image", label: "تصویر / لوگو (PNG)" },
                  ] as Array<{ id: WatermarkMode; label: string }>
                ).map((item) => {
                  const activeMode = draft.watermark.mode === "image" ? "image" : "text";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setWatermarkError(null);
                        setDraft({
                          ...draft,
                          watermark: { ...draft.watermark, mode: item.id },
                        });
                      }}
                      className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        activeMode === item.id
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {(draft.watermark.mode === "image" ? "image" : "text") === "text" ? (
                <div className="space-y-1">
                  <input
                    type="text"
                    maxLength={80}
                    dir="ltr"
                    value={draft.watermark.text}
                    onChange={(e) =>
                      setDraft({ ...draft, watermark: { ...draft.watermark, text: e.target.value } })
                    }
                    placeholder="@my_channel"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm"
                  />
                  <p className="text-[11px] text-slate-500">
                    متن‌های انگلیسی و شناسه‌هایی مانند <span className="font-mono" dir="ltr">@live_farsi</span> به‌صورت چپ‌چین (LTR) روی تصویر قرار می‌گیرند.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
                      <Upload className="h-3.5 w-3.5" />
                      <span>آپلود فایل PNG یا تصویر</span>
                      <input
                        type="file"
                        accept=".png,image/png,image/webp,image/jpeg"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setWatermarkError(null);
                          void compressWatermarkImageFile(file)
                            .then((dataUrl) => {
                              setDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      watermark: {
                                        ...prev.watermark,
                                        enabled: true,
                                        mode: "image",
                                        imageDataUrl: dataUrl,
                                      },
                                    }
                                  : prev
                              );
                            })
                            .catch((err: unknown) => {
                              setWatermarkError(
                                err instanceof Error
                                  ? err.message
                                  : "بارگذاری فایل واترمارک ناموفق بود."
                              );
                            });
                        }}
                      />
                    </label>
                    {draft.watermark.imageDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setWatermarkError(null);
                          setDraft({
                            ...draft,
                            watermark: { ...draft.watermark, imageDataUrl: "" },
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>حذف تصویر</span>
                      </button>
                    )}
                  </div>

                  {draft.watermark.imageDataUrl ? (
                    <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
                      <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded border border-dashed border-slate-200 bg-slate-100 p-1">
                        <img
                          src={draft.watermark.imageDataUrl}
                          alt="پیش‌نمایش واترمارک"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <p className="text-[11px] leading-5 text-slate-600">
                        لوگوی تصویری آماده است و روی پیش‌نمایش پست با شفافیت تنظیم‌شده نمایش داده
                        می‌شود.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] leading-5 text-slate-500">
                      فایل PNG (ترجیحاً با پس‌زمینه شفاف) را انتخاب کنید؛ تصویر به‌صورت خودکار برای
                      ذخیره‌سازی سریع بهینه می‌شود.
                    </p>
                  )}

                  <input
                    type="url"
                    dir="ltr"
                    maxLength={800}
                    value={
                      draft.watermark.imageDataUrl?.startsWith("https://")
                        ? draft.watermark.imageDataUrl
                        : ""
                    }
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (!val || isValidWatermarkImageUrl(val)) {
                        setWatermarkError(null);
                      } else {
                        setWatermarkError("لینک تصویر باید با https:// شروع شود.");
                      }
                      setDraft({
                        ...draft,
                        watermark: {
                          ...draft.watermark,
                          mode: "image",
                          imageDataUrl: val,
                        },
                      });
                    }}
                    placeholder="یا نشانی مستقیم https://.../logo.png"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />

                  {watermarkError && (
                    <p className="text-xs font-semibold text-red-600">{watermarkError}</p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {WM_POSITIONS.map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => {
                      if (pos === "random") {
                        setWatermarkRandomSeed((s) => s + 1);
                      }
                      setDraft({ ...draft, watermark: { ...draft.watermark, position: pos } });
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                      draft.watermark.position === pos
                        ? "border-sky-600 bg-sky-50 text-sky-800"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {WATERMARK_POSITION_LABELS[pos]}
                  </button>
                ))}
              </div>
              {draft.watermark.position === "random" && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-sky-50 px-3 py-2 text-[11px] text-sky-800">
                  <span>در حالت رندم، جایگاه واترمارک در هر انتشار به‌صورت تصادفی انتخاب می‌شود.</span>
                  <button
                    type="button"
                    onClick={() => setWatermarkRandomSeed((s) => s + 1)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-2 py-1 font-semibold text-sky-700 shadow-xs hover:bg-sky-100"
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>تغییر جایگاه</span>
                  </button>
                </div>
              )}
              <label className="block pt-1 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span>شفافیت واترمارک</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {draft.watermark.opacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={draft.watermark.opacity}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      watermark: { ...draft.watermark, opacity: Number(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-sky-600"
                />
              </label>

              <div className="space-y-1.5 pt-1 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span>اندازه / سایز واترمارک</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {draft.watermark.size ?? 100}%
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={draft.watermark.size ?? 100}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      watermark: { ...draft.watermark, size: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-sky-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { val: 75, label: "کوچک (۷۵٪)" },
                    { val: 100, label: "متوسط (۱۰۰٪)" },
                    { val: 140, label: "بزرگ (۱۴۰٪)" },
                    { val: 180, label: "خیلی بزرگ (۱۸۰٪)" },
                  ].map((preset) => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          watermark: { ...draft.watermark, size: preset.val },
                        })
                      }
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        (draft.watermark.size ?? 100) === preset.val
                          ? "border-sky-600 bg-sky-50 text-sky-800"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Domestic relays for this channel */}
          <div className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">مقصدهای پیام‌رسان‌های داخلی این کانال</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  پس از ذخیره، این مقصدها هم هنگام ارسال از وب و هم هنگام ارسال از ربات تلگرام فعال هستند.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToMessengerGuide}
                className="whitespace-nowrap text-xs font-semibold text-sky-700 hover:underline"
              >
                مشاهده مراحل فعال‌سازی
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {DOMESTIC_MESSENGERS.filter((m) => platformModules[m]).map((key) => {
                const rel = draft.relays[key];
                const guide = DOMESTIC_GUIDE_MAP[key];
                const ready = guide.mode === "direct_api" && relaysConfigured[key];
                return (
                  <label key={key} className="block text-xs font-semibold text-slate-700">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {guide.emoji} {MESSENGER_META[key].nameFa}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          ready
                            ? "text-emerald-700"
                            : guide.mode === "direct_api"
                              ? "text-amber-700"
                              : "text-slate-500"
                        }`}
                      >
                        {ready
                          ? "آماده ارسال مستقیم"
                          : guide.mode === "direct_api"
                            ? `نیازمند ${guide.envName}`
                            : "سرویس انتقال"}
                      </span>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={100}
                      value={rel.target}
                      onChange={(e) => {
                        const target = e.target.value;
                        setDraft({
                          ...draft,
                          relays: {
                            ...draft.relays,
                            [key]: { enabled: target.trim().length > 0, target },
                          },
                        });
                      }}
                      placeholder={guide.targetPlaceholder}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Social & Video platforms for this channel */}
          <div className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  مقصدهای شبکه‌های اجتماعی و ویدیویی این کانال
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  علاوه بر پیام‌رسان‌های داخلی، پست‌های واجد شرایط (مطابق محدودیت عکس/ویدیوی هر شبکه) به پلتفرم‌های انتخاب‌شده ارسال می‌شوند.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToMessengerGuide}
                className="whitespace-nowrap text-xs font-semibold text-sky-700 hover:underline"
              >
                تنظیم توکن و راهنمای شبکه‌ها
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {SOCIAL_PLATFORMS.filter((key) => socialModules?.[key] !== false).map((key) => {
                const currentSocial = draft.socialRelays?.[key] ?? { enabled: false, target: "" };
                const guide = SOCIAL_GUIDE_MAP[key];
                const ready = Boolean(socialConfigured?.[key]);
                return (
                  <label key={key} className="block text-xs font-semibold text-slate-700">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {guide.emoji} {MESSENGER_META[key].nameFa}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          ready ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        {ready ? "توکن متصل" : `نیازمند ${guide.envName}`}
                      </span>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={140}
                      value={currentSocial.target}
                      onChange={(e) => {
                        const target = e.target.value;
                        const prevRelays = draft.socialRelays ?? {
                          instagram: { enabled: false, target: "" },
                          youtube: { enabled: false, target: "" },
                          aparat: { enabled: false, target: "" },
                          tiktok: { enabled: false, target: "" },
                          twitter: { enabled: false, target: "" },
                          virasty: { enabled: false, target: "" },
                        };
                        setDraft({
                          ...draft,
                          socialRelays: {
                            ...prevRelays,
                            [key]: { enabled: target.trim().length > 0, target },
                          },
                        });
                      }}
                      placeholder={guide.targetPlaceholder}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal"
                    />
                    <span className="mt-1 block text-[11px] font-normal text-slate-500">
                      {guide.mediaRequirementLabel}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </section>

        <aside className="xl:sticky xl:top-20 xl:col-span-4">
          <TelegramPhone
            mode="post"
            botName={botName}
            botUsername={botUsername}
            channel={draft}
            defaultSignature={defaultSignature}
            rawText={DEFAULT_SAMPLE_CAPTION}
            messenger={previewMessenger}
            onChangeMessenger={setPreviewMessenger}
            showPhotoToggle
            defaultShowPhoto
            randomSeed={watermarkRandomSeed}
            onRerollRandomWatermark={() => setWatermarkRandomSeed((s) => s + 1)}
          />
        </aside>
        </div>
      )}

      {/* Telegram Forum Topics bindings guide & live overview */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              اتصال گروه تلگرامی موضوع‌دار (Forum Topics) به کانال‌ها
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              می‌توانید یک سوپرگروه تلگرامی با قابلیت Topics بسازید و هر تاپیک را به یک گروه موضوعی متصل
              کنید؛ هر خبر یا فورواردی که ادمین در آن تاپیک بفرستد خودکار در کانال‌های آن موضوع منتشر
              می‌شود.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {topicForumBindings.length} اتصال فعال
          </span>
        </div>

        <ol className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs text-slate-700 md:grid-cols-3">
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۱. ساخت گروه و روشن کردن Topics</span>
            <p className="mt-1 leading-5 text-slate-600">
              یک گروه تلگرامی بسازید و در تنظیمات گروه گزینه Topics (موضوعات) را یک‌بار روشن (ON) کنید
              (تلگرام به ربات اجازه تغییر تنظیمات پایه گروه را نمی‌دهد).
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۲. افزودن ربات به عنوان ادمین</span>
            <p className="mt-1 leading-5 text-slate-600">
              ربات{" "}
              <span className="font-mono font-semibold text-slate-900" dir="ltr">
                @{botUsername.replace(/^@/, "")}
              </span>{" "}
              را به گروه اضافه کرده و دسترسی ادمین شامل{" "}
              <span className="font-semibold text-slate-900">Manage Topics</span> بدهید.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۳. ساخت خودکار همه تاپیک‌ها</span>
            <p className="mt-1 leading-5 text-slate-600">
              در فرم زیر شناسه گروه را بزنید یا داخل خود گروه دستور{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-sky-800" dir="ltr">
                /setupgroup
              </code>{" "}
              را بفرستید تا ۶ دسته موضوعی، همه کانال‌های شما و تاپیک گزارش خطا خودکار ساخته شوند.
            </p>
          </li>
        </ol>

        {/* Automated Forum Topics Builder */}
        <form
          onSubmit={(e) => void handleAutoSetupForumTopics(e)}
          className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                ساخت و اتصال خودکار همه تاپیک‌ها در گروه تلگرام
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                شامل دسته‌های عمومی، سیاسی، ورزشی، اقتصادی، فناوری، فرهنگی + تاپیک اختصاصی برای تک‌تک{" "}
                {channels.length} کانال شما + تاپیک گزارشات و باگ‌های ربات.
              </p>
            </div>
            {!isAdmin && (
              <span className="text-[11px] font-semibold text-amber-700">
                برای اجرای مستقیم از پنل، دسترسی مدیر کل لازم است (یا داخل گروه /setupgroup بفرستید).
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-center">
            <input
              type="text"
              dir="ltr"
              maxLength={64}
              value={forumGroupChatId}
              onChange={(e) => setForumGroupChatId(e.target.value)}
              placeholder="-1001234567890 یا @group_username"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs sm:col-span-5"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 sm:col-span-3">
              <input
                type="checkbox"
                checked={forumOnlyMissing}
                onChange={(e) => setForumOnlyMissing(e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              <span>فقط تاپیک‌های جدید ساخته شوند</span>
            </label>
            <button
              type="submit"
              disabled={forumSetupBusy || !isAdmin || !botConfigured || !forumGroupChatId.trim()}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-4"
            >
              <span>
                {forumSetupBusy
                  ? "در حال ساخت تاپیک‌ها در تلگرام..."
                  : "ساخت و اتصال خودکار همه تاپیک‌ها"}
              </span>
            </button>
          </div>

          {forumSetupResult && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                forumSetupResult.ok
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                  : "border-amber-200 bg-amber-50/80 text-amber-950"
              }`}
            >
              <p className="font-bold">{forumSetupResult.message}</p>
              {forumSetupResult.steps && forumSetupResult.steps.length > 0 && (
                <ol className="mt-2 list-inside list-decimal space-y-1 text-[11px] leading-5">
                  {forumSetupResult.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              )}
              {forumSetupResult.summaryLines && forumSetupResult.summaryLines.length > 0 && (
                <div className="mt-2 max-h-40 overflow-y-auto border-t border-emerald-200/70 pt-2 text-[11px] leading-5">
                  {forumSetupResult.summaryLines.map((line, idx) => (
                    <div key={idx}>{line}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {topicForumBindings.length > 0 ? (
          <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full min-w-[600px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold text-slate-500">
                  <th className="py-2">گروه تلگرام</th>
                  <th className="py-2 pr-3">تاپیک</th>
                  <th className="py-2 pr-3">نوع اتصال</th>
                  <th className="py-2 pr-3">مقصد</th>
                  <th className="w-10 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topicForumBindings.map((b) => {
                  const tType = b.targetType || "group";
                  const targetChannel =
                    tType === "channel" && b.targetChannelId
                      ? channels.find((c) => c.id === b.targetChannelId)
                      : undefined;
                  const matchedCount = getChannelsForGroup(channels, b.groupName).length;
                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-semibold text-slate-900">
                        {b.chatTitle}
                        <span className="mr-2 font-mono text-[11px] font-normal text-slate-400" dir="ltr">
                          {b.chatId}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {b.topicTitle}{" "}
                        <span className="font-mono text-[11px] tabular-nums text-slate-400" dir="ltr">
                          #{b.threadId}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-600">
                        {tType === "reports"
                          ? "گزارشات ربات"
                          : tType === "channel"
                            ? "کانال مستقیم"
                            : `دسته: ${b.groupName}`}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-slate-700">
                        {tType === "reports"
                          ? "ارسال خودکار خطاها و عیب‌یابی"
                          : tType === "channel"
                            ? targetChannel
                              ? `${targetChannel.name} (${targetChannel.chatId})`
                              : b.groupName
                            : `${matchedCount} کانال`}
                      </td>
                      <td className="py-2.5 text-left">
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={`حذف اتصال ${b.topicTitle}`}
                          onClick={() =>
                            void onForumBindingsChange(
                              topicForumBindings.filter((item) => item.id !== b.id)
                            )
                          }
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            هنوز تاپیکی به ربات متصل نشده است؛ پس از ساخت خودکار تاپیک‌ها یا اجرای{" "}
            <span className="font-mono text-slate-700" dir="ltr">
              /setupgroup
            </span>{" "}
            و{" "}
            <span className="font-mono text-slate-700" dir="ltr">
              /bindtopic
            </span>{" "}
            در گروه تلگرامی شما، لیست اتصالات به‌صورت خودکار اینجا نمایش داده می‌شود.
          </p>
        )}
      </section>
    </div>
  );
};
