/**
 * @file src/modules/transferBots/transferBots.service.ts
 * @summary سرویس تولید و مصرف کد اتصال یک‌بارمصرف برای ربات‌های انتقال مستقل.
 * @description
 * اتصال امن به ربات‌های `domestic-messenger-transfer-bot` و `whatsapp-transfer-bot`
 * را با کد یک‌بارمصرف ۱۵ دقیقه‌ای (ذخیره‌شده به‌صورت هش SHA-256) مدیریت می‌کند.
 */
import crypto from "node:crypto";
import { generateOneTimeCode, sha256Hex } from "../../core/crypto.js";
import { validateSafeHttpUrl } from "../../core/network.js";
import { readNamespace, writeNamespace } from "../../core/persistence.js";

export type TransferBotKind = "domestic" | "whatsapp";

export interface TransferBotPairing {
  id: string;
  workspaceId: string;
  ownerUid: string;
  kind: TransferBotKind;
  botName: string;
  endpointUrl: string;
  codeHash: string;
  codeHint: string;
  status: "PENDING" | "CONNECTED" | "REVOKED";
  expiresAt: string;
  connectedAt: string | null;
  createdAt: string;
}

const NAMESPACE = "transfer_bot_pairings";

function getPairings(): TransferBotPairing[] {
  return readNamespace<TransferBotPairing[]>(NAMESPACE, []);
}

function savePairings(items: TransferBotPairing[]): void {
  writeNamespace(NAMESPACE, items.slice(0, 100));
}

export function listPairings(workspaceId: string, ownerUid: string, isAdmin: boolean) {
  return getPairings()
    .filter((item) => item.workspaceId === workspaceId && (isAdmin || item.ownerUid === ownerUid))
    .map(({ codeHash: _hidden, ...safe }) => safe);
}

export function createPairingCode(input: {
  workspaceId: string;
  ownerUid: string;
  kind: TransferBotKind;
  botName: string;
  endpointUrl?: string;
}): { ok: boolean; pairing?: Omit<TransferBotPairing, "codeHash">; oneTimeCode?: string; error?: string } {
  const endpointUrl = (input.endpointUrl || "").trim();
  if (endpointUrl) {
    const check = validateSafeHttpUrl(endpointUrl, { allowHttp: false });
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
  }

  const rawCode = `DM-${generateOneTimeCode(4)}`;
  const now = Date.now();
  const pairing: TransferBotPairing = {
    id: `trb_${now}_${crypto.randomBytes(3).toString("hex")}`,
    workspaceId: input.workspaceId,
    ownerUid: input.ownerUid,
    kind: input.kind === "whatsapp" ? "whatsapp" : "domestic",
    botName: (input.botName || (input.kind === "whatsapp" ? "ربات انتقال واتس‌اپ" : "ربات انتقال داخلی"))
      .trim()
      .slice(0, 80),
    endpointUrl,
    codeHash: sha256Hex(rawCode),
    codeHint: `••••${rawCode.slice(-4)}`,
    status: "PENDING",
    expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
    connectedAt: null,
    createdAt: new Date(now).toISOString(),
  };

  const all = getPairings();
  all.unshift(pairing);
  savePairings(all);
  const { codeHash: _hidden, ...safe } = pairing;
  return { ok: true, pairing: safe, oneTimeCode: rawCode };
}

export function consumePairingCode(rawCode: string): {
  ok: boolean;
  pairing?: Omit<TransferBotPairing, "codeHash">;
  error?: string;
} {
  const clean = rawCode.trim().toUpperCase();
  const digest = sha256Hex(clean);
  const all = getPairings();
  const target = all.find((item) => item.codeHash === digest && item.status === "PENDING");
  if (!target) {
    return { ok: false, error: "کد اتصال نامعتبر یا قبلاً استفاده شده است." };
  }
  if (new Date(target.expiresAt).getTime() < Date.now()) {
    target.status = "REVOKED";
    savePairings(all);
    return { ok: false, error: "مدت اعتبار این کد یک‌بارمصرف به پایان رسیده است." };
  }
  target.status = "CONNECTED";
  target.connectedAt = new Date().toISOString();
  savePairings(all);
  const { codeHash: _hidden, ...safe } = target;
  return { ok: true, pairing: safe };
}

export function revokePairing(id: string, ownerUid: string, isAdmin: boolean): { ok: boolean } {
  const all = getPairings();
  const target = all.find((item) => item.id === id && (isAdmin || item.ownerUid === ownerUid));
  if (!target) return { ok: false };
  target.status = "REVOKED";
  savePairings(all);
  return { ok: true };
}
