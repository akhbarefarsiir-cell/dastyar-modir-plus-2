/**
 * @file src/client/modules/ContentToolsCard.tsx
 * @summary کارت رابط کاربری قالب‌بندی اخبار اختصاصی، تاریخ هجری و استوری خبری SVG.
 * @description
 * در کنار ابزارهای ارسال داخل تب «انتشار» نمایش داده می‌شود تا تولید و آماده‌سازی
 * محتوای اختصاصی و استوری بدون نیاز به هوش مصنوعی در همان صفحه انجام شود.
 */
import React, { useEffect, useState } from "react";
import { authedFetch } from "../firebase";

type ExclusiveMode = "short_news" | "no_link" | "with_link" | "newspaper";
type StoryTemplate = "single_news" | "five_news" | "video_cover" | "multi_slide";
type StoryTheme = "navy" | "slate" | "emerald" | "crimson";

export const ContentToolsCard: React.FC<{
  workspaceName: string;
  defaultSignature: string;
}> = ({ workspaceName, defaultSignature }) => {
  const [rawText, setRawText] = useState("");
  const [mode, setMode] = useState<ExclusiveMode>("with_link");
  const [formatted, setFormatted] = useState("");
  const [morningLine, setMorningLine] = useState("");

  const [headline, setHeadline] = useState("");
  const [itemsText, setItemsText] = useState("");
  const [template, setTemplate] = useState<StoryTemplate>("single_news");
  const [theme, setTheme] = useState<StoryTheme>("navy");
  const [svgDataUrl, setSvgDataUrl] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await authedFetch("/api/modules/content-tools/morning-date");
      if (res.ok) {
        const data = (await res.json()) as { headerLine?: string };
        if (data.headerLine) setMorningLine(data.headerLine);
      }
    })();
  }, []);

  const handleFormat = async () => {
    const res = await authedFetch("/api/modules/content-tools/exclusive-format", {
      method: "POST",
      body: JSON.stringify({ mode, rawText, signature: defaultSignature }),
    });
    if (res.ok) {
      const data = (await res.json()) as { formattedText?: string };
      setFormatted(data.formattedText || "");
    }
  };

  const handleGenerateStory = async () => {
    const items = itemsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 5);
    const res = await authedFetch("/api/modules/content-tools/story-svg", {
      method: "POST",
      body: JSON.stringify({
        template,
        theme,
        brandName: workspaceName || "دستیار مدیر پلاس",
        headline: headline || rawText.split(/\r?\n/)[0] || "تیتر خبر",
        items,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { svg?: string };
      if (data.svg) {
        setSvgDataUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.svg)}`);
      }
    }
  };

  const handleDownloadStory = () => {
    if (!svgDataUrl) return;
    const a = document.createElement("a");
    a.href = svgDataUrl;
    a.download = `story-${template}-${Date.now()}.svg`;
    a.click();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              قالب‌بندی محتوای اختصاصی (۴ حالت) + تاریخ صبحگاهی هجری
            </h2>
            {morningLine && <p className="mt-1 text-xs text-slate-500">{morningLine}</p>}
          </div>
          {morningLine && (
            <button
              type="button"
              onClick={() => setRawText((prev) => `${morningLine}\n\n${prev}`.trim())}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              درج سرخط تاریخ صبحگاهی
            </button>
          )}
        </div>

        <textarea
          rows={4}
          placeholder="متن خبر را وارد کنید (خط اول تیتر است؛ لینک‌ها به‌صورت خودکار استخراج می‌شوند)..."
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          className="w-full rounded-lg border border-slate-300 p-3 text-xs text-slate-900"
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as ExclusiveMode)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="short_news">اخبار کوتاه</option>
            <option value="no_link">بدون لینک</option>
            <option value="with_link">با لینک منبع</option>
            <option value="newspaper">قالب روزنامه</option>
          </select>
          <button
            type="button"
            disabled={!rawText.trim()}
            onClick={() => void handleFormat()}
            className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            قالب‌بندی متن
          </button>
        </div>

        {formatted && (
          <textarea
            readOnly
            rows={5}
            value={formatted}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800"
          />
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">تولید کارت استوری خبری (بدون نیاز به AI)</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            قالب‌های تک‌خبر، ۵ خبر مهم، کاور ویدیو و چنداسلایدی با خروجی باکیفیت و آماده انتشار.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <input
              type="text"
              placeholder="تیتر اصلی استوری"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            {template === "five_news" && (
              <textarea
                rows={4}
                placeholder="هر خبر در یک خط (حداکثر ۵ خط)"
                value={itemsText}
                onChange={(e) => setItemsText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-3 text-xs"
              />
            )}
            <div className="flex flex-wrap gap-2">
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as StoryTemplate)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="single_news">تک‌خبر</option>
                <option value="five_news">خلاصه ۵ خبر</option>
                <option value="video_cover">کاور ویدیو</option>
                <option value="multi_slide">چنداسلایدی</option>
              </select>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as StoryTheme)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="navy">سرمه‌ای</option>
                <option value="slate">خاکستری تیره</option>
                <option value="emerald">زمردی</option>
                <option value="crimson">زرشکی</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleGenerateStory()}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
              >
                ساخت پیش‌نمایش استوری
              </button>
              {svgDataUrl && (
                <button
                  type="button"
                  onClick={handleDownloadStory}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  دانلود فایل استوری
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-4">
            {svgDataUrl ? (
              <img
                src={svgDataUrl}
                alt="پیش‌نمایش استوری خبری"
                className="max-h-96 rounded-lg shadow-sm"
              />
            ) : (
              <span className="text-xs text-slate-400">پیش‌نمایش استوری اینجا نمایش داده می‌شود.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
