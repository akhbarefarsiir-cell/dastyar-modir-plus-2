/**
 * @file src/client/components/smartRouting/routingHelpers.ts
 * @summary تایپ‌ها، کلیدهای ذخیره‌سازی محلی و توابع کمکی پنل مسیریابی هوشمند.
 */
import type { ChannelConfig, ForumTopicBinding } from "../../../shared/studio";

export type StoredChannel = ChannelConfig & { verifiedTitle: string };

export const CUSTOM_KEYWORD_BANK_STORAGE_KEY = "dastyar_custom_keyword_bank_v1";
export const CUSTOM_CATEGORY_KEYWORDS_STORAGE_KEY = "dastyar_custom_category_keywords_v1";

export function getBindingChannelIds(
  b: Pick<ForumTopicBinding, "targetChannelIds" | "targetChannelId" | "groupName">,
  channels: StoredChannel[]
): string[] {
  const ids: string[] = [];
  if (Array.isArray(b.targetChannelIds)) {
    for (const id of b.targetChannelIds) {
      if (typeof id === "string" && id.trim() && !ids.includes(id.trim())) {
        ids.push(id.trim());
      }
    }
  }
  if (b.targetChannelId && b.targetChannelId.trim() && !ids.includes(b.targetChannelId.trim())) {
    ids.unshift(b.targetChannelId.trim());
  }
  if (ids.length === 0 && b.groupName) {
    const key = b.groupName.trim().toLowerCase();
    const fallback = channels.find(
      (c) => c.name.trim().toLowerCase() === key || c.chatId.trim().toLowerCase() === key
    );
    if (fallback) ids.push(fallback.id);
  }
  return ids;
}
