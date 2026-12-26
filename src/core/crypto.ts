/**
 * @file src/core/crypto.ts
 * @summary ابزارهای رمزنگاری و تولید کد امن برای ماژول‌های سرور.
 * @description
 * شامل رمزنگاری/رمزگشایی AES-256-GCM برای نگه‌داشتن کلیدهای حساس (مثل TOTP)،
 * مقایسه ثابت‌زمان (`timingSafeEqual`)، هش SHA-256 و ساخت کدهای یک‌بارمصرف است.
 */
import crypto from "node:crypto";
import { settings } from "../config.js";

function deriveKey(purpose: string): Buffer {
  return crypto.createHash("sha256").update(`${settings.secretKey}::${purpose}`).digest();
}

export function encryptSecret(plaintext: string, purpose = "totp"): string {
  const key = deriveKey(purpose);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(encoded: string, purpose = "totp"): string | null {
  try {
    const parts = encoded.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveKey(purpose);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function generateOneTimeCode(bytes = 6): string {
  return crypto.randomBytes(bytes).toString("hex").toUpperCase();
}
