/**
 * @file src/core/rateLimit.ts
 * @summary محدودکننده‌ی نرخ درخواست ماندگار (Persistent Sliding-Window Rate Limiter).
 * @description
 * به‌جای نگه‌داری شمارنده‌ها در حافظه موقت پروسه (که با ری‌استارت سرور پاک می‌شود)،
 * این ماژول تاریخچه‌ی پنجره‌ای هر کلید را از طریق `persistence.ts` (`storageAdapter`)
 * ذخیره و بازیابی می‌کند تا هم در حالت تک‌فایلی و هم هنگام انتقال به Redis یا پایگاه داده
 * رفتار پایدار و سازگار داشته باشد.
 */
import { readNamespace, writeNamespace } from "./persistence.js";

const DEFAULT_NAMESPACE = "rate_limits_default";
const MAX_TRACKED_KEYS = 2_000;

type RateLimitBuckets = Record<string, number[]>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function checkRateLimit(
  key: string,
  options: {
    namespace?: string;
    windowMs: number;
    maxRequests: number;
    now?: number;
  }
): RateLimitResult {
  const namespace = options.namespace?.trim() || DEFAULT_NAMESPACE;
  const now = options.now ?? Date.now();
  const windowMs = Math.max(1_000, options.windowMs);
  const maxRequests = Math.max(1, options.maxRequests);

  const buckets = { ...readNamespace<RateLimitBuckets>(namespace, {}) };

  // پاک‌سازی کلیدهای منقضی‌شده برای جلوگیری از رشد بی‌رویه‌ی فایل داده
  const keys = Object.keys(buckets);
  for (const existingKey of keys) {
    const active = (buckets[existingKey] ?? []).filter(
      (ts) => typeof ts === "number" && now - ts < windowMs
    );
    if (active.length === 0) {
      delete buckets[existingKey];
    } else {
      buckets[existingKey] = active;
    }
  }

  // محدودسازی سقف تعداد کلیدهای فعال
  const remainingKeys = Object.keys(buckets);
  if (remainingKeys.length > MAX_TRACKED_KEYS) {
    const sorted = remainingKeys.sort((a, b) => {
      const lastA = buckets[a]?.[buckets[a].length - 1] ?? 0;
      const lastB = buckets[b]?.[buckets[b].length - 1] ?? 0;
      return lastA - lastB;
    });
    const toDrop = sorted.length - MAX_TRACKED_KEYS;
    for (let i = 0; i < toDrop; i++) {
      delete buckets[sorted[i]];
    }
  }

  const timestamps = buckets[key] ?? [];
  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterMs = Math.max(0, windowMs - (now - oldest));
    writeNamespace(namespace, buckets);
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs,
    };
  }

  timestamps.push(now);
  buckets[key] = timestamps;
  writeNamespace(namespace, buckets);

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    retryAfterMs: 0,
  };
}

export function resetRateLimitNamespace(namespace = DEFAULT_NAMESPACE): void {
  writeNamespace(namespace, {}, true);
}
