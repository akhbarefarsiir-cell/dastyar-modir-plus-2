/**
 * @file src/modules/contentTools/contentTools.routes.ts
 * @summary مسیرهای API ابزارهای تولید محتوا و استوری (`contentToolsModule`).
 * @description
 * قالب‌بندی ۴حالته اخبار اختصاصی، دریافت تاریخ صبحگاهی هجری قمری و تولید کارت استوری
 * SVG را زیر مسیر `/api/modules/content-tools` ارائه می‌دهد.
 */
import { Router, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import { formatExclusiveContent, type ExclusiveMode } from "./exclusiveContent.js";
import { buildMorningDateBlock } from "./hijriCalendar.js";
import { renderStorySvg, type StoryTemplateKind, type StoryThemePreset } from "./storyTemplate.js";

function createRouter() {
  const router = Router();

  router.post("/exclusive-format", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const modeRaw = String(req.body?.mode || "with_link");
    const mode: ExclusiveMode = ["short_news", "no_link", "with_link", "newspaper"].includes(modeRaw)
      ? (modeRaw as ExclusiveMode)
      : "with_link";
    const rawText = typeof req.body?.rawText === "string" ? req.body.rawText.slice(0, 4096) : "";
    if (!rawText.trim()) {
      res.status(400).json({ ok: false, error: "متن ورودی خالی است." });
      return;
    }
    const result = formatExclusiveContent({
      mode,
      rawText,
      sourceLabel: typeof req.body?.sourceLabel === "string" ? req.body.sourceLabel : undefined,
      signature: typeof req.body?.signature === "string" ? req.body.signature : undefined,
    });
    res.json({ ok: true, ...result });
  });

  router.get("/morning-date", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const offsetRaw = Number.parseInt(String(req.query.hijriOffset ?? "0"), 10);
    const offset = Number.isFinite(offsetRaw) ? Math.min(3, Math.max(-3, offsetRaw)) : 0;
    res.json({ ok: true, ...buildMorningDateBlock(new Date(), offset) });
  });

  router.post("/story-svg", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const templateRaw = String(req.body?.template || "single_news");
    const template: StoryTemplateKind = [
      "single_news",
      "five_news",
      "video_cover",
      "multi_slide",
    ].includes(templateRaw)
      ? (templateRaw as StoryTemplateKind)
      : "single_news";

    const themeRaw = String(req.body?.theme || "navy");
    const theme: StoryThemePreset = ["navy", "slate", "emerald", "crimson"].includes(themeRaw)
      ? (themeRaw as StoryThemePreset)
      : "navy";

    const items = Array.isArray(req.body?.items)
      ? req.body.items.filter((x: unknown): x is string => typeof x === "string").slice(0, 5)
      : [];

    const svg = renderStorySvg({
      template,
      theme,
      brandName: String(req.body?.brandName || "دستیار مدیر پلاس"),
      headline: String(req.body?.headline || ""),
      items,
      footerHandle: String(req.body?.footerHandle || ""),
    });
    res.json({ ok: true, svg });
  });

  return router;
}

export const contentToolsModule: PlatformModule = {
  id: "contentTools",
  label: "ابزارهای محتوای اختصاصی و استوری",
  description: "قالب‌بندی ۴حالته اخبار اختصاصی، تاریخ هجری قمری صبحگاهی و تولید کارت استوری SVG.",
  basePath: "/api/modules/content-tools",
  createRouter,
  health: () => ({ id: "contentTools", label: "Content Tools", status: "ok", detail: "فعال" }),
};
