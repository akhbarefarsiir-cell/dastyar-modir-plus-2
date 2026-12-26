/**
 * @file src/runtime/scheduler.ts
 * @summary ذخیره، محاسبه زمان‌بندی و پیشبرد صف کارهای زمان‌دار و تکرارشونده.
 * @description
 * از `src/telegramRuntime.ts` تفکیک شده است تا منطق خالص محاسبه موعد بعدی،
 * انتخاب کارهای سررسیدشده و ذخیره‌سازی اتمی فایل `scheduled-jobs.json`
 * به‌صورت مستقل و قابل تست نگهداری شود.
 */
import fs from "node:fs";
import path from "node:path";
import {
  computeNextRecurringRunMs,
  parseClockTime,
  type RepeatScheduleUnit,
  type ScheduleKind,
  type ScheduledPublishJobSummary,
} from "../shared/studio.js";

export interface ScheduledJobRecord extends ScheduledPublishJobSummary {
  telegramChatId?: number;
}

export interface ScheduleTimingInput {
  kind: ScheduleKind;
  delayMinutes?: number;
  runAt?: string;
  repeatIntervalMinutes?: number;
  repeatUnit?: RepeatScheduleUnit;
  repeatEvery?: number;
  scheduledTime?: string;
  scheduledWeekday?: number;
  timezoneOffsetMinutes?: number;
  nowMs?: number;
}

export interface ScheduleTimingResult {
  ok: boolean;
  error?: string;
  nextRunMs?: number;
  delayMinutes?: number;
  repeatIntervalMinutes?: number;
  repeatUnit?: RepeatScheduleUnit;
  repeatEvery?: number;
  scheduledTime?: string;
  scheduledWeekday?: number;
  timezoneOffsetMinutes?: number;
}

export function loadScheduledJobsFromFile(filePath: string): ScheduledJobRecord[] {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (j): j is ScheduledJobRecord =>
            Boolean(j) && typeof j.id === "string" && typeof j.nextRunAt === "string"
        );
      }
    }
  } catch (err) {
    console.warn(
      "[dastyar] Failed to load scheduled jobs:",
      err instanceof Error ? err.message : "error"
    );
  }
  return [];
}

export function saveScheduledJobsToFile(filePath: string, jobs: ScheduledJobRecord[]): boolean {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(jobs), "utf8");
    fs.renameSync(tmp, filePath);
    return true;
  } catch (err) {
    console.warn(
      "[dastyar] Failed to persist scheduled jobs:",
      err instanceof Error ? err.message : "error"
    );
    return false;
  }
}

