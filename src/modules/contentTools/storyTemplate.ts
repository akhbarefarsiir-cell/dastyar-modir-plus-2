/**
 * @file src/modules/contentTools/storyTemplate.ts
 * @summary مولد کارت استوری خبری SVG (بدون نیاز به هوش مصنوعی و بدون وابستگی سنگین).
 * @description
 * قالب‌های تک‌خبر، خلاصه ۵ خبر، کاور ویدیو و چنداسلایدی را در ابعاد ۱۰۸۰×۱۹۲۰ تولید
 * می‌کند و تمام متن‌ها را برای امنیت کامل XML-Escape می‌نماید.
 */
export type StoryTemplateKind = "single_news" | "five_news" | "video_cover" | "multi_slide";
export type StoryThemePreset = "navy" | "slate" | "emerald" | "crimson";

const THEME_MAP: Record<StoryThemePreset, { bg1: string; bg2: string; accent: string; text: string }> = {
  navy: { bg1: "#0f172a", bg2: "#1e3a8a", accent: "#38bdf8", text: "#f8fafc" },
  slate: { bg1: "#18181b", bg2: "#334155", accent: "#fbbf24", text: "#f8fafc" },
  emerald: { bg1: "#064e3b", bg2: "#0f766e", accent: "#6ee7b7", text: "#f0fdf4" },
  crimson: { bg1: "#450a0a", bg2: "#881337", accent: "#fda4af", text: "#fff1f2" },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxChars = 30, maxLines = 4): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    } else {
      current = candidate;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

export interface StoryRenderInput {
  template: StoryTemplateKind;
  theme: StoryThemePreset;
  brandName: string;
  headline: string;
  items?: string[];
  footerHandle?: string;
}

export function renderStorySvg(input: StoryRenderInput): string {
  const theme = THEME_MAP[input.theme] || THEME_MAP.navy;
  const brand = escapeXml((input.brandName || "دستیار مدیر پلاس").slice(0, 50));
  const handle = escapeXml((input.footerHandle || "").slice(0, 40));
  const headlineLines = wrapText(input.headline || "تیتر خبر را وارد کنید", 28, 4).map(escapeXml);
  const badge =
    input.template === "five_news"
      ? "خلاصه ۵ خبر مهم"
      : input.template === "video_cover"
        ? "کاور ویدیو"
        : input.template === "multi_slide"
          ? "اسلاید ۱"
          : "خبر ویژه";

  const bodyLines =
    input.template === "five_news"
      ? (input.items ?? []).slice(0, 5).map((it, idx) => `${idx + 1}. ${it.trim().slice(0, 65)}`)
      : [];

  const headlineSvg = headlineLines
    .map(
      (line, idx) =>
        `<text x="980" y="${470 + idx * 92}" font-family="Vazirmatn, Tahoma, sans-serif" font-size="60" font-weight="800" fill="${theme.text}" text-anchor="end" direction="rtl">${line}</text>`
    )
    .join("\n  ");

  const listSvg = bodyLines
    .map(
      (item, idx) =>
        `<text x="980" y="${880 + idx * 120}" font-family="Vazirmatn, Tahoma, sans-serif" font-size="38" font-weight="600" fill="${theme.text}" opacity="0.92" text-anchor="end" direction="rtl">${escapeXml(item)}</text>`
    )
    .join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme.bg1}" />
      <stop offset="100%" stop-color="${theme.bg2}" />
    </linearGradient>
  </defs>
  <rect width="1080" height="1920" fill="url(#bg)" />
  <rect x="70" y="90" width="940" height="1740" rx="48" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-opacity="0.16" stroke-width="2" />
  <rect x="700" y="180" width="280" height="68" rx="34" fill="${theme.accent}" fill-opacity="0.22" />
  <text x="840" y="226" font-family="Vazirmatn, Tahoma, sans-serif" font-size="30" font-weight="700" fill="${theme.accent}" text-anchor="middle">${escapeXml(badge)}</text>
  <text x="120" y="226" font-family="Vazirmatn, Tahoma, sans-serif" font-size="32" font-weight="700" fill="${theme.text}" opacity="0.88" text-anchor="start">${brand}</text>
  <line x1="120" y1="300" x2="980" y2="300" stroke="${theme.accent}" stroke-opacity="0.5" stroke-width="3" />
  ${headlineSvg}
  ${listSvg}
  <line x1="120" y1="1680" x2="980" y2="1680" stroke="#ffffff" stroke-opacity="0.2" stroke-width="2" />
  <text x="540" y="1755" font-family="Vazirmatn, Tahoma, sans-serif" font-size="34" font-weight="600" fill="${theme.accent}" text-anchor="middle">${handle || brand}</text>
</svg>`;
}
