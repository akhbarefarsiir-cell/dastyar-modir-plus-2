/**
 * @file src/client/modules/BackupCenterCard.tsx
 * @summary کارت رابط کاربری بکاپ امن و ربات گزارش (ویژه مدیر کل).
 * @description
 * تنظیم زمان‌بندی دوره‌ای، دانلود نسخه پشتیبان بدون کلید/توکن و ارسال فوری بکاپ
 * به ربات گزارش تلگرام را درون تب «مدیریت کل ← بکاپ و گزارش» ارائه می‌دهد.
 */
import React, { useEffect, useState } from "react";
import { authedFetch } from "../firebase";

interface BackupSettingsState {
  enabled: boolean;
  intervalHours: number;
  reportChatId: string;
  lastBackupAt: string | null;
  lastStatus: string;
  lastSummary: string;
  history: Array<{
    id: string;
    at: string;
    reason: string;
    status: string;
    sizeBytes: number;
    summary: string;
  }>;
}

export const BackupCenterCard: React.FC = () => {
  const [settings, setSettings] = useState<BackupSettingsState | null>(null);
  const [botConfigured, setBotConfigured] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await authedFetch("/api/modules/backup/status");
    if (res.ok) {
      const data = (await res.json()) as {
        botConfigured?: boolean;
        settings?: BackupSettingsState;
      };
      setBotConfigured(Boolean(data.botConfigured));
      if (data.settings) setSettings(data.settings);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async () => {
    if (!settings) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await authedFetch("/api/modules/backup/settings", {
        method: "POST",
        body: JSON.stringify({
          enabled: settings.enabled,
          intervalHours: settings.intervalHours,
          reportChatId: settings.reportChatId,
        }),
      });
      if (res.ok) {
        setMessage("تنظیمات بکاپ خودکار ذخیره شد.");
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendNow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authedFetch("/api/modules/backup/send-now", {
        method: "POST",
        body: JSON.stringify({ reason: "manual" }),
      });
      const data = (await res.json()) as { summary?: string };
      setMessage(data.summary || "عملیات انجام شد.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    const res = await authedFetch("/api/modules/backup/download");
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dastyar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">بکاپ امن و ربات گزارش</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            تمامی توکن‌ها و کلیدهای حساس قبل از ساخت فایل بکاپ به‌صورت خودکار مخفی می‌شوند.
          </p>
        </div>
        <span className="text-xs font-semibold text-slate-600">
          {botConfigured ? "ربات گزارش متصل" : "نیازمند BACKUP_BOT_TOKEN"}
        </span>
      </div>

      {settings && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
            />
            <span>ارسال دوره‌ای خودکار</span>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            بازه زمانی (ساعت)
            <input
              type="number"
              min={1}
              max={168}
              value={settings.intervalHours}
              onChange={(e) =>
                setSettings({ ...settings, intervalHours: Number(e.target.value) || 6 })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            شناسه چت/کانال گزارش
            <input
              type="text"
              value={settings.reportChatId}
              onChange={(e) => setSettings({ ...settings, reportChatId: e.target.value })}
              placeholder="مثال: 123456789"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          ذخیره زمان‌بندی
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSendNow()}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          ارسال بکاپ به ربات گزارش
        </button>
        <button
          type="button"
          onClick={() => void handleDownload()}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          دانلود فایل بکاپ امن (JSON)
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {message}
        </div>
      )}

      {settings?.history && settings.history.length > 0 && (
        <div className="space-y-1 border-t border-slate-100 pt-3">
          {settings.history.slice(0, 5).map((item) => (
            <div key={item.id} className="flex items-center justify-between text-xs text-slate-600">
              <span>{item.summary}</span>
              <span className="font-mono text-[11px] text-slate-400">{item.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
