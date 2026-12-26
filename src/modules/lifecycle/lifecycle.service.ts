/**
 * @file src/modules/lifecycle/lifecycle.service.ts
 * @summary ارسال پیام خودکار روشن/خاموش‌شدن سرور به مدیر کل در تلگرام.
 * @description
 * هنگام استارت، ری‌استارت یا خاموشی سرور، وضعیت زنده تمام ماژول‌های ثبت‌شده را
 * از رجیستری خوانده و در صورت تنظیم توکن و شناسه تلگرام مدیر گزارش می‌دهد.
 */
import { settings } from "../../config.js";
import { listModuleHealth } from "../../core/moduleRegistry.js";

export type LifecycleEvent = "startup" | "shutdown" | "restart";

export async function notifyLifecycleEvent(event: LifecycleEvent): Promise<boolean> {
  const token = (process.env.BACKUP_BOT_TOKEN || settings.telegramBotToken || "").trim();
  const adminChatId = settings.bootstrapSuperAdminTelegramId;
  if (!token || adminChatId === null) {
    return false;
  }

  const healthLines = listModuleHealth()
    .map((m) => `• ${m.label}: ${m.status === "ok" ? "✅" : m.status === "unconfigured" ? "⚪️" : "⚠️"} ${m.detail || ""}`)
    .join("\n");

  const header =
    event === "startup"
      ? "✅ دستیار مدیر پلاس روشن شد."
      : event === "restart"
        ? "🔄 دستیار مدیر پلاس راه‌اندازی مجدد شد."
        : "⏹ دستیار مدیر پلاس خاموش شد.";

  const text = `${header}\nزمان: ${new Date().toLocaleString("fa-IR")}\n\n${healthLines}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    const res = await fetch(
      `${settings.telegramApiBaseUrl}/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: adminChatId, text }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}
