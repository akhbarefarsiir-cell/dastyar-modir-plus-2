import { CheckCircle2, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import React, { useEffect, useState } from "react";
import {
  CHANNEL_FONT_LABELS,
  DEFAULT_SAMPLE_CAPTION,
  DOMESTIC_MESSENGERS,
  isValidTelegramChatId,
  MESSENGER_META,
  NAMED_RULE_META,
  QUEUE_MODE_LABELS,
  WATERMARK_POSITION_LABELS,
  type ChannelConfig,
  type ChannelFontPreset,
  type MessengerKey,
  type NamedRuleKey,
  type QueueMode,
  type RemovalScope,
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
  platformModules: Record<"rubika" | "bale" | "eitaa" | "soroush" | "igap" | "transfer_bots", boolean>;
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
];

const FONT_PRESETS: ChannelFontPreset[] = ["default", "vazirmatn_bold", "vazirmatn_medium", "mono"];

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
  platformModules,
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
  const [previewMessenger, setPreviewMessenger] = useState<MessengerKey>("telegram");

  // Custom rule creator state
  const [newRuleLabel, setNewRuleLabel] = useState("");
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleScope, setNewRuleScope] = useState<RemovalScope>("line");
  const [newRuleRegex, setNewRuleRegex] = useState(false);

  useEffect(() => {
    setDraft(activeChannel);
    setSaveNotice(null);
  }, [activeChannel]);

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
            </div>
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
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">امضای انتهای پیام</h3>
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
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">واترمارک متنی</h3>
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
              <input
                type="text"
                maxLength={80}
                value={draft.watermark.text}
                onChange={(e) =>
                  setDraft({ ...draft, watermark: { ...draft.watermark, text: e.target.value } })
                }
                placeholder="متن واترمارک"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-1.5">
                {WM_POSITIONS.map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, watermark: { ...draft.watermark, position: pos } })
                    }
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
            </div>
          </div>

          {/* Domestic relays for this channel */}
          <div className="p-6">
            <h3 className="text-sm font-bold text-slate-900">مقصدهای پیام‌رسان‌های داخلی این کانال</h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {DOMESTIC_MESSENGERS.filter((m) => platformModules[m]).map((key) => {
                const rel = draft.relays[key];
                return (
                  <label key={key} className="block text-xs font-semibold text-slate-700">
                    <span>{MESSENGER_META[key].nameFa}</span>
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
                      placeholder={`شناسه مقصد ${MESSENGER_META[key].nameFa} (خالی = غیرفعال)`}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal"
                    />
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
          />
        </aside>
        </div>
      )}
    </div>
  );
};
