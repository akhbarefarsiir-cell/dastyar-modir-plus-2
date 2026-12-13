import {
  Activity,
  Download,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  DOMESTIC_MESSENGER_GUIDES,
  type ChannelConfig,
  type DomesticMessengerKey,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import type { PublishedPostDoc } from "../firestoreService";

type RangeKey = "today" | "7d" | "30d" | "all";

interface RuntimeReportSummary {
  range: RangeKey;
  total: number;
  published: number;
  failed: number;
  successRate: number;
  fromWeb: number;
  fromTelegram: number;
  relayOkTotal: number;
  relayFailTotal: number;
  relayStats: Record<DomesticMessengerKey, { label: string; ok: number; failed: number }>;
  eventsCount: number;
  channelsCount: number;
  defaultChannelsCount: number;
}

interface RuntimeEventItem {
  id: string;
  at: string;
  telegramUserId: number;
  username: string;
  kind: string;
  summary: string;
}

interface ReportsPanelProps {
  botUsername: string;
  isAdmin: boolean;
  channels: Array<ChannelConfig & { verifiedTitle: string }>;
  posts: PublishedPostDoc[];
  relaysConfigured: Record<DomesticMessengerKey, boolean>;
  modules: Record<DomesticMessengerKey | "transfer_bots", boolean>;
  onGoToMessengerGuide: () => void;
  onGoToPublish: () => void;
}

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string }> = [
  { key: "today", label: "امروز" },
  { key: "7d", label: "۷ روز اخیر" },
  { key: "30d", label: "۳۰ روز اخیر" },
  { key: "all", label: "همه زمان‌ها" },
];

const POST_STATUS_META: Record<PublishedPostDoc["status"], { label: string; cls: string }> = {
  PUBLISHED: { label: "منتشرشده", cls: "text-emerald-700" },
  EDITED: { label: "ویرایش‌شده", cls: "text-sky-700" },
  DRAFT: { label: "پیش‌نویس", cls: "text-slate-600" },
  DELETED: { label: "حذف‌شده", cls: "text-slate-400" },
  FAILED: { label: "ناموفق", cls: "text-red-600" },
};

function getPostTimestampMs(post: PublishedPostDoc): number {
  const ts = post.createdAt ?? post.updatedAt;
  if (!ts) return Date.now();
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return Date.now();
}

function getCutoffMs(range: RangeKey): number {
  const now = Date.now();
  if (range === "today") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  if (range === "7d") return now - 7 * 24 * 60 * 60 * 1000;
  if (range === "30d") return now - 30 * 24 * 60 * 60 * 1000;
  return 0;
}

