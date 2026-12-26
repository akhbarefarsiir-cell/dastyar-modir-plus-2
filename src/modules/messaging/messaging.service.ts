/**
 * @file src/modules/messaging/messaging.service.ts
 * @summary مدیریت پیکربندی پراکسی اختصاصی و مسیر وبهوک یکتا به ازای هر مقصد.
 * @description
 * برای هر کانال روبیکا، آیگپ یا واتس‌اپ امکان ذخیره پراکسی (با اعتبارسنجی امن) و
 * تولید مسیر مخفی یکتا برای دریافت وبهوک روبیکا را فراهم می‌کند.
 */
import crypto from "node:crypto";
import { validateProxyUrl, validateSafeHttpUrl } from "../../core/network.js";
import { readNamespace, writeNamespace } from "../../core/persistence.js";

export interface DestinationBridgeConfig {
  id: string;
  workspaceId: string;
  ownerUid: string;
  messenger: "rubika" | "igap" | "whatsapp";
  targetChatId: string;
  label: string;
  proxyUrl: string;
  webhookSecretPath: string;
  webhookEnabled: boolean;
  updatedAt: string;
}

const NAMESPACE = "messaging_bridge_configs";

function getConfigs(): DestinationBridgeConfig[] {
  return readNamespace<DestinationBridgeConfig[]>(NAMESPACE, []);
}

function saveConfigs(items: DestinationBridgeConfig[]): void {
  writeNamespace(NAMESPACE, items.slice(0, 200));
}

export function listBridgeConfigs(workspaceId: string, ownerUid: string, isAdmin: boolean): DestinationBridgeConfig[] {
  return getConfigs().filter(
    (item) => item.workspaceId === workspaceId && (isAdmin || item.ownerUid === ownerUid)
  );
}

export function saveBridgeConfig(input: {
  workspaceId: string;
  ownerUid: string;
  messenger: "rubika" | "igap" | "whatsapp";
  targetChatId: string;
  label: string;
  proxyUrl?: string;
  webhookEnabled?: boolean;
}): { ok: boolean; config?: DestinationBridgeConfig; error?: string } {
  const targetChatId = input.targetChatId.trim().slice(0, 120);
  if (!targetChatId) {
    return { ok: false, error: "شناسه کانال یا شماره مقصد الزامی است." };
  }

  const proxyUrl = (input.proxyUrl || "").trim();
  if (proxyUrl) {
    const check = validateProxyUrl(proxyUrl);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
  }

  const all = getConfigs();
  const existing = all.find(
    (item) =>
      item.workspaceId === input.workspaceId &&
      item.messenger === input.messenger &&
      item.targetChatId === targetChatId
  );
  const now = new Date().toISOString();

  if (existing) {
    existing.label = (input.label || existing.label).trim().slice(0, 80);
    existing.proxyUrl = proxyUrl;
    existing.webhookEnabled = Boolean(input.webhookEnabled);
    existing.updatedAt = now;
    saveConfigs(all);
    return { ok: true, config: existing };
  }

  const created: DestinationBridgeConfig = {
    id: `brg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    workspaceId: input.workspaceId,
    ownerUid: input.ownerUid,
    messenger: input.messenger,
    targetChatId,
    label: (input.label || targetChatId).trim().slice(0, 80),
    proxyUrl,
    webhookSecretPath: crypto.randomBytes(16).toString("base64url"),
    webhookEnabled: Boolean(input.webhookEnabled),
    updatedAt: now,
  };
  all.unshift(created);
  saveConfigs(all);
  return { ok: true, config: created };
}

export function matchRubikaWebhookSecret(secretPath: string): DestinationBridgeConfig | null {
  return (
    getConfigs().find(
      (item) =>
        item.messenger === "rubika" &&
        item.webhookEnabled &&
        item.webhookSecretPath === secretPath
    ) ?? null
  );
}

export function validateWorkerEndpoint(rawUrl: string): { ok: boolean; error?: string } {
  const check = validateSafeHttpUrl(rawUrl, { allowHttp: false });
  return { ok: check.ok, error: check.error };
}
