/**
 * @file src/modules/contentTools/exclusiveContent.ts
 * @summary موتور قالب‌بندی ۴حالته اخبار اختصاصی (منتقل‌شده از `exclusive_content.py`).
 * @description
 * لینک‌های داخل خبر را استخراج کرده و متن را در یکی از ۴ قالب «اخبار کوتاه»،
 * «بدون لینک»، «با لینک منبع» یا «قالب روزنامه» همراه امضای کانال قالب‌بندی می‌کند.
 */
export type ExclusiveMode = "short_news" | "no_link" | "with_link" | "newspaper";

export interface ExclusiveFormatInput {
  mode: ExclusiveMode;
  rawText: string;
  sourceLabel?: string;
  signature?: string;
}

export interface ExclusiveFormatOutput {
  mode: ExclusiveMode;
  formattedText: string;
  extractedLinks: string[];
  headline: string;
}

const URL_REGEX = /https?:\/\/[^\s<>()]+/gi;

export function formatExclusiveContent(input: ExclusiveFormatInput): ExclusiveFormatOutput {
  const raw = input.rawText.trim();
  const extractedLinks = Array.from(new Set(raw.match(URL_REGEX) ?? []));
  const textWithoutLinks = raw.replace(URL_REGEX, "").replace(/[ \t]{2,}/g, " ").trim();
  const lines = textWithoutLinks
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const headline = lines[0] || "";
  const body = lines.slice(1).join("\n");
  const sig = (input.signature || "").trim();
  const sourceLabel = (input.sourceLabel || "مشروح خبر").trim();

  let formattedText = "";
  switch (input.mode) {
    case "short_news": {
      const compactBody = lines.slice(1, 3).join("\n");
      formattedText = [`⚡ ${headline}`, compactBody].filter(Boolean).join("\n\n");
      break;
    }
    case "no_link": {
      formattedText = [`📌 ${headline}`, body].filter(Boolean).join("\n\n");
      break;
    }
    case "with_link": {
      const linkLine = extractedLinks[0] ? `🔗 ${sourceLabel}: ${extractedLinks[0]}` : "";
      formattedText = [`📰 ${headline}`, body, linkLine].filter(Boolean).join("\n\n");
      break;
    }
    case "newspaper": {
      const divider = "━━━━━━━━━━━━━━";
      const footerLink = extractedLinks[0] ? `🌐 ${extractedLinks[0]}` : "";
      formattedText = [`🗞 تیتر روز: ${headline}`, divider, body, footerLink]
        .filter(Boolean)
        .join("\n\n");
      break;
    }
  }

  if (sig) {
    formattedText = `${formattedText}\n\n${sig}`;
  }

  return {
    mode: input.mode,
    formattedText: formattedText.trim(),
    extractedLinks,
    headline,
  };
}
