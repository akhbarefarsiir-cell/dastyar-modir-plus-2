import { CheckCircle2, ChevronDown, ChevronUp, Info, KeyRound, Radio, Save, Send, Trash2, Wrench } from "lucide-react";
import React, { useEffect, useState } from "react";
import {
  DOMESTIC_MESSENGER_GUIDES,
  SOCIAL_PLATFORM_GUIDES,
  type ChannelConfig,
  type DomesticMessengerKey,
  type SocialPlatformKey,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import { saveWorkspaceChannel } from "../firestoreService";

type StoredChannel = ChannelConfig & { verifiedTitle: string };

interface RelayCredentialSummary {
  configured: boolean;
  source: "panel" | "env" | "none";
  maskedHint: string;
  relayUrl: string;
}

interface DomesticMessengerGuideProps {
  isAdmin?: boolean;
  workspaceId?: string;
  relaysConfigured: Record<DomesticMessengerKey, boolean>;
  onRelaysConfiguredChange?: (next: Record<DomesticMessengerKey, boolean>) => void;
  socialConfigured?: Record<SocialPlatformKey, boolean>;
  onSocialConfiguredChange?: (next: Record<SocialPlatformKey, boolean>) => void;
  modules: Record<DomesticMessengerKey | "transfer_bots", boolean>;
  onToggleModule?: (key: DomesticMessengerKey | "transfer_bots", next: boolean) => void;
  socialModules?: Record<SocialPlatformKey, boolean>;
  onToggleSocialModule?: (key: SocialPlatformKey, next: boolean) => void;
  channels?: StoredChannel[];
  onChannelsChange?: (next: StoredChannel[]) => void | Promise<boolean>;
  onGoToChannels?: () => void;
  title?: string;
  subtitle?: string;
}

export const DomesticMessengerGuide: React.FC<DomesticMessengerGuideProps> = ({
  isAdmin = false,
  workspaceId,
  relaysConfigured,
  onRelaysConfiguredChange,
  socialConfigured,
  onSocialConfiguredChange,
  modules,
  onToggleModule,
  socialModules,
  onToggleSocialModule,
  channels = [],
  onChannelsChange,
  onGoToChannels,
  title = "راهنمای فعال‌سازی و اتصال پیام‌رسان‌های داخلی",
  subtitle = "در این بخش می‌توانید وضعیت درگاه سرور، توکن ربات یا آدرس سرویس انتقال و شناسه کانال مقصد در هر ۵ پیام‌رسان داخلی و ۶ شبکه اجتماعی را مستقیماً وارد، ذخیره و تست کنید.",
}) => {
  const [expandedKey, setExpandedKey] = useState<DomesticMessengerKey | null>("bale");
  const [expandedSocialKey, setExpandedSocialKey] = useState<SocialPlatformKey | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string>(channels[0]?.id ?? "");

  // Per-channel target draft inputs keyed by `${channelId}:${messengerKey}`
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({});
  const [enabledDrafts, setEnabledDrafts] = useState<Record<string, boolean>>({});
  const [channelBusyKey, setChannelBusyKey] = useState<string | null>(null);

  // Admin server credential inputs (domestic messengers)
  const [credentials, setCredentials] = useState<
    Partial<Record<DomesticMessengerKey, RelayCredentialSummary>>
  >({});
  const [tokenInputs, setTokenInputs] = useState<Partial<Record<DomesticMessengerKey, string>>>({});
  const [urlInputs, setUrlInputs] = useState<Partial<Record<DomesticMessengerKey, string>>>({});
  const [credBusyKey, setCredBusyKey] = useState<DomesticMessengerKey | null>(null);
  const [feedbackByKey, setFeedbackByKey] = useState<
    Partial<Record<DomesticMessengerKey, { ok: boolean; text: string }>>
  >({});

  // Social & video platform drafts + credentials
  const [socialTargetDrafts, setSocialTargetDrafts] = useState<Record<string, string>>({});
  const [socialEnabledDrafts, setSocialEnabledDrafts] = useState<Record<string, boolean>>({});
  const [socialCredentials, setSocialCredentials] = useState<
    Partial<Record<SocialPlatformKey, RelayCredentialSummary>>
  >({});
  const [socialTokenInputs, setSocialTokenInputs] = useState<
    Partial<Record<SocialPlatformKey, string>>
  >({});
  const [socialUrlInputs, setSocialUrlInputs] = useState<Partial<Record<SocialPlatformKey, string>>>(
    {}
  );
  const [socialCredBusyKey, setSocialCredBusyKey] = useState<SocialPlatformKey | null>(null);
  const [socialFeedbackByKey, setSocialFeedbackByKey] = useState<
    Partial<Record<SocialPlatformKey, { ok: boolean; text: string }>>
  >({});

  useEffect(() => {
    if (channels.length === 0) {
      setSelectedChannelId("");
      return;
    }
    if (!channels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(channels[0].id);
    }
  }, [channels, selectedChannelId]);

  const selectedChannel =
    channels.find((c) => c.id === selectedChannelId) ?? channels[0] ?? null;

  useEffect(() => {
    if (!selectedChannel) return;
    setTargetDrafts((prev) => {
      const next = { ...prev };
      for (const guide of DOMESTIC_MESSENGER_GUIDES) {
        const ck = `${selectedChannel.id}:${guide.key}`;
        if (next[ck] === undefined) {
          next[ck] = selectedChannel.relays[guide.key]?.target ?? "";
        }
      }
      return next;
    });
    setEnabledDrafts((prev) => {
      const next = { ...prev };
      for (const guide of DOMESTIC_MESSENGER_GUIDES) {
        const ck = `${selectedChannel.id}:${guide.key}`;
        if (next[ck] === undefined) {
          next[ck] = Boolean(selectedChannel.relays[guide.key]?.enabled);
        }
      }
      return next;
    });
    setSocialTargetDrafts((prev) => {
      const next = { ...prev };
      for (const guide of SOCIAL_PLATFORM_GUIDES) {
        const ck = `${selectedChannel.id}:${guide.key}`;
        if (next[ck] === undefined) {
          next[ck] = selectedChannel.socialRelays?.[guide.key]?.target ?? "";
        }
      }
      return next;
    });
    setSocialEnabledDrafts((prev) => {
      const next = { ...prev };
      for (const guide of SOCIAL_PLATFORM_GUIDES) {
        const ck = `${selectedChannel.id}:${guide.key}`;
        if (next[ck] === undefined) {
          next[ck] = Boolean(selectedChannel.socialRelays?.[guide.key]?.enabled);
        }
      }
      return next;
    });
  }, [selectedChannel]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void (async () => {
      try {
        const [relRes, socRes] = await Promise.all([
          authedFetch("/api/relays/credentials"),
          authedFetch("/api/social/credentials"),
        ]);
        if (!cancelled && relRes.ok) {
          const data = (await relRes.json()) as {
            ok?: boolean;
            credentials?: Record<DomesticMessengerKey, RelayCredentialSummary>;
          };
          if (data.ok && data.credentials) {
            setCredentials(data.credentials);
            const initialUrls: Partial<Record<DomesticMessengerKey, string>> = {};
            for (const g of DOMESTIC_MESSENGER_GUIDES) {
              initialUrls[g.key] = data.credentials[g.key]?.relayUrl || "";
            }
            setUrlInputs(initialUrls);
          }
        }
        if (!cancelled && socRes.ok) {
          const sdata = (await socRes.json()) as {
            ok?: boolean;
            credentials?: Record<SocialPlatformKey, RelayCredentialSummary>;
          };
          if (sdata.ok && sdata.credentials) {
            setSocialCredentials(sdata.credentials);
            const initialSocialUrls: Partial<Record<SocialPlatformKey, string>> = {};
            for (const g of SOCIAL_PLATFORM_GUIDES) {
              initialSocialUrls[g.key] = sdata.credentials[g.key]?.relayUrl || "";
            }
            setSocialUrlInputs(initialSocialUrls);
          }
        }
      } catch {
        // Ignore transient errors when loading credential metadata.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const setFeedback = (key: DomesticMessengerKey, ok: boolean, text: string) => {
    setFeedbackByKey((prev) => ({ ...prev, [key]: { ok, text } }));
  };

  const setSocialFeedback = (key: SocialPlatformKey, ok: boolean, text: string) => {
    setSocialFeedbackByKey((prev) => ({ ...prev, [key]: { ok, text } }));
  };

  const getStatusDisplay = (key: DomesticMessengerKey, mode: "direct_api" | "transfer_bot") => {
    if (!modules[key]) {
      return { text: "غیرفعال در فضای کاری", cls: "text-slate-400" };
    }
    const hasCustomWorker = Boolean(credentials[key]?.relayUrl?.trim());
    if (mode === "direct_api" || key === "eitaa") {
      if (relaysConfigured[key]) {
        return { text: "توکن ثبت‌شده · آماده ارسال", cls: "text-emerald-700" };
      }
      return { text: "نیازمند ثبت توکن سرور", cls: "text-amber-700" };
    }
    if (relaysConfigured[key] && hasCustomWorker) {
      return { text: "توکن و سرویس انتقال متصل", cls: "text-emerald-700" };
    }
    if (relaysConfigured[key]) {
      return { text: "توکن ثبت‌شده · نیازمند آدرس Worker", cls: "text-amber-700" };
    }
    return { text: "نیازمند ثبت توکن و سرویس انتقال", cls: "text-slate-600" };
  };

  const handleSaveChannelTarget = async (key: DomesticMessengerKey) => {
    if (!selectedChannel || !workspaceId) return;
    const ck = `${selectedChannel.id}:${key}`;
    const rawTarget = (targetDrafts[ck] ?? selectedChannel.relays[key]?.target ?? "").trim();
    const wantEnabled = enabledDrafts[ck] ?? Boolean(selectedChannel.relays[key]?.enabled);
    const effectiveEnabled = Boolean(rawTarget) && (wantEnabled || !selectedChannel.relays[key]?.target);

    setChannelBusyKey(ck);
    try {
      const updatedChannel: StoredChannel = {
        ...selectedChannel,
        relays: {
          ...selectedChannel.relays,
          [key]: {
            enabled: effectiveEnabled,
            target: rawTarget,
          },
        },
      };
      await saveWorkspaceChannel(workspaceId, updatedChannel);
      const nextChannels = channels.map((c) => (c.id === selectedChannel.id ? updatedChannel : c));
      setTargetDrafts((prev) => ({ ...prev, [ck]: rawTarget }));
      setEnabledDrafts((prev) => ({ ...prev, [ck]: effectiveEnabled }));
      await onChannelsChange?.(nextChannels);
      setFeedback(
        key,
        true,
        effectiveEnabled
          ? `مقصد «${rawTarget}» برای کانال ${selectedChannel.name} ذخیره و فعال شد.`
          : `اتصال این پیام‌رسان برای کانال ${selectedChannel.name} غیرفعال و ذخیره شد.`
      );
    } catch {
      setFeedback(key, false, "ذخیره مقصد کانال در پایگاه‌داده ناموفق بود.");
    } finally {
      setChannelBusyKey(null);
    }
  };

  const handleTestRelay = async (key: DomesticMessengerKey) => {
    const ck = selectedChannel ? `${selectedChannel.id}:${key}` : "";
    const target = (
      (ck ? targetDrafts[ck] : "") ||
      selectedChannel?.relays[key]?.target ||
      ""
    ).trim();
    if (!target) {
      setFeedback(key, false, "ابتدا آدرس یا شناسه کانال مقصد را در کادر بالا وارد کنید.");
      return;
    }
    setChannelBusyKey(`test:${key}`);
    try {
      const res = await authedFetch("/api/relays/test", {
        method: "POST",
        body: JSON.stringify({ key, target }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        outcome?: { ok: boolean; detail: string };
      };
      const detail = data.outcome?.detail || data.error;
      if (res.ok && data.ok) {
        setFeedback(key, true, `تست ارسال به ${target} با موفقیت انجام شد.`);
      } else {
        setFeedback(key, false, detail || "ارسال آزمایشی به مقصد ناموفق بود.");
      }
    } catch {
      setFeedback(key, false, "ارتباط با سرور برای تست ارسال برقرار نشد.");
    } finally {
      setChannelBusyKey(null);
    }
  };

  const handleSaveCredentials = async (key: DomesticMessengerKey, clearToken = false) => {
    setCredBusyKey(key);
    try {
      const res = await authedFetch("/api/relays/credentials", {
        method: "POST",
        body: JSON.stringify({
          key,
          clearToken,
          token: clearToken ? "" : (tokenInputs[key] || "").trim(),
          relayUrl: (urlInputs[key] || "").trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        credential?: RelayCredentialSummary;
        relaysConfigured?: Record<DomesticMessengerKey, boolean>;
      };
      if (!res.ok || !data.ok) {
        setFeedback(key, false, data.error || "ذخیره اطلاعات درگاه ناموفق بود.");
        return;
      }
      if (data.credential) {
        setCredentials((prev) => ({ ...prev, [key]: data.credential }));
        setUrlInputs((prev) => ({ ...prev, [key]: data.credential?.relayUrl || "" }));
      }
      if (!clearToken) {
        setTokenInputs((prev) => ({ ...prev, [key]: "" }));
      }
      if (data.relaysConfigured) {
        onRelaysConfiguredChange?.(data.relaysConfigured);
      }
      setFeedback(
        key,
        true,
        clearToken
          ? "توکن ذخیره‌شده در پنل حذف شد."
          : "توکن و نشانی درگاه با موفقیت روی سرور ذخیره شد."
      );
    } catch {
      setFeedback(key, false, "خطا در ارتباط با سرور برای ذخیره توکن.");
    } finally {
      setCredBusyKey(null);
    }
  };

  const handleSaveSocialTarget = async (key: SocialPlatformKey) => {
    if (!selectedChannel || !workspaceId) return;
    const ck = `${selectedChannel.id}:${key}`;
    const rawTarget = (
      socialTargetDrafts[ck] ??
      selectedChannel.socialRelays?.[key]?.target ??
      ""
    ).trim();
    const wantEnabled =
      socialEnabledDrafts[ck] ?? Boolean(selectedChannel.socialRelays?.[key]?.enabled);
    const effectiveEnabled =
      Boolean(rawTarget) && (wantEnabled || !selectedChannel.socialRelays?.[key]?.target);

    setChannelBusyKey(`soc:${ck}`);
    try {
      const prevRelays = selectedChannel.socialRelays ?? {
        instagram: { enabled: false, target: "" },
        youtube: { enabled: false, target: "" },
        aparat: { enabled: false, target: "" },
        tiktok: { enabled: false, target: "" },
        twitter: { enabled: false, target: "" },
        virasty: { enabled: false, target: "" },
      };
      const updatedChannel: StoredChannel = {
        ...selectedChannel,
        socialRelays: {
          ...prevRelays,
          [key]: {
            enabled: effectiveEnabled,
            target: rawTarget,
          },
        },
      };
      await saveWorkspaceChannel(workspaceId, updatedChannel);
      const nextChannels = channels.map((c) => (c.id === selectedChannel.id ? updatedChannel : c));
      setSocialTargetDrafts((prev) => ({ ...prev, [ck]: rawTarget }));
      setSocialEnabledDrafts((prev) => ({ ...prev, [ck]: effectiveEnabled }));
      await onChannelsChange?.(nextChannels);
      setSocialFeedback(
        key,
        true,
        effectiveEnabled
          ? `مقصد «${rawTarget}» برای کانال ${selectedChannel.name} ذخیره و فعال شد.`
          : `اتصال این پلتفرم برای کانال ${selectedChannel.name} غیرفعال و ذخیره شد.`
      );
    } catch {
      setSocialFeedback(key, false, "ذخیره مقصد کانال در پایگاه‌داده ناموفق بود.");
    } finally {
      setChannelBusyKey(null);
    }
  };

  const handleTestSocial = async (key: SocialPlatformKey) => {
    const ck = selectedChannel ? `${selectedChannel.id}:${key}` : "";
    const target = (
      (ck ? socialTargetDrafts[ck] : "") ||
      selectedChannel?.socialRelays?.[key]?.target ||
      ""
    ).trim();
    if (!target) {
      setSocialFeedback(key, false, "ابتدا شناسه یا آدرس صفحه مقصد را وارد کنید.");
      return;
    }
    setChannelBusyKey(`soctest:${key}`);
    try {
      const res = await authedFetch("/api/social/test", {
        method: "POST",
        body: JSON.stringify({ key, target }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        outcome?: { ok: boolean; detail: string };
      };
      const detail = data.outcome?.detail || data.error;
      setSocialFeedback(key, Boolean(res.ok && data.ok), detail || "بررسی اتصال انجام شد.");
    } catch {
      setSocialFeedback(key, false, "ارتباط با سرور برای تست اتصال برقرار نشد.");
    } finally {
      setChannelBusyKey(null);
    }
  };

  const handleSaveSocialCredentials = async (key: SocialPlatformKey, clearToken = false) => {
    setSocialCredBusyKey(key);
    try {
      const res = await authedFetch("/api/social/credentials", {
        method: "POST",
        body: JSON.stringify({
          key,
          clearToken,
          token: clearToken ? "" : (socialTokenInputs[key] || "").trim(),
          relayUrl: (socialUrlInputs[key] || "").trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        credential?: RelayCredentialSummary;
        socialConfigured?: Record<SocialPlatformKey, boolean>;
      };
      if (!res.ok || !data.ok) {
        setSocialFeedback(key, false, data.error || "ذخیره اطلاعات اتصال ناموفق بود.");
        return;
      }
      if (data.credential) {
        setSocialCredentials((prev) => ({ ...prev, [key]: data.credential }));
        setSocialUrlInputs((prev) => ({ ...prev, [key]: data.credential?.relayUrl || "" }));
      }
      if (!clearToken) {
        setSocialTokenInputs((prev) => ({ ...prev, [key]: "" }));
      }
      if (data.socialConfigured) {
        onSocialConfiguredChange?.(data.socialConfigured);
      }
      setSocialFeedback(
        key,
        true,
        clearToken
          ? "توکن ذخیره‌شده در پنل حذف شد."
          : "توکن و نشانی درگاه شبکه اجتماعی روی سرور ذخیره شد."
      );
    } catch {
      setSocialFeedback(key, false, "خطا در ارتباط با سرور برای ذخیره توکن.");
    } finally {
      setSocialCredBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-6">
        <div>
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">{subtitle}</p>
        </div>
        {onGoToChannels && (
          <button
            type="button"
            onClick={onGoToChannels}
            className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            مدیریت کامل کانال‌ها
          </button>
        )}
      </div>

      {/* Clear 2-path summary */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 bg-slate-50/70 text-xs sm:grid-cols-2 sm:divide-x sm:divide-x-reverse sm:divide-y-0">
        <div className="flex items-start gap-2.5 p-4">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="font-bold text-slate-900">اتصال مستقیم (بله، سروش پلاس و ایتایار)</div>
            <p className="mt-0.5 leading-5 text-slate-600">
              توکن ربات را همین‌جا در بخش تنظیمات سرور ذخیره کنید، ربات را در کانال مقصد ادمین کرده و
              آدرس کانال را در کادر مربوطه وارد نمایید.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 p-4">
          <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <div>
            <div className="font-bold text-slate-900">سرویس انتقال اختصاصی (روبیکا و آیگپ)</div>
            <p className="mt-0.5 leading-5 text-slate-600">
              علاوه بر توکن، نشانی HTTP سرویس انتقال (Worker URL) را ثبت کنید تا پیام‌ها و فایل‌های
              واترمارک‌شده هم‌زمان رله شوند.
            </p>
          </div>
        </div>
      </div>

      {/* Accordion rows for each domestic messenger */}
      <div className="divide-y divide-slate-200">
        {DOMESTIC_MESSENGER_GUIDES.map((guide) => {
          const open = expandedKey === guide.key;
          const status = getStatusDisplay(guide.key, guide.mode);
          const connectedCount = channels.filter(
            (c) => c.relays[guide.key]?.enabled && c.relays[guide.key].target.trim()
          ).length;

          const ck = selectedChannel ? `${selectedChannel.id}:${guide.key}` : "";
          const draftTarget = ck ? (targetDrafts[ck] ?? "") : "";
          const draftEnabled = ck ? (enabledDrafts[ck] ?? false) : false;
          const credInfo = credentials[guide.key];
          const feedback = feedbackByKey[guide.key];

          return (
            <div key={guide.key}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setExpandedKey(open ? null : guide.key)}
                  className="flex flex-1 items-center gap-3 text-right"
                >
                  <span className="text-lg leading-none" aria-hidden="true">
                    {guide.emoji}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-sm font-bold text-slate-900">{guide.nameFa}</span>
                      <span className="text-xs text-slate-500">{guide.modeLabel}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                      <span className={`font-semibold ${status.cls}`}>{status.text}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {connectedCount} کانال متصل
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-4">
                  {onToggleModule && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={modules[guide.key]}
                        onChange={(e) => onToggleModule(guide.key, e.target.checked)}
                        className="h-4 w-4 rounded accent-sky-600"
                      />
                      <span>فعال</span>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpandedKey(open ? null : guide.key)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    <span>{open ? "بستن تنظیمات" : "تنظیم و اتصال"}</span>
                    {open ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {open && (
                <div className="space-y-4 border-t border-slate-100 bg-slate-50/50 px-6 py-5 text-xs">
                  {/* Live channel target + enable + test connection box */}
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <Radio className="h-4 w-4 text-sky-600" />
                        <span>اتصال و آدرس کانال مقصد در {guide.nameFa}</span>
                      </div>
                      {channels.length > 1 && (
                        <select
                          value={selectedChannel?.id ?? ""}
                          onChange={(e) => setSelectedChannelId(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                        >
                          {channels.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              کانال: {ch.name} ({ch.chatId})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {selectedChannel && workspaceId ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                          <label className="block sm:col-span-7">
                            <span className="font-semibold text-slate-700">
                              آدرس یا شناسه کانال مقصد ({selectedChannel.name})
                            </span>
                            <input
                              type="text"
                              dir="ltr"
                              maxLength={100}
                              value={draftTarget}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTargetDrafts((prev) => ({ ...prev, [ck]: val }));
                                if (val.trim() && !draftEnabled) {
                                  setEnabledDrafts((prev) => ({ ...prev, [ck]: true }));
                                }
                              }}
                              placeholder={guide.targetPlaceholder}
                              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                            />
                          </label>

                          <div className="flex items-center sm:col-span-5 sm:pb-1">
                            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={draftEnabled}
                                onChange={(e) =>
                                  setEnabledDrafts((prev) => ({ ...prev, [ck]: e.target.checked }))
                                }
                                className="h-4 w-4 rounded accent-sky-600"
                              />
                              <span>ارسال خودکار به این مقصد فعال باشد</span>
                            </label>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500">{guide.targetHelp}</p>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={channelBusyKey !== null}
                            onClick={() => void handleSaveChannelTarget(guide.key)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>
                              {channelBusyKey === ck ? "در حال ذخیره..." : "ذخیره مقصد کانال"}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={channelBusyKey !== null || !draftTarget.trim()}
                            onClick={() => void handleTestRelay(guide.key)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5 text-sky-600" />
                            <span>
                              {channelBusyKey === `test:${guide.key}`
                                ? "در حال ارسال تست..."
                                : "تست ارسال"}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 text-slate-600">
                        <span>برای وارد کردن آدرس کانال مقصد، ابتدا یک کانال تلگرام متصل کنید.</span>
                        {onGoToChannels && (
                          <button
                            type="button"
                            onClick={onGoToChannels}
                            className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700"
                          >
                            افزودن کانال
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Admin Server Bot Token & Worker URL form */}
                  {isAdmin && (
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900">
                          <KeyRound className="h-4 w-4 text-sky-600" />
                          <span>توکن ربات و نشانی درگاه سرور ({guide.nameFa})</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                          {credInfo?.configured
                            ? `${credInfo.source === "panel" ? "پنل" : "Secret"}: ${credInfo.maskedHint}`
                            : `${guide.envName}: ثبت‌نشده`}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="font-semibold text-slate-700">
                            توکن ربات ({guide.envName})
                          </span>
                          <input
                            type="password"
                            dir="ltr"
                            autoComplete="new-password"
                            maxLength={300}
                            value={tokenInputs[guide.key] ?? ""}
                            onChange={(e) =>
                              setTokenInputs((prev) => ({ ...prev, [guide.key]: e.target.value }))
                            }
                            placeholder={
                              credInfo?.configured
                                ? "برای تغییر، توکن جدید را وارد کنید..."
                                : "توکن دریافتی را اینجا وارد کنید..."
                            }
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                          />
                        </label>

                        <label className="block">
                          <span className="font-semibold text-slate-700">
                            {guide.mode === "transfer_bot" && guide.key !== "eitaa"
                              ? "نشانی سرویس انتقال (Worker URL - الزامی)"
                              : "نشانی درگاه سفارشی / Worker URL (اختیاری)"}
                          </span>
                          <input
                            type="url"
                            dir="ltr"
                            maxLength={300}
                            value={urlInputs[guide.key] ?? ""}
                            onChange={(e) =>
                              setUrlInputs((prev) => ({ ...prev, [guide.key]: e.target.value }))
                            }
                            placeholder={
                              guide.mode === "direct_api" || guide.key === "eitaa"
                                ? `پیش‌فرض: https://${guide.apiHost}`
                                : "https://relay-worker.example.com/send"
                            }
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={credBusyKey !== null}
                          onClick={() => void handleSaveCredentials(guide.key, false)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>
                            {credBusyKey === guide.key ? "در حال ذخیره..." : "ذخیره توکن و درگاه"}
                          </span>
                        </button>
                        {credInfo?.source === "panel" && (
                          <button
                            type="button"
                            disabled={credBusyKey !== null}
                            onClick={() => void handleSaveCredentials(guide.key, true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>حذف توکن پنل</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {feedback && (
                    <p
                      className={`font-semibold ${
                        feedback.ok ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {feedback.text}
                    </p>
                  )}

                  {/* Step-by-step instructions */}
                  <ol className="space-y-2 border-t border-slate-200/80 pt-3 leading-6 text-slate-700">
                    {guide.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-[11px] font-bold text-white">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>

                  <dl className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-3 text-[11px] sm:grid-cols-3">
                    <div>
                      <dt className="text-slate-500">نام متغیر سرور (Secret)</dt>
                      <dd className="mt-0.5 font-mono font-semibold text-slate-900" dir="ltr">
                        {guide.envName}{" "}
                        <span
                          className={
                            relaysConfigured[guide.key] ? "text-emerald-700" : "text-amber-700"
                          }
                        >
                          ({relaysConfigured[guide.key] ? "ثبت‌شده" : "ثبت‌نشده"})
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">محل ساخت ربات</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {guide.botCreatorHint}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">حفظ فرمت متن و رسانه</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {guide.formattingSummary} · {guide.mediaSummary}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          );
        })}

        {onToggleModule && (
          <div className="flex items-center justify-between px-6 py-3.5 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <Info className="h-4 w-4 text-slate-400" />
              <span className="font-semibold text-slate-800">نمایش دکمه «ربات‌های انتقال» در منوها</span>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={modules.transfer_bots}
                onChange={(e) => onToggleModule("transfer_bots", e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              <span>فعال</span>
            </label>
          </div>
        )}
      </div>
    </section>

    {/* Social & Video Platforms Guide + Credentials */}
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 p-6">
        <h2 className="text-base font-bold text-slate-900">
          شبکه‌های اجتماعی و پلتفرم‌های ویدیویی (اینستاگرام، یوتیوب، آپارات، تیک‌تاک، X، ویراستی)
        </h2>
        <p className="mt-1 text-xs leading-6 text-slate-500">
          مطالب منتشرشده از ربات یا پنل وب مطابق قوانین رسمی هر شبکه (الزام عکس/ویدیو در اینستاگرام و پلتفرم‌های ویدیویی، یا محدودیت ۲۸۰ کاراکتر در X) به‌صورت خودکار یا از طریق Worker ارسال می‌شوند.
        </p>
      </div>

      <div className="divide-y divide-slate-200">
        {SOCIAL_PLATFORM_GUIDES.map((guide) => {
          const open = expandedSocialKey === guide.key;
          const moduleEnabled = socialModules?.[guide.key] ?? true;
          const tokenReady = Boolean(socialConfigured?.[guide.key]);
          const hasWorker = Boolean(socialCredentials[guide.key]?.relayUrl?.trim());
          const connectedCount = channels.filter(
            (c) => c.socialRelays?.[guide.key]?.enabled && c.socialRelays[guide.key].target.trim()
          ).length;

          const ck = selectedChannel ? `${selectedChannel.id}:${guide.key}` : "";
          const draftTarget = ck ? (socialTargetDrafts[ck] ?? "") : "";
          const draftEnabled = ck ? (socialEnabledDrafts[ck] ?? false) : false;
          const credInfo = socialCredentials[guide.key];
          const fb = socialFeedbackByKey[guide.key];

          return (
            <div key={guide.key}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setExpandedSocialKey(open ? null : guide.key)}
                  className="flex flex-1 items-center gap-3 text-right"
                >
                  <span className="text-lg leading-none" aria-hidden="true">
                    {guide.emoji}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-sm font-bold text-slate-900">{guide.nameFa}</span>
                      <span className="text-xs text-slate-500">{guide.modeLabel}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                      <span
                        className={`font-semibold ${
                          !moduleEnabled
                            ? "text-slate-400"
                            : tokenReady || hasWorker
                              ? "text-emerald-700"
                              : "text-amber-700"
                        }`}
                      >
                        {!moduleEnabled
                          ? "غیرفعال در فضای کاری"
                          : tokenReady || hasWorker
                            ? "متصل و آماده"
                            : `نیازمند ${guide.envName}`}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[11px] text-slate-500">{guide.mediaRequirementLabel}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {connectedCount} کانال متصل
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-4">
                  {onToggleSocialModule && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={moduleEnabled}
                        onChange={(e) => onToggleSocialModule(guide.key, e.target.checked)}
                        className="h-4 w-4 rounded accent-sky-600"
                      />
                      <span>فعال</span>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpandedSocialKey(open ? null : guide.key)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    <span>{open ? "بستن تنظیمات" : "تنظیم و اتصال"}</span>
                    {open ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {open && (
                <div className="space-y-4 border-t border-slate-100 bg-slate-50/50 px-6 py-5 text-xs">
                  {/* Channel target form */}
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <Radio className="h-4 w-4 text-sky-600" />
                        <span>شناسه یا حساب مقصد در {guide.nameFa}</span>
                      </div>
                      {channels.length > 1 && (
                        <select
                          value={selectedChannel?.id ?? ""}
                          onChange={(e) => setSelectedChannelId(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                        >
                          {channels.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              کانال: {ch.name} ({ch.chatId})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {selectedChannel && workspaceId ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                          <label className="block sm:col-span-7">
                            <span className="font-semibold text-slate-700">
                              شناسه صفحه یا کانال در {guide.nameFa} ({selectedChannel.name})
                            </span>
                            <input
                              type="text"
                              dir="ltr"
                              maxLength={140}
                              value={draftTarget}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSocialTargetDrafts((prev) => ({ ...prev, [ck]: val }));
                                if (val.trim() && !draftEnabled) {
                                  setSocialEnabledDrafts((prev) => ({ ...prev, [ck]: true }));
                                }
                              }}
                              placeholder={guide.targetPlaceholder}
                              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                            />
                          </label>
                          <div className="flex items-center sm:col-span-5 sm:pb-1">
                            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={draftEnabled}
                                onChange={(e) =>
                                  setSocialEnabledDrafts((prev) => ({
                                    ...prev,
                                    [ck]: e.target.checked,
                                  }))
                                }
                                className="h-4 w-4 rounded accent-sky-600"
                              />
                              <span>انتشار هم‌زمان فعال باشد</span>
                            </label>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500">{guide.targetHelp}</p>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={channelBusyKey !== null}
                            onClick={() => void handleSaveSocialTarget(guide.key)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>
                              {channelBusyKey === `soc:${ck}`
                                ? "در حال ذخیره..."
                                : "ذخیره مقصد کانال"}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={channelBusyKey !== null || !draftTarget.trim()}
                            onClick={() => void handleTestSocial(guide.key)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5 text-sky-600" />
                            <span>
                              {channelBusyKey === `soctest:${guide.key}`
                                ? "در حال بررسی..."
                                : "تست اتصال"}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 text-slate-600">
                        <span>ابتدا یک کانال تلگرام در تب «کانال‌ها» ثبت کنید.</span>
                        {onGoToChannels && (
                          <button
                            type="button"
                            onClick={onGoToChannels}
                            className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700"
                          >
                            افزودن کانال
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900">
                          <KeyRound className="h-4 w-4 text-sky-600" />
                          <span>توکن API و سرویس انتقال سرور ({guide.nameFa})</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                          {credInfo?.configured
                            ? `${credInfo.source === "panel" ? "پنل" : "Secret"}: ${credInfo.maskedHint}`
                            : `${guide.envName}: ثبت‌نشده`}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="font-semibold text-slate-700">
                            توکن دسترسی ({guide.envName})
                          </span>
                          <input
                            type="password"
                            dir="ltr"
                            autoComplete="new-password"
                            maxLength={500}
                            value={socialTokenInputs[guide.key] ?? ""}
                            onChange={(e) =>
                              setSocialTokenInputs((prev) => ({
                                ...prev,
                                [guide.key]: e.target.value,
                              }))
                            }
                            placeholder={
                              credInfo?.configured
                                ? "برای تغییر، توکن جدید را وارد کنید..."
                                : "Access Token را وارد کنید..."
                            }
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="font-semibold text-slate-700">
                            {guide.mode === "relay_worker"
                              ? "نشانی سرویس انتقال (Worker URL - پیشنهادی/الزامی)"
                              : "نشانی Worker اختصاصی (اختیاری)"}
                          </span>
                          <input
                            type="url"
                            dir="ltr"
                            maxLength={300}
                            value={socialUrlInputs[guide.key] ?? ""}
                            onChange={(e) =>
                              setSocialUrlInputs((prev) => ({
                                ...prev,
                                [guide.key]: e.target.value,
                              }))
                            }
                            placeholder={
                              guide.mode === "direct_api"
                                ? `پیش‌فرض: https://${guide.apiHost}`
                                : "https://social-worker.example.com/publish"
                            }
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={socialCredBusyKey !== null}
                          onClick={() => void handleSaveSocialCredentials(guide.key, false)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>
                            {socialCredBusyKey === guide.key
                              ? "در حال ذخیره..."
                              : "ذخیره توکن و درگاه"}
                          </span>
                        </button>
                        {credInfo?.source === "panel" && (
                          <button
                            type="button"
                            disabled={socialCredBusyKey !== null}
                            onClick={() => void handleSaveSocialCredentials(guide.key, true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>حذف توکن پنل</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {fb && (
                    <p className={`font-semibold ${fb.ok ? "text-emerald-700" : "text-red-600"}`}>
                      {fb.text}
                    </p>
                  )}

                  <ol className="space-y-2 border-t border-slate-200/80 pt-3 leading-6 text-slate-700">
                    {guide.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-[11px] font-bold text-white">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
    </div>
  );
};
