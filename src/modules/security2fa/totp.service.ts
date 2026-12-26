/**
 * @file src/modules/security2fa/totp.service.ts
 * @summary پیاده‌سازی استاندارد تأیید دومرحله‌ای RFC 6238 (TOTP).
 * @description
 * کلید محرمانه هر کاربر را به‌صورت رمزنگاری‌شده (AES-256-GCM) ذخیره می‌کند، کد ۶ رقمی
 * سازگار با Google Authenticator را می‌سازد و بررسی می‌کند، ۶ کد بازیابی هش‌شده تولید
 * می‌نماید و توکن تأیید مرحله دوم (Step-up) کوتاه‌مدت صادر می‌کند.
 */
import crypto from "node:crypto";
import { decryptSecret, encryptSecret, safeEqual, sha256Hex } from "../../core/crypto.js";
import { readNamespace, writeNamespace } from "../../core/persistence.js";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const NAMESPACE = "security_2fa";
const STEP_UP_TTL_MS = 15 * 60 * 1000;

interface StoredTwoFactorRecord {
  uid: string;
  enabled: boolean;
  pendingSecretEnc: string | null;
  secretEnc: string | null;
  recoveryHashes: string[];
  updatedAt: string;
}

const activeStepUpTokens = new Map<string, { uid: string; expiresAt: number }>();

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function computeTotpCode(secretBase32: string, counter: number): string {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, "0");
}

function verifyTotpWindow(secretBase32: string, code: string, windowSteps = 1): boolean {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const nowCounter = Math.floor(Date.now() / 1000 / 30);
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const candidate = computeTotpCode(secretBase32, nowCounter + delta);
    if (safeEqual(candidate, clean)) return true;
  }
  return false;
}

function getAllRecords(): Record<string, StoredTwoFactorRecord> {
  return readNamespace<Record<string, StoredTwoFactorRecord>>(NAMESPACE, {});
}

function saveAllRecords(records: Record<string, StoredTwoFactorRecord>): void {
  writeNamespace(NAMESPACE, records, true);
}

export function getTwoFactorStatus(uid: string): {
  enabled: boolean;
  hasPendingSetup: boolean;
  recoveryCodesRemaining: number;
  updatedAt: string | null;
} {
  const rec = getAllRecords()[uid];
  if (!rec) {
    return {
      enabled: false,
      hasPendingSetup: false,
      recoveryCodesRemaining: 0,
      updatedAt: null,
    };
  }
  return {
    enabled: rec.enabled,
    hasPendingSetup: Boolean(rec.pendingSecretEnc),
    recoveryCodesRemaining: rec.recoveryHashes.length,
    updatedAt: rec.updatedAt,
  };
}

export function beginTwoFactorSetup(uid: string, accountLabel: string): {
  secret: string;
  otpauthUrl: string;
} {
  const secret = encodeBase32(crypto.randomBytes(20));
  const records = getAllRecords();
  records[uid] = {
    uid,
    enabled: records[uid]?.enabled ?? false,
    pendingSecretEnc: encryptSecret(secret, "totp"),
    secretEnc: records[uid]?.secretEnc ?? null,
    recoveryHashes: records[uid]?.recoveryHashes ?? [],
    updatedAt: new Date().toISOString(),
  };
  saveAllRecords(records);

  const issuer = encodeURIComponent("DastyarModirPlus");
  const label = encodeURIComponent(accountLabel || uid);
  return {
    secret,
    otpauthUrl: `otpauth://totp/${issuer}:${label}?secret=${secret}&issuer=${issuer}&digits=6&period=30`,
  };
}

export function confirmTwoFactorSetup(uid: string, code: string): {
  ok: boolean;
  recoveryCodes?: string[];
  error?: string;
} {
  const records = getAllRecords();
  const rec = records[uid];
  if (!rec?.pendingSecretEnc) {
    return { ok: false, error: "ابتدا راه‌اندازی تأیید دومرحله‌ای را شروع کنید." };
  }
  const secret = decryptSecret(rec.pendingSecretEnc, "totp");
  if (!secret) {
    return { ok: false, error: "کلید موقت بازیابی نشد؛ لطفاً راه‌اندازی را مجدد شروع کنید." };
  }
  if (!verifyTotpWindow(secret, code)) {
    return { ok: false, error: "کد ۶ رقمی نامعتبر یا منقضی شده است." };
  }

  const recoveryCodes = Array.from({ length: 6 }, () =>
    crypto.randomBytes(4).toString("hex").toUpperCase()
  );
  rec.enabled = true;
  rec.secretEnc = rec.pendingSecretEnc;
  rec.pendingSecretEnc = null;
  rec.recoveryHashes = recoveryCodes.map((c) => sha256Hex(`${uid}:${c}`));
  rec.updatedAt = new Date().toISOString();
  saveAllRecords(records);

  return { ok: true, recoveryCodes };
}

export function verifyTwoFactorAndIssueStepUp(uid: string, code: string): {
  ok: boolean;
  stepUpToken?: string;
  expiresAt?: string;
  usedRecoveryCode?: boolean;
  error?: string;
} {
  const records = getAllRecords();
  const rec = records[uid];
  if (!rec?.enabled || !rec.secretEnc) {
    return { ok: false, error: "تأیید دومرحله‌ای برای این حساب فعال نیست." };
  }

  const secret = decryptSecret(rec.secretEnc, "totp");
  let usedRecoveryCode = false;
  let valid = secret ? verifyTotpWindow(secret, code) : false;

  if (!valid) {
    const cleanRecovery = code.trim().toUpperCase();
    const digest = sha256Hex(`${uid}:${cleanRecovery}`);
    const idx = rec.recoveryHashes.findIndex((h) => safeEqual(h, digest));
    if (idx !== -1) {
      rec.recoveryHashes.splice(idx, 1);
      rec.updatedAt = new Date().toISOString();
      saveAllRecords(records);
      valid = true;
      usedRecoveryCode = true;
    }
  }

  if (!valid) {
    return { ok: false, error: "کد تأیید یا کد بازیابی نامعتبر است." };
  }

  const stepUpToken = crypto.randomBytes(24).toString("base64url");
  const expiresMs = Date.now() + STEP_UP_TTL_MS;
  activeStepUpTokens.set(stepUpToken, { uid, expiresAt: expiresMs });
  return {
    ok: true,
    stepUpToken,
    expiresAt: new Date(expiresMs).toISOString(),
    usedRecoveryCode,
  };
}

export function disableTwoFactor(uid: string, code: string): { ok: boolean; error?: string } {
  const check = verifyTwoFactorAndIssueStepUp(uid, code);
  if (!check.ok) {
    return { ok: false, error: check.error || "کد تأیید نامعتبر است." };
  }
  const records = getAllRecords();
  delete records[uid];
  saveAllRecords(records);
  return { ok: true };
}

export function isValidStepUpToken(uid: string, token: string): boolean {
  const entry = activeStepUpTokens.get(token);
  if (!entry) return false;
  if (entry.uid !== uid || entry.expiresAt < Date.now()) {
    activeStepUpTokens.delete(token);
    return false;
  }
  return true;
}

export function countEnabledTwoFactorUsers(): number {
  return Object.values(getAllRecords()).filter((rec) => rec.enabled).length;
}
