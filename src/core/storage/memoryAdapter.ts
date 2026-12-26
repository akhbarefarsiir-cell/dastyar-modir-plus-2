/**
 * @file src/core/storage/memoryAdapter.ts
 * @summary آداپتور ذخیره‌سازی درون‌حافظه‌ای (مناسب برای تست‌های خودکار، CI و اجرای بدون دیسک).
 * @description
 * تمام داده‌ها را فقط در حافظه RAM نگه می‌دارد تا تست‌ها بدون نوشتن فایل واقعی
 * و بدون وابستگی به دیتابیس خارجی با سرعت بالا اجرا شوند.
 */
import type { KeyValueStoreAdapter, StorageHealth } from "./types.js";

export class MemoryStorageAdapter implements KeyValueStoreAdapter {
  readonly driverName = "memory";
  private readonly store = new Map<string, unknown>();

  get<T>(namespace: string, fallback: T): T {
    return this.store.has(namespace) ? (this.store.get(namespace) as T) : fallback;
  }

  set<T>(namespace: string, value: T): void {
    this.store.set(namespace, value);
  }

  delete(namespace: string): boolean {
    return this.store.delete(namespace);
  }

  listNamespaces(): string[] {
    return Array.from(this.store.keys());
  }

  exportAll(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, val] of this.store.entries()) {
      out[key] = val;
    }
    return out;
  }

  flushSync(): void {
    // No disk flush required for memory adapter.
  }

  healthCheck(): StorageHealth {
    return {
      driver: this.driverName,
      ok: true,
      detail: `حافظه موقت فعال (${this.store.size} بخش)`,
      namespaces: this.store.size,
    };
  }
}
