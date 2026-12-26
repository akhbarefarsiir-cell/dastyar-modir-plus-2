/**
 * @file src/modules/backup/backup.service.ts
 * @summary سرویس تولید بکاپ امن، زمان‌بندی دوره‌ای و ارسال به ربات گزارش تلگرام.
 * @description
 * پیش از تولید فایل بکاپ JSON، همه توکن‌ها و کلیدهای حساس را مخفی می‌کند تا خروج
 * تصادفی اطلاعات محرمانه رخ ندهد؛ همچنین تاریخچه بکاپ‌ها و زمان‌بند خودکار را نگه می‌دارد.
 */
import { settings } from "../../config.js";
import { exportSanitizedSnapshot, readNamespace, writeNamespace } from "../../core/persistence.js";

export interface BackupSettings {
  enabled: boolean;
  intervalHours: number;
  reportChatId: string;
  lastBackupAt: string | null;
  lastBackupReason: string;
  lastStatus: "OK" | "SKIPPED" | "ERROR" | "NEVER";
  lastSummary: string;
  history: Array<{
    id: string;
    at: string;
    reason: string;
    status: "OK" | "SKIPPED" | "ERROR";
    sizeBytes: number;
    summary: string;
  }>;
}

const NAMESPACE = "backup_notifier";
let backupTimer: NodeJS.Timeout | null = null;

function defaultBackupSettings(): BackupSettings {
  const intervalRaw = Number.parseInt(process.env.BACKUP_BOT_INTERVAL_HOURS || "6", 10);
  const intervalHours = Number.isFinite(intervalRaw) && intervalRaw >= 1 && intervalRaw <= 168 ? intervalRaw : 6;
  return {
    enabled: Boolean((process.env.BACKUP_BOT_TOKEN || "").trim()),
    intervalHours,
    reportChatId: (process.env.BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID || "").trim(),
    lastBackupAt: null,
    lastBackupReason: "",
    lastStatus: "NEVER",
    lastSummary: "",
    history: [],
  };
}

export function getBackupSettings(): BackupSettings {
  return { ...defaultBackupSettings(), ...readNamespace<Partial<BackupSettings>>(NAMESPACE, {}) };
}

export function updateBackupSettings(patch: {
  enabled?: boolean;
  intervalHours?: number;
  reportChatId?: string;
}): BackupSettings {
  const current = getBackupSettings();
  const next: BackupSettings = {
    ...current,
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : current.enabled,
    intervalHours:
      typeof patch.intervalHours === "number" && Number.isFinite(patch.intervalHours)
        ? Math.min(168, Math.max(1, Math.round(patch.intervalHours)))
        : current.intervalHours,
    reportChatId:
      typeof patch.reportChatId === "string"
        ? patch.reportChatId.trim().slice(0, 32)
        : current.reportChatId,
  };
  writeNamespace(NAMESPACE, next, true);
  restartBackupScheduler();
  return next;
}

export function isBackupBotConfigured(): boolean {
  return (process.env.BACKUP_BOT_TOKEN || settings.telegramBotToken || "").trim().length > 0;
}

export function buildRedactedBackupPayload(reason = "manual") {
  const snapshot = exportSanitizedSnapshot();
  const payload = {
    app: "dastyar-modir-plus",
    exportedAt: new Date().toISOString(),
    reason,
    redactedSecrets: true,
    namespaces: Object.keys(snapshot),
    data: snapshot,
  };
  const json = JSON.stringify(payload, null, 2);
  return {
    filename: `dastyar-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
    json,
    sizeBytes: Buffer.byteLength(json, "utf8"),
    namespaceCount: payload.namespaces.length,
  };
}

export async function dispatchBackupToReportBot(reason = "manual"): Promise<{
  ok: boolean;
  summary: string;
  sizeBytes: number;
  filename: string;
}> {
  const current = getBackupSettings();
  const artifact = buildRedactedBackupPayload(reason);
  const botToken = (process.env.BACKUP_BOT_TOKEN || settings.telegramBotToken || "").trim();
  const chatId = current.reportChatId || String(settings.bootstrapSuperAdminTelegramId ?? "").trim();

  const recordHistory = (status: "OK" | "SKIPPED" | "ERROR", summary: string) => {
    const next: BackupSettings = {
      ...current,
      lastBackupAt: new Date().toISOString(),
      lastBackupReason: reason,
      lastStatus: status,
      lastSummary: summary,
      history: [
        {
          id: `bkp_${Date.now()}`,
          at: new Date().toISOString(),
          reason,
          status,
          sizeBytes: artifact.sizeBytes,
          summary,
        },
        ...current.history,
      ].slice(0, 30),
    };
    writeNamespace(NAMESPACE, next, true);
  };

  if (!botToken || !chatId) {
    const summary = "بکاپ امن ساخته شد؛ برای ارسال خودکار به تلگرام، BACKUP_BOT_TOKEN و شناسه چت گزارش را تنظیم کنید.";
    recordHistory("SKIPPED", summary);
    return { ok: true, summary, sizeBytes: artifact.sizeBytes, filename: artifact.filename };
  }

  try {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append(
      "caption",
      `🗄 بکاپ خودکار دستیار مدیر پلاس\nدلیل: ${reason}\nتعداد بخش‌ها: ${artifact.namespaceCount}\nحجم: ${Math.max(1, Math.round(artifact.sizeBytes / 1024))} KB\n(کلیدها و توکن‌ها مخفی شده‌اند)`
    );
    form.append(
      "document",
      new Blob([artifact.json], { type: "application/json" }),
      artifact.filename
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(
      `${settings.telegramApiBaseUrl}/bot${encodeURIComponent(botToken)}/sendDocument`,
      { method: "POST", body: form, signal: controller.signal }
    );
    clearTimeout(timer);

    if (!res.ok) {
      const summary = `ارسال بکاپ به ربات گزارش ناموفق بود (کد ${res.status}).`;
      recordHistory("ERROR", summary);
      return { ok: false, summary, sizeBytes: artifact.sizeBytes, filename: artifact.filename };
    }

    const summary = `بکاپ امن با موفقیت به ربات گزارش ارسال شد (${artifact.filename}).`;
    recordHistory("OK", summary);
    return { ok: true, summary, sizeBytes: artifact.sizeBytes, filename: artifact.filename };
  } catch {
    const summary = "خطای ارتباط هنگام ارسال بکاپ به ربات گزارش.";
    recordHistory("ERROR", summary);
    return { ok: false, summary, sizeBytes: artifact.sizeBytes, filename: artifact.filename };
  }
}

export function startBackupScheduler(): void {
  stopBackupScheduler();
  const cfg = getBackupSettings();
  if (!cfg.enabled) return;
  const intervalMs = cfg.intervalHours * 60 * 60 * 1000;
  backupTimer = setInterval(() => {
    void dispatchBackupToReportBot("scheduled");
  }, intervalMs);
  backupTimer.unref?.();
}

export function restartBackupScheduler(): void {
  startBackupScheduler();
}

export function stopBackupScheduler(): void {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
}
