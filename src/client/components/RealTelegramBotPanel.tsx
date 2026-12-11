import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Link2Off,
  Play,
  RefreshCw,
  Square,
  UploadCloud,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { authedFetch } from "../firebase";

interface PollingStatusPayload {
  running: boolean;
  startedAt: string | null;
  processedCount: number;
  lastError: string | null;
}

interface BotInfoPayload {
  ok: boolean;
  configured: boolean;
  bot: {
    id: number;
    firstName: string;
    username: string;
    link: string | null;
  } | null;
  webhook: {
    url: string;
    pendingUpdateCount: number;
    lastErrorMessage: string;
  } | null;
  polling?: PollingStatusPayload;
  isPreviewUrl?: boolean;
  error?: string;
}

interface ServerStatusPayload {
  configured: boolean;
  defaultBotUsername?: string;
  apiHost: string;
  webhookUrlConfigured: boolean;
  resolvedWebhookUrl?: string | null;
  webhookUrlSource?: "env" | "auto" | "none";
  isPreviewUrl?: boolean;
  webhookSecretConfigured: boolean;
  webhookSecretSource?: "env" | "auto" | "none";
  polling?: PollingStatusPayload;
  relaysConfigured: Record<"rubika" | "bale" | "eitaa" | "soroush" | "igap", boolean>;
}

interface RuntimeEventItem {
  id: string;
  at: string;
  telegramUserId: number;
  username: string;
  kind: string;
  summary: string;
}

interface RealTelegramBotPanelProps {
  isAdmin: boolean;
  configuredBotUsername: string;
  onSyncRuntime: () => Promise<boolean>;
}

const RELAY_ENV_LIST: Array<{
  key: "rubika" | "bale" | "eitaa" | "soroush" | "igap";
  label: string;
  envName: string;
}> = [
  { key: "bale", label: "بله", envName: "BALE_BOT_TOKEN" },
  { key: "soroush", label: "سروش پلاس", envName: "SOROUSH_BOT_TOKEN" },
  { key: "rubika", label: "روبیکا", envName: "RUBIKA_BOT_TOKEN" },
  { key: "eitaa", label: "ایتا", envName: "EITAA_BOT_TOKEN" },
  { key: "igap", label: "آیگپ", envName: "IGAP_BOT_TOKEN" },
];

