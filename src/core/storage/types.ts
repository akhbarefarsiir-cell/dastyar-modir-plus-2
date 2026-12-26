/**
 * @file src/core/storage/types.ts
 * @summary قرارداد مشترک (Interface) برای لایه ذخیره‌سازی قابل تعویض پلتفرم.
 * @description
 * این فایل مشخص می‌کند هر موتور ذخیره‌سازی (فایل JSON محلی روی هاست اشتراکی،
 * حافظه موقت برای تست، یا آداپتورهای آینده مثل PostgreSQL / MySQL / SQLite / Firestore)
 * چه متدهایی باید ارائه دهد تا با تغییر دیتابیس هیچ ماژول دیگری نیاز به ویرایش نداشته باشد.
 */

export type StorageDriverName = "file" | "memory";

export interface StorageHealth {
  driver: string;
  ok: boolean;
  detail: string;
  namespaces?: number;
}

export interface KeyValueStoreAdapter {
  readonly driverName: string;
  get<T>(namespace: string, fallback: T): T;
  set<T>(namespace: string, value: T, immediate?: boolean): void;
  delete(namespace: string): boolean;
  listNamespaces(): string[];
  exportAll(): Record<string, unknown>;
  flushSync(): void;
  healthCheck(): StorageHealth;
}
