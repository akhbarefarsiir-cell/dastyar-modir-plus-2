/**
 * @file src/routes/studio/runtimeConfig.routes.ts
 * @summary مسیرهای همگام‌سازی تنظیمات زنده ربات، اتصالات تاپیک، رویدادها، گزارش‌ها و پیش‌نمایش قالب‌بندی.
 * @description
 * از `src/routes/studio.ts` تفکیک شده است تا مدیریت وضعیت زنده و پیش‌نمایش مستقل بماند؛
 * بدون تغییر هیچ مسیر API (متصل با `studioRouter.use(runtimeConfigSubRouter)`).
 */
import { Router, type Request, type Response } from "express";
import { settings } from "../../config.js";
import {
  requireFirebaseAdmin,
  requireFirebaseAuth,
  type FirebaseAuthRequest,
} from "../../firebaseAuth.js";
import {
  formatCaption,
  type ExtendedMessengerKey,
  type StudioConfig,
  type TopicRoutingMode,
} from "../../shared/studio.js";
import {
  getForumTopicBindings,
  getRuntimeConfig,
  getRuntimeEvents,
  getRuntimeReportSummary,
  resetRuntimeConfig,
  setDefaultRoutingMode,
  setRuntimeConfig,
  syncTelegramBotCommands,
  updateForumTopicBindings,
  type ReportRangeKey,
} from "../../telegramRuntime.js";

export const runtimeConfigSubRouter = Router();

const VALID_EXTENDED_MESSENGERS = new Set<ExtendedMessengerKey>([
  "telegram",
  "rubika",
  "bale",
  "eitaa",
  "soroush",
  "igap",
  "instagram",
  "youtube",
  "aparat",
  "tiktok",
  "twitter",
  "virasty",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Sync active live bot webhook config snapshot from the verified admin dashboard
runtimeConfigSubRouter.post(
  "/bot-runtime/sync",
  requireFirebaseAdmin,
  async (req: FirebaseAuthRequest, res: Response) => {
    const body = req.body;
    if (
      !isPlainObject(body) ||
      typeof body.botName !== "string" ||
      !Array.isArray(body.channels) ||
      !isPlainObject(body.screens) ||
      !isPlainObject(body.modules)
    ) {
      res.status(422).json({ ok: false, error: "ساختار تنظیمات معتبر نیست." });
      return;
    }
    if (body.channels.length > 50) {
      res.status(422).json({ ok: false, error: "تعداد کانال‌ها بیش از حد مجاز است." });
      return;
    }
    setRuntimeConfig(body as unknown as StudioConfig, {
      replaceForumBindings: body.replaceForumBindings === true,
    });
    const commandsSynced = settings.telegramBotToken
      ? await syncTelegramBotCommands().catch(() => false)
      : false;
    res.json({
      ok: true,
      commandsSynced,
      syncedAt: new Date().toISOString(),
      topicForumBindings: getForumTopicBindings(),
    });
  }
);

runtimeConfigSubRouter.get(
  "/bot-runtime/forum-bindings",
  requireFirebaseAuth,
  (_req: FirebaseAuthRequest, res: Response) => {
    res.json({ ok: true, bindings: getForumTopicBindings() });
  }
);

runtimeConfigSubRouter.put(
  "/bot-runtime/forum-bindings",
  requireFirebaseAdmin,
  (req: FirebaseAuthRequest, res: Response) => {
    if (!Array.isArray(req.body?.bindings) || req.body.bindings.length > 80) {
      res.status(422).json({ ok: false, error: "لیست اتصالات تاپیک معتبر نیست (حداکثر ۸۰ مورد)." });
      return;
    }
    const saved = updateForumTopicBindings(req.body.bindings);
    res.json({ ok: true, bindings: saved });
  }
);

runtimeConfigSubRouter.post(
  "/bot-runtime/routing-mode",
  requireFirebaseAdmin,
  (req: FirebaseAuthRequest, res: Response) => {
    const rawMode = req.body?.mode;
    if (rawMode !== "auto" && rawMode !== "ask" && rawMode !== "defaults" && rawMode !== "group") {
      res.status(422).json({ ok: false, error: "حالت هدایت پیام معتبر نیست." });
      return;
    }
    const saved = setDefaultRoutingMode(rawMode as TopicRoutingMode);
    res.json({ ok: true, mode: saved });
  }
);

runtimeConfigSubRouter.post(
  "/bot-runtime/reset",
  requireFirebaseAdmin,
  (_req: FirebaseAuthRequest, res: Response) => {
    res.json({ ok: true, config: resetRuntimeConfig() });
  }
);

runtimeConfigSubRouter.get(
  "/bot-runtime/events",
  requireFirebaseAdmin,
  (_req: FirebaseAuthRequest, res: Response) => {
    res.json({ ok: true, events: getRuntimeEvents() });
  }
);

runtimeConfigSubRouter.get(
  "/bot-runtime/reports",
  requireFirebaseAuth,
  (req: FirebaseAuthRequest, res: Response) => {
    const raw = typeof req.query.range === "string" ? req.query.range : "7d";
    const range: ReportRangeKey =
      raw === "today" || raw === "7d" || raw === "30d" || raw === "all" ? raw : "7d";
    res.json({ ok: true, summary: getRuntimeReportSummary(range) });
  }
);

runtimeConfigSubRouter.post("/preview/format", (req: Request, res: Response) => {
  const rawText = typeof req.body?.rawText === "string" ? req.body.rawText.slice(0, 8000) : "";
  const channelId = typeof req.body?.channelId === "string" ? req.body.channelId : "";
  const messengerRaw = req.body?.messenger;
  const messenger: ExtendedMessengerKey = VALID_EXTENDED_MESSENGERS.has(messengerRaw)
    ? messengerRaw
    : "telegram";
  const hasMedia = Boolean(req.body?.hasMedia);
  const boldFirstLine =
    typeof req.body?.boldFirstLine === "boolean" ? req.body.boldFirstLine : undefined;

  const runtime = getRuntimeConfig();
  const channel = runtime.channels.find((c) => c.id === channelId) ?? runtime.channels[0];
  if (!channel) {
    res.status(404).json({ error: "هیچ کانالی تعریف نشده است." });
    return;
  }

  res.json(
    formatCaption({
      rawText,
      channel,
      defaultChannelSignature: runtime.defaultChannelSignature,
      messenger,
      hasMedia,
      boldFirstLine,
    })
  );
});