export const RealTelegramBotPanel: React.FC<RealTelegramBotPanelProps> = ({
  isAdmin,
  configuredBotUsername,
  onSyncRuntime,
}) => {
  const [status, setStatus] = useState<ServerStatusPayload | null>(null);
  const [botInfo, setBotInfo] = useState<BotInfoPayload | null>(null);
  const [events, setEvents] = useState<RuntimeEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleCopyWebhookUrl = async () => {
    if (!status?.resolvedWebhookUrl) return;
    await navigator.clipboard.writeText(status.resolvedWebhookUrl).catch(() => undefined);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, meRes] = await Promise.all([
        fetch("/api/telegram/status"),
        authedFetch("/api/telegram/me"),
      ]);
      if (statusRes.ok) {
        setStatus((await statusRes.json()) as ServerStatusPayload);
      }
      if (meRes.ok) {
        setBotInfo((await meRes.json()) as BotInfoPayload);
      } else {
        const err = (await meRes.json().catch(() => ({}))) as { error?: string };
        setBotInfo({
          ok: false,
          configured: false,
          bot: null,
          webhook: null,
          error: err.error || "خطا در خواندن وضعیت ربات.",
        });
      }

      if (isAdmin) {
        const evRes = await authedFetch("/api/bot-runtime/events");
        if (evRes.ok) {
          const evData = (await evRes.json()) as { events?: RuntimeEventItem[] };
          setEvents(evData.events ?? []);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleWebhookAction = async (enable: boolean) => {
    setBusyAction(enable ? "enable" : "disable");
    setNotice(null);
    try {
      if (enable) {
        await onSyncRuntime();
      }
      const res = await authedFetch(
        enable ? "/api/telegram/webhook/enable" : "/api/telegram/webhook/disable",
        { method: "POST" }
      );
      const data = (await res.json()) as { ok?: boolean; url?: string; error?: string };
      if (res.ok && data.ok) {
        setNotice({
          ok: true,
          text: enable
            ? `Webhook با موفقیت روی تلگرام ثبت شد (${data.url}). اکنون ربات در تلگرام واقعی پاسخ می‌دهد.`
            : "Webhook روی تلگرام غیرفعال شد.",
        });
        await refresh();
      } else {
        setNotice({ ok: false, text: data.error || "تغییر وضعیت Webhook ناموفق بود." });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePollingAction = async (start: boolean) => {
    setBusyAction(start ? "poll_start" : "poll_stop");
    setNotice(null);
    try {
      if (start) {
        await onSyncRuntime();
      }
      const res = await authedFetch(
        start ? "/api/telegram/polling/start" : "/api/telegram/polling/stop",
        { method: "POST" }
      );
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setNotice({
          ok: true,
          text: start
            ? "دریافت مستقیم (Polling) فعال شد. همین الان در تلگرام به ربات /start یا /menu بفرستید تا منوهای زنده را ببینید."
            : "دریافت مستقیم (Polling) متوقف شد.",
        });
        await refresh();
      } else {
        setNotice({ ok: false, text: data.error || "تغییر وضعیت Polling ناموفق بود." });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async () => {
    setBusyAction("sync");
    setNotice(null);
    try {
      const ok = await onSyncRuntime();
      setNotice(
        ok
          ? { ok: true, text: "تمام منوها، عضویت اجباری و تنظیمات کانال با موتور زندهٔ ربات همگام شد." }
          : { ok: false, text: "همگام‌سازی با سرور انجام نشد." }
      );
    } finally {
      setBusyAction(null);
    }
  };

  const bot = botInfo?.bot ?? null;
  const webhook = botInfo?.webhook ?? null;
  const polling = botInfo?.polling ?? status?.polling ?? null;
  const isPreviewUrl = Boolean(botInfo?.isPreviewUrl ?? status?.isPreviewUrl);
  const expectedUsername = (configuredBotUsername || "ai_modir_bot").replace(/^@/, "");
  const botLink = bot?.link || `https://t.me/${expectedUsername}`;
  const hasUsernameMismatch =
    Boolean(bot?.username) &&
    bot!.username.toLowerCase() !== expectedUsername.toLowerCase();

  return (
    <div className="space-y-6">
      {/* Live connected Telegram bot card */}
      <section className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 p-6">
          <div>
            <h1 className="text-lg font-bold text-slate-900">اتصال زنده به ربات واقعی تلگرام</h1>
            <p className="mt-1 text-sm text-slate-500">
              ربات اصلی تعیین‌شده برای این پلتفرم{" "}
              <span className="font-mono font-semibold text-slate-800" dir="ltr">
                @{expectedUsername}
              </span>{" "}
              است. به‌دلیل محدودیت امنیتی خود تلگرام، صفحهٔ چت داخل iframe باز نمی‌شود و می‌توانید
              مستقیماً داخل اپ تلگرام با ربات کار کنید.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={botLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
            >
              <span>باز کردن @{bot?.username || expectedUsername}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              disabled={loading}
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>بروزرسانی</span>
            </button>
          </div>
        </div>

        <div className="p-6">
          {loading && !botInfo ? (
            <p className="text-sm text-slate-500">در حال استعلام اطلاعات از سرور تلگرام...</p>
          ) : bot ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
              <div>
                <div className="text-xs text-slate-500">نام و شناسه ربات متصل</div>
                <div className="mt-1 text-base font-bold text-slate-950">{bot.firstName}</div>
                <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600" dir="ltr">
                  @{bot.username} · ID {bot.id}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">وضعیت دریافت پیام (Polling / Webhook)</div>
                <div className="mt-1 text-sm font-bold text-slate-950">
                  {polling?.running ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      متصل و آنلاین (دریافت مستقیم Polling)
                    </span>
                  ) : webhook?.url ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      متصل با Webhook عمومی
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-amber-700">
                      <AlertCircle className="h-4 w-4" />
                      غیرفعال
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-xs text-slate-500">
                  {polling?.running
                    ? polling.startedAt
                      ? `فعال از ساعت ${new Date(polling.startedAt).toLocaleTimeString("fa-IR")}`
                      : "در حال گوش‌دادن به پیام‌های تلگرام"
                    : webhook?.url || "برای پاسخ‌گویی خودکار ربات، Polling یا Webhook را فعال کنید"}
                </div>
                {polling?.lastError && (
                  <p className="mt-1 text-xs text-red-600">{polling.lastError}</p>
                )}
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  {polling?.running ? "پیام‌های پردازش‌شده" : "صف پیام‌های منتظر"}
                </div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950">
                  {polling?.running
                    ? polling.processedCount
                    : webhook?.pendingUpdateCount ?? 0}
                </div>
                {!polling?.running && webhook?.lastErrorMessage && (
                  <p className="mt-0.5 text-xs text-red-600" dir="ltr">
                    {webhook.lastErrorMessage}
                  </p>
                )}
              </div>
              {isPreviewUrl && (
                <div className="sm:col-span-3 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs leading-6 text-slate-700">
                  <span className="font-bold text-slate-900">حالت محیط پیش‌نمایش:</span> آدرس فعلی
                  پیش‌نمایش پشت صفحهٔ ورود گوگل است، بنابراین تلگرام هنگام ارسال به Webhook با خطای{" "}
                  <span className="font-mono font-semibold" dir="ltr">
                    302 Found
                  </span>{" "}
                  روبه‌رو می‌شود. برای حل این موضوع، حالت{" "}
                  <span className="font-bold text-slate-900">دریافت مستقیم (Polling)</span> به‌طور
                  خودکار فعال می‌شود تا همین الان ربات{" "}
                  <span className="font-mono font-semibold" dir="ltr">
                    @{bot.username}
                  </span>{" "}
                  به <span className="font-mono font-semibold">/start</span> و{" "}
                  <span className="font-mono font-semibold">/menu</span> پاسخ دهد. پس از انتشار
                  عمومی روی دامنه بدون صفحه ورود (مثل Cloud Run Publish یا سرور شخصی)، می‌توانید از
                  Webhook هم استفاده کنید.
                </div>
              )}
              {hasUsernameMismatch && (
                <div className="sm:col-span-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-900">
                  توکن فعلی سرور به ربات{" "}
                  <span className="font-mono font-semibold" dir="ltr">
                    @{bot.username}
                  </span>{" "}
                  متصل است، اما آی‌دی ربات اصلی در پنل مدیریت روی{" "}
                  <span className="font-mono font-semibold" dir="ltr">
                    @{expectedUsername}
                  </span>{" "}
                  ثبت شده است. برای اتصال دقیق، توکن{" "}
                  <span className="font-mono font-semibold" dir="ltr">
                    @{expectedUsername}
                  </span>{" "}
                  را در Settings → Secrets قرار دهید یا آی‌دی را از بخش «مدیریت کل» هماهنگ کنید.
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-start gap-3 text-sm text-amber-950">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-1.5">
                <p className="font-bold">
                  ربات{" "}
                  <span className="font-mono" dir="ltr">
                    @{expectedUsername}
                  </span>{" "}
                  هنوز به سرور متصل نشده است.
                </p>
                <p className="text-xs leading-6 text-slate-600">
                  {botInfo?.error ||
                    `برای حفظ امنیت، توکن ربات از طریق فرم داخل صفحهٔ وب دریافت نمی‌شود. توکن دریافتی از @BotFather برای @${expectedUsername} را در بخش تنظیمات پروژه (Settings → Secrets) با نام TELEGRAM_BOT_TOKEN ذخیره کنید تا بلافاصله در همین بخش متصل شود.`}
                </p>
              </div>
            </div>
          )}

          {isAdmin && (
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5">
              {!polling?.running ? (
                <button
                  type="button"
                  disabled={busyAction !== null || !status?.configured}
                  onClick={() => void handlePollingAction(true)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    {busyAction === "poll_start"
                      ? "در حال اتصال..."
                      : "فعال‌سازی دریافت مستقیم (Polling)"}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePollingAction(false)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                >
                  <Square className="h-3 w-3" />
                  <span>{busyAction === "poll_stop" ? "در حال توقف..." : "توقف Polling"}</span>
                </button>
              )}
              <button
                type="button"
                disabled={busyAction !== null || !status?.configured || isPreviewUrl}
                title={
                  isPreviewUrl
                    ? "آدرس پیش‌نمایش پشت ورود گوگل است؛ از Polling استفاده کنید یا پس از انتشار عمومی Webhook را بزنید."
                    : undefined
                }
                onClick={() => void handleWebhookAction(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>
                  {busyAction === "enable" ? "در حال ثبت..." : "فعال‌سازی Webhook عمومی"}
                </span>
              </button>
              {webhook?.url && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleWebhookAction(false)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  <span>غیرفعال‌سازی Webhook</span>
                </button>
              )}
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleSync()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>
                  {busyAction === "sync" ? "در حال همگام‌سازی..." : "همگام‌سازی منوها با ربات زنده"}
                </span>
              </button>
            </div>
          )}

          {notice && (
            <p
              className={`mt-4 text-xs font-semibold ${
                notice.ok ? "text-emerald-700" : "text-red-600"
              }`}
            >
              {notice.text}
            </p>
          )}
        </div>
      </section>

      {/* Server Environment Secrets Checklist (no secret inputs in browser!) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">چک‌لیست متغیرهای محیطی سرور (Secrets)</h2>
        <p className="mt-1 text-xs leading-6 text-slate-500">
          مطابق معماری امن دستیار مدیر پلاس، یک ربات واحد برای کل پلتفرم در سمت سرور پیکربندی می‌شود
          و کاربران نهایی فقط ربات را در کانال خود ادمین می‌کنند. مقادیر زیر را در بخش{" "}
          <span className="font-semibold text-slate-700">Settings → Secrets</span> تنظیم کنید:
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2">نام متغیر</th>
                <th className="py-2 pr-4">کاربرد</th>
                <th className="py-2 pr-4">وضعیت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2.5 font-mono font-medium text-slate-900" dir="ltr">
                  TELEGRAM_BOT_TOKEN
                </td>
                <td className="py-2.5 pr-4 text-slate-600">
                  توکن ربات تلگرام دریافتی از @BotFather (الزامی برای همه عملیات واقعی)
                </td>
                <td className="py-2.5 pr-4 font-semibold">
                  {status?.configured ? (
                    <span className="text-emerald-700">تنظیم شده</span>
                  ) : (
                    <span className="text-amber-700">تنظیم نشده</span>
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 font-mono font-medium text-slate-900" dir="ltr">
                  TELEGRAM_WEBHOOK_PUBLIC_URL
                </td>
                <td className="space-y-1 py-2.5 pr-4 text-slate-600">
                  <div>
                    نشانی عمومی HTTPS که تلگرام پیام‌ها و کلیک‌های کاربران را به آن می‌فرستد.
                    <span className="font-semibold text-slate-800"> به‌صورت خودکار</span> از آدرس
                    سرور شناسایی می‌شود (اختیاری برای دامنه اختصاصی).
                  </div>
                  {status?.resolvedWebhookUrl && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <code
                        className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-800"
                        dir="ltr"
                      >
                        {status.resolvedWebhookUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyWebhookUrl()}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedUrl ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedUrl ? "کپی شد" : "کپی"}</span>
                      </button>
                    </div>
                  )}
                </td>
                <td className="py-2.5 pr-4 font-semibold whitespace-nowrap">
                  {status?.webhookUrlSource === "env" ? (
                    <span className="text-emerald-700">تنظیم دستی (Secrets)</span>
                  ) : status?.webhookUrlSource === "auto" ? (
                    <span className="text-emerald-700">شناسایی خودکار</span>
                  ) : (
                    <span className="text-slate-500">تنظیم نشده</span>
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 font-mono font-medium text-slate-900" dir="ltr">
                  TELEGRAM_WEBHOOK_SECRET
                </td>
                <td className="py-2.5 pr-4 text-slate-600">
                  کلید امنیتی تأیید درخواست‌های ورودی تلگرام. به‌محض ثبت{" "}
                  <span className="font-mono">TELEGRAM_BOT_TOKEN</span> به‌صورت خودکار و رمزنگاری‌شده
                  تولید می‌شود (اختیاری).
                </td>
                <td className="py-2.5 pr-4 font-semibold whitespace-nowrap">
                  {status?.webhookSecretSource === "env" ? (
                    <span className="text-emerald-700">تنظیم دستی (Secrets)</span>
                  ) : status?.webhookSecretSource === "auto" ? (
                    <span className="text-emerald-700">تولید خودکار</span>
                  ) : (
                    <span className="text-slate-500">در انتظار توکن ربات</span>
                  )}
                </td>
              </tr>
              {RELAY_ENV_LIST.map((item) => (
                <tr key={item.key}>
                  <td className="py-2.5 font-mono font-medium text-slate-900" dir="ltr">
                    {item.envName}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-600">
                    توکن پلتفرم پیام‌رسان {item.label} (اختیاری)
                  </td>
                  <td className="py-2.5 pr-4 font-semibold">
                    {status?.relaysConfigured[item.key] ? (
                      <span className="text-emerald-700">تنظیم شده</span>
                    ) : (
                      <span className="text-slate-400">غیرفعال</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Admin Live Webhook Activity Feed */}
      {isAdmin && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">رویدادهای واقعی دریافت‌شده از تلگرام</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                آخرین دستورات و کلیک‌هایی که از طریق ربات زنده (Polling یا Webhook) دریافت شده‌اند.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {events.length} رویداد
            </span>
          </div>

          {events.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              هنوز پیامی از تلگرام دریافت نشده است. در تلگرام به ربات{" "}
              <span className="font-mono font-semibold" dir="ltr">
                @{bot?.username || expectedUsername}
              </span>{" "}
              دستور <span className="font-mono">/start</span> بفرستید و دکمه بروزرسانی را بزنید.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2">زمان</th>
                    <th className="py-2 pr-3">کاربر</th>
                    <th className="py-2 pr-3">نوع</th>
                    <th className="py-2 pr-3">خلاصه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 font-mono tabular-nums text-slate-500" dir="ltr">
                        {new Date(ev.at).toLocaleTimeString("fa-IR")}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-700" dir="ltr">
                        {ev.username}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-500">{ev.kind}</td>
                      <td className="py-2 pr-3 text-slate-800">{ev.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
