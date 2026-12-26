/**
 * @file src/modules/messaging/igap.adapter.ts
 * @summary آداپتور پیام‌رسان آیگپ با پشتیبانی از قالب‌بندی `TextSigns`.
 * @description
 * قالب‌بندی HTML را به ساختار `text_signs` آیگپ تبدیل کرده و ارسال می‌کند؛ برای
 * آپلود رسانه‌های چندمرحله‌ای (Protobuf) می‌توان نشانی Worker انتقال تنظیم کرد.
 */
import { htmlToRubikaMetadata } from "./rubika.adapter.js";

export interface IgapTextSign {
  type: "BOLD" | "ITALIC" | "UNDERLINE" | "STRIKETHROUGH" | "MONOSPACE" | "LINK";
  offset: number;
  length: number;
  url?: string;
}

export function htmlToIgapTextSigns(html: string): { text: string; textSigns: IgapTextSign[] } {
  const rubika = htmlToRubikaMetadata(html);
  const typeMap = {
    Bold: "BOLD",
    Italic: "ITALIC",
    Underline: "UNDERLINE",
    Strike: "STRIKETHROUGH",
    Mono: "MONOSPACE",
    Link: "LINK",
  } as const;

  const textSigns: IgapTextSign[] = (rubika.metadata?.meta_data_parts ?? []).map((part) => ({
    type: typeMap[part.type],
    offset: part.from_index,
    length: part.length,
    ...(part.link?.url ? { url: part.link.url } : {}),
  }));

  return { text: rubika.text, textSigns };
}

export async function sendIgapDirectMessage(input: {
  token: string;
  chatId: string;
  htmlOrText: string;
  parseMode: "HTML" | "plain";
  endpointUrl?: string;
}): Promise<{ ok: boolean; detail: string; status?: number }> {
  if (!input.token.trim()) {
    return { ok: false, detail: "توکن ربات آیگپ تنظیم نشده است." };
  }
  const formatted =
    input.parseMode === "HTML"
      ? htmlToIgapTextSigns(input.htmlOrText)
      : { text: input.htmlOrText, textSigns: [] };

  const base = (input.endpointUrl || "https://api.igap.net").replace(/\/+$/, "");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(`${base}/api/bot/v1/sendMessage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token.trim()}`,
      },
      body: JSON.stringify({
        room_id: input.chatId.trim(),
        message: formatted.text,
        text_signs: formatted.textSigns,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return {
      ok: res.ok,
      status: res.status,
      detail: res.ok
        ? "ارسال با TextSigns آیگپ انجام شد."
        : `خطای درگاه آیگپ (${res.status})؛ برای آپلود رسانه چندمرحله‌ای از Worker انتقال استفاده کنید.`,
    };
  } catch {
    return {
      ok: false,
      detail: "خطای ارتباط با سرور آیگپ؛ در صورت استفاده از Protobuf اختصاصی، نشانی Worker انتقال را ثبت کنید.",
    };
  }
}
