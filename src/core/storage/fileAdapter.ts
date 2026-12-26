/**
 * @file src/core/storage/fileAdapter.ts
 * @summary آداپتور ذخیره‌سازی روی فایل JSON اتمیک (سازگار با هاست اشتراکی cPanel و VPS بدون نیاز به دیتابیس جدا).
 * @description
 * این آداپتور داده‌های هر ماژول را در یک namespace جداگانه داخل `data/platform-store.json`
 * ذخیره می‌کند. برای جلوگیری از خراب‌شدن فایل هنگام قطع ناگهانی سرور، ابتدا در فایل موقت
 * نوشته و سپس به‌صورت اتمیک (rename) جایگزین می‌شود. مسیر فایل نیز کنترل می‌شود تا بیرون از
 * پوشه `data/` دسترسی نداشته باشد.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { KeyValueStoreAdapter, StorageHealth } from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(
  __dirname,
  __dirname.includes(`${path.sep}dist${path.sep}`) ? "../../../.." : "../../.."
);

export function resolveDataDirectory(): string {
  const raw = (process.env.DATA_DIR || "").trim();
  return raw ? path.resolve(projectRoot, raw) : path.resolve(projectRoot, "data");
}

export class FileJsonStorageAdapter implements KeyValueStoreAdapter {
  readonly driverName = "file";
  private readonly dataDir: string;
  private readonly snapshotFile: string;
  private cache: Record<string, unknown> | null = null;
  private flushTimer: NodeJS.Timeout | null = null;

  constructor(dataDir = resolveDataDirectory()) {
    this.dataDir = dataDir;
    this.snapshotFile = path.resolve(this.dataDir, "platform-store.json");
  }

  private assertInsideDataDir(target: string): void {
    const normalizedBase = this.dataDir.endsWith(path.sep)
      ? this.dataDir
      : `${this.dataDir}${path.sep}`;
    if (!target.startsWith(normalizedBase)) {
      throw new Error("Refusing to access file outside data directory");
    }
  }

  private loadCache(): Record<string, unknown> {
    if (this.cache) return this.cache;
    this.assertInsideDataDir(this.snapshotFile);
    try {
      if (!fs.existsSync(this.snapshotFile)) {
        this.cache = {};
        return this.cache;
      }
      const raw = fs.readFileSync(this.snapshotFile, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      this.cache =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      return this.cache;
    } catch {
      this.cache = {};
      return this.cache;
    }
  }

  get<T>(namespace: string, fallback: T): T {
    const store = this.loadCache();
    return store[namespace] === undefined ? fallback : (store[namespace] as T);
  }

  set<T>(namespace: string, value: T, immediate = false): void {
    const store = this.loadCache();
    store[namespace] = value;
    if (immediate) {
      this.flushSync();
      return;
    }
    this.scheduleFlush();
  }

  delete(namespace: string): boolean {
    const store = this.loadCache();
    if (!(namespace in store)) return false;
    delete store[namespace];
    this.scheduleFlush();
    return true;
  }

  listNamespaces(): string[] {
    return Object.keys(this.loadCache());
  }

  exportAll(): Record<string, unknown> {
    return { ...this.loadCache() };
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushSync();
    }, 400);
  }

  flushSync(): void {
    if (!this.cache) return;
    this.assertInsideDataDir(this.snapshotFile);
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmpFile = `${this.snapshotFile}.${process.pid}.tmp`;
      this.assertInsideDataDir(tmpFile);
      fs.writeFileSync(tmpFile, JSON.stringify(this.cache, null, 2), "utf8");
      fs.renameSync(tmpFile, this.snapshotFile);
    } catch (err) {
      console.warn("[dastyar] Failed to persist platform-store.json:", err);
    }
  }

  healthCheck(): StorageHealth {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.accessSync(this.dataDir, fs.constants.W_OK | fs.constants.R_OK);
      const count = this.listNamespaces().length;
      return {
        driver: this.driverName,
        ok: true,
        detail: `فایل اتمیک آماده است (${count} بخش)`,
        namespaces: count,
      };
    } catch {
      return {
        driver: this.driverName,
        ok: false,
        detail: "پوشه data قابل نوشتن نیست.",
      };
    }
  }
}
