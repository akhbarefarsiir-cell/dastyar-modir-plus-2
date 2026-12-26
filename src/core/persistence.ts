/**
 * @file src/core/persistence.ts
 * @summary پوسته یکپارچه خواندن، نوشتن، پاک‌سازی و خروجی امن داده‌ها برای همه ماژول‌های سرور.
 * @description
 * این فایل مستقیماً به آداپتور فعال در `src/core/storage/` متصل است؛ بنابراین ماژول‌ها
 * هیچ اطلاعی از محل واقعی ذخیره داده (فایل JSON، حافظه، PostgreSQL، MySQL یا SQLite) ندارند.
 * همچنین متد `exportSanitizedSnapshot` قبل از ساخت بکاپ تمام کلیدها و توکن‌های حساس را
 * به‌صورت بازگشتی مخفی می‌کند.
 */
import { getStorageAdapter, resolveDataDirectory, type StorageHealth } from "./storage/index.js";

export function getDataDir(): string {
  return resolveDataDirectory();
}

export function readNamespace<T>(namespace: string, fallback: T): T {
  return getStorageAdapter().get<T>(namespace, fallback);
}

export function writeNamespace<T>(namespace: string, value: T, immediate = false): void {
  getStorageAdapter().set<T>(namespace, value, immediate);
}

export function deleteNamespace(namespace: string): boolean {
  return getStorageAdapter().delete(namespace);
}

export function flushRegistrySync(): void {
  getStorageAdapter().flushSync();
}

export function getStorageHealth(): StorageHealth {
  return getStorageAdapter().healthCheck();
}

export function exportSanitizedSnapshot(): Record<string, unknown> {
  return sanitizeObject(getStorageAdapter().exportAll()) as Record<string, unknown>;
}

const SECRET_KEY_PATTERN =
  /(token|secret|password|passcode|apikey|api_key|authorization|privatekey|private_key|totp|recovery|credential|proxy)/i;

export function sanitizeObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeObject(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        out[k] = typeof v === "string" && v.length > 0 ? "[REDACTED]" : "[EMPTY]";
      } else {
        out[k] = sanitizeObject(v);
      }
    }
    return out;
  }
  return value;
}

const VALID_NAMESPACE_RE = /^[a-z0-9][a-z0-9_-]{0,95}$/i;

function containsRedactedPlaceholder(value: unknown): boolean {
  if (value === "[REDACTED]" || value === "[EMPTY]") return true;
  if (Array.isArray(value)) {
    return value.some((item) => containsRedactedPlaceholder(item));
  }
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((item) =>
      containsRedactedPlaceholder(item)
    );
  }
  return false;
}

export interface RestoreSnapshotResult {
  restored: string[];
  skipped: Array<{ namespace: string; reason: string }>;
}

/**
 * بازیابی ایمن و کنترل‌شده یک اسنپ‌شات JSON در آداپتور فعال ذخیره‌سازی.
 * برای جلوگیری از خراب شدن داده‌های زنده، از بازنویسی کلیدهایی که حاوی مقادیر
 * مخفی‌شده (`[REDACTED]` / `[EMPTY]`) یا نام نامعتبر هستند جلوگیری می‌کند.
 */
export function importVerifiedSnapshot(
  snapshot: unknown,
  options?: { allowOverwriteExisting?: boolean }
): RestoreSnapshotResult {
  const result: RestoreSnapshotResult = { restored: [], skipped: [] };
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    result.skipped.push({ namespace: "*", reason: "ساختار اسنپ‌شات نامعتبر است." });
    return result;
  }

  const allowOverwrite = options?.allowOverwriteExisting ?? false;
  const existing = getStorageAdapter().exportAll();

  for (const [namespace, value] of Object.entries(snapshot as Record<string, unknown>)) {
    if (!VALID_NAMESPACE_RE.test(namespace)) {
      result.skipped.push({ namespace, reason: "نام namespace غیرمجاز است." });
      continue;
    }
    if (containsRedactedPlaceholder(value)) {
      result.skipped.push({
        namespace,
        reason: "حاوی کلید مخفی‌شده ([REDACTED]) است و بازنویسی امن نیست.",
      });
      continue;
    }
    if (!allowOverwrite && Object.prototype.hasOwnProperty.call(existing, namespace)) {
      result.skipped.push({
        namespace,
        reason: "این namespace هم‌اکنون وجود دارد (allowOverwriteExisting=false).",
      });
      continue;
    }
    writeNamespace(namespace, value, true);
    result.restored.push(namespace);
  }

  return result;
}
