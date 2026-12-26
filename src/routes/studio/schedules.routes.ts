/**
 * @file src/routes/studio/schedules.routes.ts
 * @summary مسیرهای مدیریت صف ارسال زمان‌دار، تأخیری و تکرارشونده.
 * @description
 * از `src/routes/studio.ts` تفکیک شده است تا CRUD صف زمان‌بندی با بررسی مالکیت
 * کاربر به‌صورت مستقل و قابل نگهداری باشد؛ بدون تغییر هیچ مسیر API.
 */
import { Router, type Response } from "express";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import {
  safeExternalUrl,
  type RepeatScheduleUnit,
  type ScheduleKind,
} from "../../shared/studio.js";
import {
  createScheduledJob,
  deleteScheduledJob,
  getScheduledJobById,
  isStoredMediaPath,
  listScheduledJobs,
  runScheduledJobNow,
  toggleScheduledJob,
} from "../../telegramRuntime.js";

export const schedulesSubRouter = Router();

const VALID_SCHEDULE_KINDS = new Set<ScheduleKind>(["delay", "once", "recurring"]);

// Delayed, scheduled & recurring publish job queue
schedulesSubRouter.get("/scheduler/jobs", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const jobs = listScheduledJobs({
    ownerUid: req.firebaseUser!.uid,
    isAdmin: req.firebaseUser!.isAdmin,
  });
  res.json({ ok: true, jobs });
});

schedulesSubRouter.post("/scheduler/jobs", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const kindRaw = req.body?.kind;
  const kind: ScheduleKind = VALID_SCHEDULE_KINDS.has(kindRaw) ? kindRaw : "delay";
  const channelIds = Array.isArray(req.body?.channelIds)
    ? req.body.channelIds.filter((id: unknown): id is string => typeof id === "string").slice(0, 25)
    : [];
  const rawText = typeof req.body?.rawText === "string" ? req.body.rawText : "";
  const mediaTypeRaw = req.body?.mediaType;
  const mediaType =
    mediaTypeRaw === "photo" || mediaTypeRaw === "video" || mediaTypeRaw === "document"
      ? mediaTypeRaw
      : undefined;
  const mediaUrl = typeof req.body?.mediaUrl === "string" ? req.body.mediaUrl.trim() : undefined;
  if (mediaUrl) {
    const validDataUrl = /^data:(image\/(png|jpeg|jpg|webp|gif)|video\/(mp4|quicktime));base64,[A-Za-z0-9+/=]+$/i.test(
      mediaUrl
    );
    if (!validDataUrl && safeExternalUrl(mediaUrl) === null && !isStoredMediaPath(mediaUrl)) {
      res.status(422).json({ ok: false, error: "نشانی یا فرمت فایل رسانه معتبر نیست." });
      return;
    }
  }

  const delayNum = Number(req.body?.delayMinutes);
  const repeatNum = Number(req.body?.repeatIntervalMinutes);
  const repeatEveryNum = Number(req.body?.repeatEvery);
  const weekdayNum = Number(req.body?.scheduledWeekday);
  const tzOffsetNum = Number(req.body?.timezoneOffsetMinutes);
  const maxRunsNum = Number(req.body?.maxRuns);

  const rawRepeatUnit = req.body?.repeatUnit;
  const repeatUnit: RepeatScheduleUnit | undefined =
    rawRepeatUnit === "minutes" ||
    rawRepeatUnit === "hours" ||
    rawRepeatUnit === "days" ||
    rawRepeatUnit === "weeks" ||
    rawRepeatUnit === "daily_time" ||
    rawRepeatUnit === "weekly_time"
      ? rawRepeatUnit
      : undefined;

  const created = createScheduledJob({
    workspaceId: typeof req.body?.workspaceId === "string" ? req.body.workspaceId.trim().slice(0, 64) : "default",
    ownerUid: req.firebaseUser!.uid,
    channelIds,
    rawText,
    mediaType,
    mediaUrl,
    boldFirstLine: typeof req.body?.boldFirstLine === "boolean" ? req.body.boldFirstLine : undefined,
    kind,
    delayMinutes: Number.isFinite(delayNum) ? delayNum : undefined,
    runAt: typeof req.body?.runAt === "string" ? req.body.runAt : undefined,
    repeatIntervalMinutes: Number.isFinite(repeatNum) ? repeatNum : undefined,
    repeatUnit,
    repeatEvery: Number.isFinite(repeatEveryNum) ? repeatEveryNum : undefined,
    scheduledTime: typeof req.body?.scheduledTime === "string" ? req.body.scheduledTime.trim().slice(0, 8) : undefined,
    scheduledWeekday: Number.isFinite(weekdayNum) ? weekdayNum : undefined,
    timezoneOffsetMinutes: Number.isFinite(tzOffsetNum) ? tzOffsetNum : undefined,
    maxRuns: Number.isFinite(maxRunsNum) && maxRunsNum > 0 ? maxRunsNum : null,
  });

  if (!created.ok || !created.job) {
    res.status(422).json({ ok: false, error: created.error || "ثبت زمان‌بندی ناموفق بود." });
    return;
  }

  res.status(201).json({ ok: true, job: created.job });
});

schedulesSubRouter.patch("/scheduler/jobs/:id", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const id = String(req.params.id || "").trim();
  const existing = getScheduledJobById(id);
  if (!existing) {
    res.status(404).json({ ok: false, error: "کار زمان‌بندی‌شده یافت نشد." });
    return;
  }
  if (!req.firebaseUser!.isAdmin && existing.ownerUid !== req.firebaseUser!.uid) {
    res.status(403).json({ ok: false, error: "شما مجاز به تغییر این کار زمان‌بندی‌شده نیستید." });
    return;
  }
  const paused = typeof req.body?.paused === "boolean" ? req.body.paused : undefined;
  const updated = toggleScheduledJob(id, paused);
  res.json({ ok: true, job: updated });
});

schedulesSubRouter.post("/scheduler/jobs/:id/run", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const id = String(req.params.id || "").trim();
  const existing = getScheduledJobById(id);
  if (!existing) {
    res.status(404).json({ ok: false, error: "کار زمان‌بندی‌شده یافت نشد." });
    return;
  }
  if (!req.firebaseUser!.isAdmin && existing.ownerUid !== req.firebaseUser!.uid) {
    res.status(403).json({ ok: false, error: "شما مجاز به اجرای این کار زمان‌بندی‌شده نیستید." });
    return;
  }
  const updated = await runScheduledJobNow(id);
  res.json({ ok: true, job: updated });
});

schedulesSubRouter.delete("/scheduler/jobs/:id", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
  const id = String(req.params.id || "").trim();
  const existing = getScheduledJobById(id);
  if (!existing) {
    res.status(404).json({ ok: false, error: "کار زمان‌بندی‌شده یافت نشد." });
    return;
  }
  if (!req.firebaseUser!.isAdmin && existing.ownerUid !== req.firebaseUser!.uid) {
    res.status(403).json({ ok: false, error: "شما مجاز به حذف این کار زمان‌بندی‌شده نیستید." });
    return;
  }
  deleteScheduledJob(id);
  res.json({ ok: true });
});