function csvEscape(val: string | number): string {
  const str = String(val ?? "").replace(/"/g, '""');
  return `"${str}"`;
}

export const ReportsPanel: React.FC<ReportsPanelProps> = ({
  botUsername,
  isAdmin,
  channels,
  posts,
  relaysConfigured,
  modules,
  onGoToMessengerGuide,
  onGoToPublish,
}) => {
  const [range, setRange] = useState<RangeKey>("7d");
  const [channelFilter, setChannelFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | PublishedPostDoc["status"]>("ALL");
  const [activityTab, setActivityTab] = useState<"posts" | "events">("posts");
  const [runtimeSummary, setRuntimeSummary] = useState<RuntimeReportSummary | null>(null);
  const [events, setEvents] = useState<RuntimeEventItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadRuntimeData = useCallback(async () => {
    setLoading(true);
    try {
      const repRes = await authedFetch(`/api/bot-runtime/reports?range=${encodeURIComponent(range)}`);
      if (repRes.ok) {
        const data = (await repRes.json()) as { summary?: RuntimeReportSummary };
        if (data.summary) setRuntimeSummary(data.summary);
      }
      if (isAdmin) {
        const evRes = await authedFetch("/api/bot-runtime/events");
        if (evRes.ok) {
          const data = (await evRes.json()) as { events?: RuntimeEventItem[] };
          setEvents(data.events ?? []);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [range, isAdmin]);

  useEffect(() => {
    void loadRuntimeData();
  }, [loadRuntimeData]);

  const scopedPosts = useMemo(() => {
    const cutoff = getCutoffMs(range);
    return posts.filter((p) => {
      if (channelFilter !== "ALL" && p.channelId !== channelFilter) return false;
      if (cutoff > 0 && getPostTimestampMs(p) < cutoff) return false;
      return true;
    });
  }, [posts, range, channelFilter]);

  const filteredTablePosts = useMemo(() => {
    if (statusFilter === "ALL") return scopedPosts;
    return scopedPosts.filter((p) => p.status === statusFilter);
  }, [scopedPosts, statusFilter]);

  const kpis = useMemo(() => {
    const published = scopedPosts.filter((p) => p.status === "PUBLISHED").length;
    const edited = scopedPosts.filter((p) => p.status === "EDITED").length;
    const failed = scopedPosts.filter((p) => p.status === "FAILED").length;
    const drafts = scopedPosts.filter((p) => p.status === "DRAFT").length;
    const deleted = scopedPosts.filter((p) => p.status === "DELETED").length;
    const successful = published + edited;
    const attempted = successful + failed;
    const successRate = attempted > 0 ? Math.round((successful / attempted) * 100) : 100;
    return {
      total: scopedPosts.length,
      published,
      edited,
      successful,
      failed,
      drafts,
      deleted,
      attempted,
      successRate,
    };
  }, [scopedPosts]);

  // Daily trend buckets (7 days for today/7d, 14 days for 30d/all)
  const dailyBuckets = useMemo(() => {
    const dayCount = range === "30d" || range === "all" ? 14 : 7;
    const buckets: Array<{
      key: string;
      label: string;
      ok: number;
      failed: number;
      draft: number;
    }> = [];
    const map = new Map<string, (typeof buckets)[number]>();

    for (let i = dayCount - 1; i >= 0; i -= 1) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const label = d.toLocaleDateString("fa-IR", { month: "numeric", day: "numeric" });
      const item = { key, label, ok: 0, failed: 0, draft: 0 };
      buckets.push(item);
      map.set(key, item);
    }

    for (const p of scopedPosts) {
      const d = new Date(getPostTimestampMs(p));
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const bucket = map.get(key);
      if (!bucket) continue;
      if (p.status === "PUBLISHED" || p.status === "EDITED") bucket.ok += 1;
      else if (p.status === "FAILED") bucket.failed += 1;
      else if (p.status === "DRAFT") bucket.draft += 1;
    }

    return buckets;
  }, [scopedPosts, range]);

  const maxBucketTotal = useMemo(
    () => Math.max(1, ...dailyBuckets.map((b) => b.ok + b.failed + b.draft)),
    [dailyBuckets]
  );

  // Per-channel performance
  const channelRows = useMemo(() => {
    return channels.map((ch) => {
      const chPosts = scopedPosts.filter((p) => p.channelId === ch.id);
      const published = chPosts.filter((p) => p.status === "PUBLISHED").length;
      const edited = chPosts.filter((p) => p.status === "EDITED").length;
      const failed = chPosts.filter((p) => p.status === "FAILED").length;
      const draft = chPosts.filter((p) => p.status === "DRAFT").length;
      const attempts = published + edited + failed;
      const rate = attempts > 0 ? Math.round(((published + edited) / attempts) * 100) : null;
      const activeRelays = DOMESTIC_MESSENGER_GUIDES.filter(
        (g) => modules[g.key] && ch.relays[g.key]?.enabled && ch.relays[g.key].target.trim()
      ).length;
      return {
        id: ch.id,
        name: ch.name,
        chatId: ch.chatId,
        isDefault: ch.isDefault,
        published,
        edited,
        failed,
        draft,
        rate,
        activeRelays,
      };
    });
  }, [channels, scopedPosts, modules]);

  const handleExportCsv = () => {
    const header = ["تاریخ", "کانال", "شناسه کانال", "وضعیت", "شماره پیام تلگرام", "خلاصه متن", "خطا"];
    const rows = filteredTablePosts.map((p) => [
      new Date(getPostTimestampMs(p)).toLocaleString("fa-IR"),
      p.channelName,
      p.chatId,
      POST_STATUS_META[p.status].label,
      p.telegramMessageId > 0 ? `#${p.telegramMessageId}` : "-",
      p.formattedText.replace(/\s+/g, " ").slice(0, 180),
      p.errorMessage || "",
    ]);
    const csv = "\uFEFF" + [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dastyar-report-${range}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const cleanBot = (botUsername || "ai_modir_bot").replace(/^@/, "");

  return (
    <div className="space-y-6">
      {/* Header + Filter Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">گزارش‌ها و تحلیل عملکرد انتشار</h1>
            <p className="mt-1 text-xs leading-6 text-slate-500">
              نمای دقیق وضعیت انتشار در کانال‌های تلگرام، ارسال به پیام‌رسان‌های داخلی و خطاهای
              احتمالی. همین آمار در ربات{" "}
              <span className="font-mono font-semibold text-slate-700" dir="ltr">
                @{cleanBot}
              </span>{" "}
              با دستور <span className="font-mono font-semibold">/reports</span> نیز در دسترس است.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredTablePosts.length === 0}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>خروجی CSV (اکسل)</span>
            </button>
            <button
              type="button"
              onClick={() => void loadRuntimeData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>بروزرسانی</span>
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setRange(opt.key)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  range === opt.key
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            aria-label="فیلتر کانال"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
          >
            <option value="ALL">همه کانال‌ها ({channels.length})</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name} ({ch.chatId})
              </option>
            ))}
          </select>
        </div>

        {/* 4-column hairline KPI strip */}
        <div className="mt-5 grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 sm:grid-cols-4 sm:divide-x sm:divide-x-reverse sm:divide-y-0">
          <div className="p-4">
            <div className="text-xs text-slate-500">کل رکوردهای بازه</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-950">
              {kpis.total.toLocaleString("fa-IR")}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              وب: {(runtimeSummary?.fromWeb ?? 0).toLocaleString("fa-IR")} · تلگرام:{" "}
              {(runtimeSummary?.fromTelegram ?? 0).toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">نرخ موفقیت ارسال</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
              {kpis.attempted > 0 ? `${kpis.successRate.toLocaleString("fa-IR")}٪` : "—"}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {kpis.successful.toLocaleString("fa-IR")} موفق از{" "}
              {kpis.attempted.toLocaleString("fa-IR")} تلاش
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">پیش‌نویس / ناموفق</div>
            <div className="mt-1 flex items-baseline gap-2 font-mono text-2xl font-bold tabular-nums">
              <span className="text-slate-800">{kpis.drafts.toLocaleString("fa-IR")}</span>
              <span className="text-sm text-slate-300">/</span>
              <span className={kpis.failed > 0 ? "text-red-600" : "text-slate-400"}>
                {kpis.failed.toLocaleString("fa-IR")}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              ویرایش‌شده: {kpis.edited.toLocaleString("fa-IR")} · حذف‌شده:{" "}
              {kpis.deleted.toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">ارسال پیام‌رسان‌های داخلی</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-700">
              {(runtimeSummary?.relayOkTotal ?? 0).toLocaleString("fa-IR")}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              خطای انتقال: {(runtimeSummary?.relayFailTotal ?? 0).toLocaleString("fa-IR")} ·
              تعاملات ربات: {(runtimeSummary?.eventsCount ?? 0).toLocaleString("fa-IR")}
            </div>
          </div>
        </div>
      </section>

      {/* Daily Trend Bar Chart */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">روند انتشار روزانه</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              نمایش {dailyBuckets.length} روز اخیر بر اساس وضعیت نهایی هر پیام
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-sky-600" />
              منتشر / ویرایش‌شده
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-slate-300" />
              پیش‌نویس
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-red-500" />
              ناموفق
            </span>
          </div>
        </div>

        <div className="mt-6">
          <svg
            viewBox={`0 0 ${dailyBuckets.length * 44} 160`}
            className="h-44 w-full overflow-visible"
            role="img"
            aria-label="نمودار ستونی روند انتشار روزانه"
          >
            {/* Subtle horizontal reference lines */}
            <line x1="0" y1="20" x2={dailyBuckets.length * 44} y2="20" stroke="#F1F5F9" strokeWidth="1" />
            <line x1="0" y1="80" x2={dailyBuckets.length * 44} y2="80" stroke="#F1F5F9" strokeWidth="1" />
            <line x1="0" y1="140" x2={dailyBuckets.length * 44} y2="140" stroke="#E2E8F0" strokeWidth="1" />

            {dailyBuckets.map((b, idx) => {
              const x = idx * 44 + 10;
              const barW = 24;
              const maxH = 116;
              const okH = (b.ok / maxBucketTotal) * maxH;
              const draftH = (b.draft / maxBucketTotal) * maxH;
              const failH = (b.failed / maxBucketTotal) * maxH;
              const total = b.ok + b.failed + b.draft;

              const okY = 140 - okH;
              const draftY = okY - draftH;
              const failY = draftY - failH;

              return (
                <g key={b.key}>
                  <title>{`${b.label}: ${b.ok} موفق، ${b.draft} پیش‌نویس، ${b.failed} ناموفق`}</title>
                  <rect x={x} y={24} width={barW} height={maxH} rx="4" fill="#F8FAFC" />
                  {okH > 0 && <rect x={x} y={okY} width={barW} height={okH} fill="#0284C7" rx="2" />}
                  {draftH > 0 && <rect x={x} y={draftY} width={barW} height={draftH} fill="#CBD5E1" rx="2" />}
                  {failH > 0 && <rect x={x} y={failY} width={barW} height={failH} fill="#EF4444" rx="2" />}
                  {total > 0 && (
                    <text
                      x={x + barW / 2}
                      y={Math.max(13, failY - 5)}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#475569"
                    >
                      {total}
                    </text>
                  )}
                  <text
                    x={x + barW / 2}
                    y={155}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill="#64748B"
                  >
                    {b.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Channel Performance + Domestic Messenger Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <h2 className="text-base font-bold text-slate-900">عملکرد به تفکیک کانال</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            مقایسه تعداد انتشار، پیش‌نویس، خطا و نرخ موفقیت هر کانال در بازه انتخاب‌شده
          </p>

          {channelRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              هنوز کانالی متصل نشده است.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[460px] text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2">کانال</th>
                    <th className="py-2 pr-2">موفق</th>
                    <th className="py-2 pr-2">پیش‌نویس</th>
                    <th className="py-2 pr-2">خطا</th>
                    <th className="py-2 pr-2">پیام‌رسان‌ها</th>
                    <th className="w-28 py-2 pr-2">نرخ موفقیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {channelRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="py-3">
                        <div className="font-semibold text-slate-900">
                          {row.isDefault ? "⭐ " : ""}
                          {row.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500" dir="ltr">
                          {row.chatId}
                        </div>
                      </td>
                      <td className="py-3 pr-2 font-mono font-semibold tabular-nums text-emerald-700">
                        {row.published + row.edited}
                      </td>
                      <td className="py-3 pr-2 font-mono tabular-nums text-slate-600">
                        {row.draft}
                      </td>
                      <td
                        className={`py-3 pr-2 font-mono tabular-nums ${
                          row.failed > 0 ? "font-semibold text-red-600" : "text-slate-400"
                        }`}
                      >
                        {row.failed}
                      </td>
                      <td className="py-3 pr-2 font-mono tabular-nums text-slate-600">
                        {row.activeRelays} مقصد
                      </td>
                      <td className="py-3 pr-2">
                        {row.rate === null ? (
                          <span className="text-slate-400">بدون ارسال</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <svg viewBox="0 0 100 6" className="h-1.5 flex-1" aria-hidden="true">
                              <rect x="0" y="0" width="100" height="6" rx="3" fill="#F1F5F9" />
                              <rect
                                x="0"
                                y="0"
                                width={Math.max(0, Math.min(100, row.rate))}
                                height="6"
                                rx="3"
                                fill="#059669"
                              />
                            </svg>
                            <span className="font-mono text-[11px] tabular-nums text-slate-700">
                              {row.rate}%
                            </span>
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

        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">پیام‌رسان‌های داخلی</h2>
              <p className="mt-0.5 text-xs text-slate-500">وضعیت اتصال و نتیجه ارسال هم‌زمان</p>
            </div>
            <button
              type="button"
              onClick={onGoToMessengerGuide}
              className="whitespace-nowrap text-xs font-semibold text-sky-700 hover:underline"
            >
              راهنمای فعال‌سازی
            </button>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {DOMESTIC_MESSENGER_GUIDES.map((g) => {
              const routed = channels.filter(
                (c) => modules[g.key] && c.relays[g.key]?.enabled && c.relays[g.key].target.trim()
              ).length;
              const stat = runtimeSummary?.relayStats[g.key] ?? { ok: 0, failed: 0 };
              const ready = modules[g.key] && g.mode === "direct_api" && relaysConfigured[g.key];
              return (
                <div key={g.key} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="text-base leading-none" aria-hidden="true">
                      {g.emoji}
                    </span>
                    <div>
                      <div className="font-semibold text-slate-900">{g.nameFa}</div>
                      <div className={ready ? "text-[11px] text-emerald-700" : "text-[11px] text-slate-500"}>
                        {ready
                          ? `آماده · ${routed} کانال متصل`
                          : g.mode === "direct_api"
                            ? "نیازمند توکن سرور"
                            : "سرویس انتقال اختصاصی"}
                      </div>
                    </div>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-600">
                    <span className="text-emerald-700">{stat.ok} موفق</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className={stat.failed > 0 ? "text-red-600" : "text-slate-400"}>
                      {stat.failed} خطا
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Detailed Activity Timeline (Posts + Live Telegram Bot Events for admin) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActivityTab("posts")}
              className={`text-sm font-bold transition-colors ${
                activityTab === "posts"
                  ? "text-slate-950 underline decoration-sky-600 decoration-2 underline-offset-8"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              تاریخچه انتشار و خطاها ({filteredTablePosts.length})
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActivityTab("events")}
                className={`inline-flex items-center gap-1.5 text-sm font-bold transition-colors ${
                  activityTab === "events"
                    ? "text-slate-950 underline decoration-sky-600 decoration-2 underline-offset-8"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span>رویدادهای زنده ربات ({events.length})</span>
              </button>
            )}
          </div>

          {activityTab === "posts" && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ALL" | PublishedPostDoc["status"])}
              aria-label="فیلتر وضعیت"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">همه وضعیت‌ها</option>
              <option value="PUBLISHED">منتشرشده</option>
              <option value="EDITED">ویرایش‌شده</option>
              <option value="DRAFT">پیش‌نویس</option>
              <option value="FAILED">ناموفق (خطادار)</option>
              <option value="DELETED">حذف‌شده</option>
            </select>
          )}
        </div>

        {activityTab === "posts" ? (
          filteredTablePosts.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-500">
                در این بازه و فیلتر، هیچ پستی ثبت نشده است.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onGoToPublish}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  ارسال اولین پست
                </button>
                <a
                  href={`https://t.me/${encodeURIComponent(cleanBot)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                >
                  <span>مشاهده گزارش در @{cleanBot}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[680px] text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2">زمان</th>
                    <th className="py-2 pr-3">کانال</th>
                    <th className="py-2 pr-3">خلاصه پیام</th>
                    <th className="py-2 pr-3">شماره تلگرام</th>
                    <th className="py-2 pr-3">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTablePosts.slice(0, 50).map((post) => {
                    const meta = POST_STATUS_META[post.status];
                    return (
                      <tr key={post.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap py-2.5 font-mono tabular-nums text-slate-500" dir="ltr">
                          {new Date(getPostTimestampMs(post)).toLocaleString("fa-IR", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900">{post.channelName}</div>
                          <div className="font-mono text-[11px] text-slate-500" dir="ltr">
                            {post.chatId}
                          </div>
                        </td>
                        <td className="max-w-md py-2.5 pr-3">
                          <p className="truncate text-slate-700">{post.formattedText}</p>
                          {post.errorMessage && (
                            <p className="mt-0.5 text-[11px] text-red-600">
                              دلیل خطا: {post.errorMessage}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500">
                          {post.telegramMessageId > 0 ? `#${post.telegramMessageId}` : "—"}
                        </td>
                        <td className={`py-2.5 pr-3 font-semibold ${meta.cls}`}>{meta.label}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : events.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            هنوز رویداد زنده‌ای از ربات دریافت نشده است.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[540px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">زمان</th>
                  <th className="py-2 pr-3">کاربر</th>
                  <th className="py-2 pr-3">نوع</th>
                  <th className="py-2 pr-3">جزئیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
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
    </div>
  );
};
