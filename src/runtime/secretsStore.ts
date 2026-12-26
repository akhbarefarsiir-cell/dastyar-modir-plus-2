/**
 * @file src/runtime/secretsStore.ts
 * @summary مخزن رمزنگاری‌شده توکن‌های پیام‌رسان‌های داخلی و شبکه‌های اجتماعی روی دیسک.
 * @description
 * از `src/telegramRuntime.ts` تفکیک شده است تا خواندن، نوشتن، رمزنگاری (`enc:v1:` AES-256-GCM)
 * و مهاجرت خودکار توکن‌های قدیمی بدون رمزنگاری به‌صورت مستقل و قابل تست مدیریت شود.
 */
import fs from "node:fs";
import path from "node:path";
import { decryptSecret, encryptSecret } from "../core/crypto.js";

export const SECRET_TOKEN_PREFIX = "enc:v1:";

export interface PlatformSecretsStore<K extends string = string> {
  tokens: Partial<Record<K, string>>;
  relayUrls: Partial<Record<K, string>>;
}

export function decryptTokenMap<K extends string>(
  raw: Partial<Record<K, string>> | undefined,
  purpose: string
): { tokens: Partial<Record<K, string>>; needsMigration: boolean } {
  const tokens: Partial<Record<K, string>> = {};
  let needsMigration = false;
  if (!raw || typeof raw !== "object") {
    return { tokens, needsMigration };
  }
  for (const [k, v] of Object.entries(raw) as Array<[K, unknown]>) {
    if (typeof v !== "string" || !v) continue;
    if (v.startsWith(SECRET_TOKEN_PREFIX)) {
      const decrypted = decryptSecret(v.slice(SECRET_TOKEN_PREFIX.length), purpose);
      if (decrypted) {
        tokens[k] = decrypted;
      }
    } else {
      // سازگاری با فایل‌های قدیمی: در حافظه خوانده و در ذخیره‌سازی بعدی رمزنگاری می‌شود
      tokens[k] = v;
      needsMigration = true;
    }
  }
  return { tokens, needsMigration };
}

export function encryptTokenMap<K extends string>(
  raw: Partial<Record<K, string>>,
  purpose: string
): Partial<Record<K, string>> {
  const encrypted: Partial<Record<K, string>> = {};
  for (const [k, v] of Object.entries(raw) as Array<[K, unknown]>) {
    if (typeof v !== "string" || !v) continue;
    encrypted[k] = v.startsWith(SECRET_TOKEN_PREFIX)
      ? v
      : `${SECRET_TOKEN_PREFIX}${encryptSecret(v, purpose)}`;
  }
  return encrypted;
}

export function loadEncryptedSecretsFile<K extends string>(
  filePath: string,
  purpose: string
): { store: PlatformSecretsStore<K>; needsMigration: boolean } {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, "utf8")
      ) as Partial<PlatformSecretsStore<K>>;
      const decoded = decryptTokenMap<K>(parsed.tokens, purpose);
      return {
        store: {
          tokens: decoded.tokens,
          relayUrls: parsed.relayUrls ?? {},
        },
        needsMigration: decoded.needsMigration,
      };
    }
  } catch {
    // Ignore malformed file and reset safely in memory.
  }
  return { store: { tokens: {}, relayUrls: {} }, needsMigration: false };
}

export function saveEncryptedSecretsFile<K extends string>(
  filePath: string,
  store: PlatformSecretsStore<K>,
  purpose: string
): boolean {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpFile = `${filePath}.tmp`;
    const payload: PlatformSecretsStore<K> = {
      tokens: encryptTokenMap(store.tokens, purpose),
      relayUrls: store.relayUrls,
    };
    fs.writeFileSync(tmpFile, JSON.stringify(payload), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpFile, filePath);
    return true;
  } catch (err) {
    console.warn(
      `[dastyar] Failed to persist secrets (${purpose}):`,
      err instanceof Error ? err.message : "error"
    );
    return false;
  }
}