export function computeScheduleTiming(input: ScheduleTimingInput): ScheduleTimingResult {
  const nowMs = input.nowMs ?? Date.now();
  let nextRunMs = nowMs + 60_000;
  let delayMinutes: number | undefined;
  let repeatIntervalMinutes: number | undefined;
  let repeatUnit: RepeatScheduleUnit | undefined;
  let repeatEvery: number | undefined;
  let scheduledTime: string | undefined;
  let scheduledWeekday: number | undefined;
  let timezoneOffsetMinutes: number | undefined;

  if (input.kind === "delay") {
    delayMinutes = Math.max(1, Math.min(43_200, Math.round(input.delayMinutes ?? 10)));
    nextRunMs = nowMs + delayMinutes * 60_000;
    return { ok: true, nextRunMs, delayMinutes };
  }

  if (input.kind === "once") {
    const parsed = input.runAt ? Date.parse(input.runAt) : NaN;
    if (!Number.isFinite(parsed) || parsed <= nowMs - 30_000) {
      return { ok: false, error: "زمان ارسال مشخص‌شده باید در آینده باشد." };
    }
    return { ok: true, nextRunMs: parsed };
  }

  repeatUnit =
    input.repeatUnit === "hours" ||
    input.repeatUnit === "days" ||
    input.repeatUnit === "weeks" ||
    input.repeatUnit === "daily_time" ||
    input.repeatUnit === "weekly_time" ||
    input.repeatUnit === "minutes"
      ? input.repeatUnit
      : "minutes";

  const fallbackInterval = Math.max(
    1,
    Math.min(525_600, Math.round(input.repeatIntervalMinutes ?? 60))
  );
  repeatEvery =
    typeof input.repeatEvery === "number" &&
    Number.isFinite(input.repeatEvery) &&
    input.repeatEvery >= 1
      ? Math.min(repeatUnit === "minutes" ? 43_200 : 365, Math.round(input.repeatEvery))
      : repeatUnit === "minutes"
        ? fallbackInterval
        : 1;

  if (repeatUnit === "minutes") {
    repeatIntervalMinutes = repeatEvery;
  } else if (repeatUnit === "hours") {
    repeatIntervalMinutes = repeatEvery * 60;
  } else if (repeatUnit === "days") {
    repeatIntervalMinutes = repeatEvery * 1440;
  } else if (repeatUnit === "weeks") {
    repeatIntervalMinutes = repeatEvery * 10_080;
  } else if (repeatUnit === "daily_time") {
    repeatIntervalMinutes = 1440;
  } else {
    repeatIntervalMinutes = 10_080;
  }

  const hasClockInput =
    typeof input.scheduledTime === "string" &&
    /^\d{1,2}:\d{1,2}$/.test(input.scheduledTime.trim());
  if (
    repeatUnit === "daily_time" ||
    repeatUnit === "weekly_time" ||
    ((repeatUnit === "days" || repeatUnit === "weeks") && hasClockInput)
  ) {
    const parsedClock = parseClockTime(input.scheduledTime || "09:00");
    scheduledTime = parsedClock
      ? `${String(parsedClock.hour).padStart(2, "0")}:${String(parsedClock.minute).padStart(2, "0")}`
      : "09:00";
  }

  if (repeatUnit === "weekly_time") {
    const wd = Number(input.scheduledWeekday);
    scheduledWeekday = Number.isInteger(wd) && wd >= 0 && wd <= 6 ? wd : 6;
  }

  timezoneOffsetMinutes =
    typeof input.timezoneOffsetMinutes === "number" &&
    Number.isFinite(input.timezoneOffsetMinutes) &&
    Math.abs(input.timezoneOffsetMinutes) <= 840
      ? Math.round(input.timezoneOffsetMinutes)
      : 210;

  if (
    repeatUnit === "minutes" &&
    typeof input.delayMinutes === "number" &&
    input.delayMinutes > 0
  ) {
    nextRunMs = nowMs + Math.min(43_200, Math.round(input.delayMinutes)) * 60_000;
  } else {
    nextRunMs = computeNextRecurringRunMs({
      repeatUnit,
      repeatEvery,
      repeatIntervalMinutes,
      scheduledTime,
      scheduledWeekday,
      timezoneOffsetMinutes,
      fromMs: nowMs,
    });
  }

  return {
    ok: true,
    nextRunMs,
    delayMinutes,
    repeatIntervalMinutes,
    repeatUnit,
    repeatEvery,
    scheduledTime,
    scheduledWeekday,
    timezoneOffsetMinutes,
  };
}

export function getDueScheduledJobs(
  jobs: ScheduledJobRecord[],
  nowMs = Date.now()
): ScheduledJobRecord[] {
  return jobs.filter(
    (j) =>
      !j.paused &&
      Number.isFinite(Date.parse(j.nextRunAt)) &&
      Date.parse(j.nextRunAt) <= nowMs
  );
}

export function advanceJobAfterRun(
  job: ScheduledJobRecord,
  okCount: number,
  totalTargets: number,
  nowMs = Date.now()
): void {
  job.lastRunAt = new Date(nowMs).toISOString();
  job.runCount += 1;
  job.lastStatus = `${okCount}/${totalTargets} کانال منتشر شد`;

  if (job.kind === "recurring" && (job.repeatIntervalMinutes || job.repeatUnit)) {
    if (job.maxRuns && job.runCount >= job.maxRuns) {
      job.paused = true;
      job.lastStatus += " (تکمیل شد)";
    } else {
      job.nextRunAt = new Date(
        computeNextRecurringRunMs({ ...job, fromMs: nowMs })
      ).toISOString();
    }
  } else {
    job.paused = true;
    job.lastStatus += " (اجرا شد)";
  }
}
