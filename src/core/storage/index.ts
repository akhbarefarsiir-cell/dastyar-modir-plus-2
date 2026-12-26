/**
 * @file src/core/storage/index.ts
 * @summary نقطه انتخاب درایور ذخیره‌سازی فعال بر اساس متغیر محیطی `STORAGE_DRIVER`.
 * @description
 * با تنظیم `STORAGE_DRIVER=file` (پیش‌فرض سازگار با هاست اشتراکی) از فایل JSON اتمیک
 * و با `STORAGE_DRIVER=memory` از حافظه موقت استفاده می‌شود.
 * برای مهاجرت آینده به PostgreSQL، MySQL (سی‌پنل)، SQLite یا Redis کافی است یک آداپتور جدید
 * مطابق `KeyValueStoreAdapter` در این پوشه اضافه و در همین تابع انتخاب شود؛ بدون هیچ تغییری
 * در ماژول‌های `payments`، `rbac`، `backup`، `security2fa`، `messaging` یا `transferBots`.
 */
import { FileJsonStorageAdapter, resolveDataDirectory } from "./fileAdapter.js";
import { MemoryStorageAdapter } from "./memoryAdapter.js";
import type { KeyValueStoreAdapter } from "./types.js";

let activeAdapter: KeyValueStoreAdapter | null = null;

export function getStorageAdapter(): KeyValueStoreAdapter {
  if (activeAdapter) return activeAdapter;
  const driver = (process.env.STORAGE_DRIVER || "file").trim().toLowerCase();
  if (driver === "memory") {
    activeAdapter = new MemoryStorageAdapter();
  } else {
    activeAdapter = new FileJsonStorageAdapter(resolveDataDirectory());
  }
  return activeAdapter;
}

export function setStorageAdapter(adapter: KeyValueStoreAdapter): void {
  activeAdapter = adapter;
}

export { resolveDataDirectory };
export type { KeyValueStoreAdapter, StorageHealth } from "./types.js";
