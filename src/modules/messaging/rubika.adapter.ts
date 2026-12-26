/**
 * @file src/modules/messaging/rubika.adapter.ts
 * @summary آداپتور رسمی ارسال پیام به روبیکا (Bot API v3) با حفظ قالب‌بندی Metadata.
 * @description
 * تگ‌های HTML (بولد، ایتالیک، زیرخط، خط‌خورده، مونو و لینک) را به ساختار `metadata`
 * رسمی روبیکا تبدیل کرده و مستقیم به درگاه روبیکا ارسال می‌کند.
 */
export interface RubikaMetadataPart {
  type: "Bold" | "Italic" | "Underline" | "Strike" | "Mono" | "Link";
  from_index: number;
  length: number;
  link?: { type: "URL"; url: string };
}

export interface RubikaFormattedText {
  text: string;
  metadata?: { meta_data_parts: RubikaMetadataPart[] };
}

const TAG_MAP: Record<string, RubikaMetadataPart["type"]> = {
  b: "Bold",
  strong: "Bold",
  i: "Italic",
  em: "Italic",
  u: "Underline",
  s: "Strike",
  del: "Strike",
  code: "Mono",
  pre: "Mono",
};

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

export function htmlToRubikaMetadata(html: string): RubikaFormattedText {
  const parts: RubikaMetadataPart[] = [];
  const stack: Array<{ tag: string; from: number; url?: string }> = [];
  let plain = "";
  const tokenRegex = /<\/?([a-zA-Z0-9]+)(?:\s+[^>]*)?>|[^<]+/g;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(html)) !== null) {
    const chunk = match[0];
    if (!chunk.startsWith("<")) {
      plain += decodeBasicEntities(chunk);
      continue;
    }

    const isClose = chunk.startsWith("</");
    const tagName = (match[1] || "").toLowerCase();

    if (tagName === "br") {
      plain += "\n";
      continue;
    }

    if (!isClose) {
      if (tagName === "a") {
        const hrefMatch = /href=["'](https?:\/\/[^"']+)["']/i.exec(chunk);
        stack.push({ tag: "a", from: plain.length, url: hrefMatch?.[1] });
      } else if (TAG_MAP[tagName]) {
        stack.push({ tag: tagName, from: plain.length });
      }
      continue;
    }

    const idx = [...stack].reverse().findIndex((s) => s.tag === tagName || TAG_MAP[s.tag] === TAG_MAP[tagName]);
    if (idx === -1) continue;
    const realIdx = stack.length - 1 - idx;
    const opened = stack.splice(realIdx, 1)[0];
    const length = plain.length - opened.from;
    if (length <= 0) continue;

    if (opened.tag === "a" && opened.url) {
      parts.push({
        type: "Link",
        from_index: opened.from,
        length,
        link: { type: "URL", url: opened.url },
      });
    } else if (TAG_MAP[opened.tag]) {
      parts.push({ type: TAG_MAP[opened.tag], from_index: opened.from, length });
    }
  }

  return parts.length > 0 ? { text: plain, metadata: { meta_data_parts: parts } } : { text: plain };
}

export async function sendRubikaDirectMessage(input: {
  token: string;
  chatId: string;
  htmlOrText: string;
  parseMode: "HTML" | "plain";
}): Promise<{ ok: boolean; detail: string; status?: number }> {
  if (!input.token.trim()) {
    return { ok: false, detail: "توکن ربات روبیکا تنظیم نشده است." };
  }
  const formatted =
    input.parseMode === "HTML" ? htmlToRubikaMetadata(input.htmlOrText) : { text: input.htmlOrText };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const endpoint = `https://botapi.rubika.ir/v3/${encodeURIComponent(input.token.trim())}/sendMessage`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: input.chatId.trim(),
        text: formatted.text,
        ...(formatted.metadata ? { metadata: formatted.metadata } : {}),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return {
      ok: res.ok,
      status: res.status,
      detail: res.ok ? "ارسال مستقیم با Metadata روبیکا انجام شد." : `خطای API روبیکا (${res.status})`,
    };
  } catch {
    return { ok: false, detail: "خطای ارتباط با سرور رسمی روبیکا (در صورت محدودیت IP، پراکسی یا Worker تنظیم کنید)." };
  }
}
