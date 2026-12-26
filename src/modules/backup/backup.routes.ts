/**
 * @file src/modules/backup/backup.routes.ts
 * @summary مسیرهای API ویژه مدیر پلتفرم برای بکاپ و گزارش خودکار (`backupModule`).
 * @description
 * همه مسیرها فقط برای مدیر کل (`requireFirebaseAdmin`) باز هستند و شامل مشاهده وضعیت،
 * تنظیم زمان‌بندی دوره‌ای، دانلود بکاپ امن و ارسال فوری به ربات گزارش است.
 */
import { Router, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAdmin, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import {
  buildRedactedBackupPayload,
  dispatchBackupToReportBot,
  getBackupSettings,
  isBackupBotConfigured,
  startBackupScheduler,
  stopBackupScheduler,
  updateBackupSettings,
} from "./backup.service.js";

function createRouter() {
  const router = Router();

  router.get("/status", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
    res.json({
      ok: true,
      botConfigured: isBackupBotConfigured(),
      settings: getBackupSettings(),
    });
  });

  router.post("/settings", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
    const next = updateBackupSettings({
      enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined,
      intervalHours:
        req.body?.intervalHours !== undefined ? Number(req.body.intervalHours) : undefined,
      reportChatId:
        typeof req.body?.reportChatId === "string" ? req.body.reportChatId : undefined,
    });
    res.json({ ok: true, settings: next });
  });

  router.get("/download", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
    const artifact = buildRedactedBackupPayload("download");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${artifact.filename}"`);
    res.send(artifact.json);
  });

  router.post("/send-now", requireFirebaseAdmin, async (req: FirebaseAuthRequest, res: Response) => {
    const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 40) : "manual";
    const result = await dispatchBackupToReportBot(reason);
    res.status(result.ok ? 200 : 502).json(result);
  });

  return router;
}

export const backupModule: PlatformModule = {
  id: "backup",
  label: "بکاپ و گزارش خودکار",
  description: "ساخت بکاپ امن (با مخفی‌سازی کلیدها و توکن‌ها)، زمان‌بندی دوره‌ای و ارسال به ربات گزارش.",
  basePath: "/api/modules/backup",
  createRouter,
  init: () => startBackupScheduler(),
  shutdown: () => stopBackupScheduler(),
  health: () => {
    const cfg = getBackupSettings();
    return {
      id: "backup",
      label: "Backup Bot",
      status: isBackupBotConfigured() ? "ok" : "unconfigured",
      detail: cfg.enabled ? `هر ${cfg.intervalHours} ساعت` : "دستی",
    };
  },
};
