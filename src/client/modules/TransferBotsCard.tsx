/**
 * @file src/client/modules/TransferBotsCard.tsx
 * @summary کارت رابط کاربری ربات‌های انتقال داخلی، واتس‌اپ، پراکسی و وبهوک امن.
 * @description
 * تولید کد اتصال یک‌بارمصرف برای ربات‌های انتقال مستقل و مدیریت پراکسی/وبهوک یکتای
 * روبیکا، آیگپ و واتس‌اپ را یکپارچه با راهنمای پیام‌رسان‌ها نمایش می‌دهد.
 */
import React, { useEffect, useState } from "react";
import { authedFetch } from "../firebase";

interface PairingItem {
  id: string;
  kind: "domestic" | "whatsapp";
  botName: string;
  codeHint: string;
  status: string;
  expiresAt: string;
}

interface BridgeItem {
  id: string;
  messenger: "rubika" | "igap" | "whatsapp";
  targetChatId: string;
  label: string;
  proxyUrl: string;
  webhookSecretPath: string;
  webhookEnabled: boolean;
}

export const TransferBotsCard: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const [pairings, setPairings] = useState<PairingItem[]>([]);
  const [bridges, setBridges] = useState<BridgeItem[]>([]);
  const [kind, setKind] = useState<"domestic" | "whatsapp">("domestic");
  const [botName, setBotName] = useState("");
  const [oneTimeCode, setOneTimeCode] = useState<string | null>(null);

  const [messenger, setMessenger] = useState<"rubika" | "igap" | "whatsapp">("rubika");
  const [targetChatId, setTargetChatId] = useState("");
  const [proxyUrl, setProxyUrl] = useState("");
  const [webhookEnabled, setWebhookEnabled] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    const [pRes, bRes] = await Promise.all([
      authedFetch(`/api/modules/transfer-bots/pairings?workspaceId=${encodeURIComponent(workspaceId)}`),
      authedFetch(`/api/modules/messaging/bridges?workspaceId=${encodeURIComponent(workspaceId)}`),
    ]);
    if (pRes.ok) {
      const p = (await pRes.json()) as { pairings?: PairingItem[] };
      setPairings(p.pairings ?? []);
    }
    if (bRes.ok) {
      const b = (await bRes.json()) as { bridges?: BridgeItem[] };
      setBridges(b.bridges ?? []);
    }
  };

  useEffect(() => {
    void load();
  }, [workspaceId]);

  const handleCreatePairing = async () => {
    setMessage(null);
    setOneTimeCode(null);
    const res = await authedFetch("/api/modules/transfer-bots/pairings", {
      method: "POST",
      body: JSON.stringify({ workspaceId, kind, botName }),
    });
    const data = (await res.json()) as { ok?: boolean; oneTimeCode?: string; error?: string };
    if (data.ok && data.oneTimeCode) {
      setOneTimeCode(data.oneTimeCode);
      setBotName("");
      await load();
    } else {
      setMessage(data.error || "ساخت کد اتصال انجام نشد.");
    }
  };

  const handleSaveBridge = async () => {
    setMessage(null);
    const res = await authedFetch("/api/modules/messaging/bridges", {
      method: "POST",
      body: JSON.stringify({
        workspaceId,
        messenger,
        targetChatId,
        label: targetChatId,
        proxyUrl,
        webhookEnabled,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (data.ok) {
      setTargetChatId("");
      setProxyUrl("");
      setMessage("تنظیمات مقصد و پراکسی/وبهوک ذخیره شد.");
      await load();
    } else {
      setMessage(data.error || "ذخیره تنظیمات ناموفق بود.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">اتصال ربات‌های انتقال و واتس‌اپ</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            برای اتصال به <span className="font-mono">domestic-messenger-transfer-bot</span> و{" "}
            <span className="font-mono">whatsapp-transfer-bot</span> کد اتصال یک‌بارمصرف تولید کنید.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as "domestic" | "whatsapp")}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="domestic">ربات انتقال پیام‌رسان‌های داخلی</option>
            <option value="whatsapp">ربات انتقال واتس‌اپ</option>
          </select>
          <input
            type="text"
            placeholder="نام دلخواه ربات"
            value={botName}
            onChange={(e) => setBotName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void handleCreatePairing()}
            className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
          >
            تولید کد اتصال یک‌بارمصرف
          </button>
        </div>

        {oneTimeCode && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            کد یک‌بارمصرف (اعتبار ۱۵ دقیقه):{" "}
            <span className="select-all font-mono font-bold">{oneTimeCode}</span>
          </div>
        )}

        <div className="space-y-1.5">
          {pairings.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
            >
              <span className="font-medium text-slate-800">
                {p.botName} ({p.kind === "whatsapp" ? "واتس‌اپ" : "داخلی"})
              </span>
              <span className="font-mono text-slate-500">
                {p.codeHint} — {p.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            پراکسی اختصاصی و وبهوک امن (روبیکا، آیگپ، واتس‌اپ)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            برای هر کانال مقصد می‌توانید پراکسی SOCKS5/HTTP و مسیر وبهوک یکتای روبیکا تعریف کنید.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={messenger}
            onChange={(e) => setMessenger(e.target.value as "rubika" | "igap" | "whatsapp")}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="rubika">روبیکا (Metadata)</option>
            <option value="igap">آیگپ (TextSigns)</option>
            <option value="whatsapp">کانال واتس‌اپ</option>
          </select>
          <input
            type="text"
            placeholder="شناسه کانال یا شماره مقصد"
            value={targetChatId}
            onChange={(e) => setTargetChatId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="پراکسی (اختیاری، https:// یا socks5://)"
            value={proxyUrl}
            onChange={(e) => setProxyUrl(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void handleSaveBridge()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            ذخیره مقصد
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={webhookEnabled}
            onChange={(e) => setWebhookEnabled(e.target.checked)}
          />
          <span>فعال‌سازی مسیر وبهوک امن اختصاصی برای این مقصد (روبیکا)</span>
        </label>

        {message && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            {message}
          </div>
        )}

        <div className="space-y-1.5">
          {bridges.map((b) => (
            <div
              key={b.id}
              className="flex flex-col gap-1 rounded-lg border border-slate-100 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="font-medium text-slate-800">
                [{b.messenger}] {b.targetChatId}
              </span>
              {b.webhookEnabled && b.messenger === "rubika" && (
                <span className="font-mono text-[11px] text-slate-500">
                  /api/modules/messaging/rubika/webhook/{b.webhookSecretPath}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
