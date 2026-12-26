/**
 * @file src/client/modules/Security2FACard.tsx
 * @summary کارت رابط کاربری تأیید دومرحله‌ای (TOTP Authenticator).
 * @description
 * راه‌اندازی کلید TOTP، تأیید کد ۶ رقمی، نمایش یک‌باره کدهای بازیابی و غیرفعال‌سازی
 * امن را درون تب «تنظیمات و اشتراک ← تأیید دومرحله‌ای» مدیریت می‌کند.
 */
import React, { useEffect, useState } from "react";
import { authedFetch } from "../firebase";

export const Security2FACard: React.FC = () => {
  const [enabled, setEnabled] = useState(false);
  const [recoveryRemaining, setRecoveryRemaining] = useState(0);
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = async () => {
    const res = await authedFetch("/api/modules/2fa/status");
    if (res.ok) {
      const data = (await res.json()) as {
        enabled?: boolean;
        recoveryCodesRemaining?: number;
      };
      setEnabled(Boolean(data.enabled));
      setRecoveryRemaining(data.recoveryCodesRemaining ?? 0);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleStartSetup = async () => {
    setBusy(true);
    setMessage(null);
    setRecoveryCodes([]);
    try {
      const res = await authedFetch("/api/modules/2fa/setup", { method: "POST" });
      const data = (await res.json()) as { secret?: string; otpauthUrl?: string };
      if (res.ok && data.secret) {
        setSetupSecret(data.secret);
        setOtpauthUrl(data.otpauthUrl || null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authedFetch("/api/modules/2fa/confirm", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        recoveryCodes?: string[];
        error?: string;
      };
      if (data.ok) {
        setRecoveryCodes(data.recoveryCodes ?? []);
        setSetupSecret(null);
        setOtpauthUrl(null);
        setCode("");
        setMessage("تأیید دومرحله‌ای با موفقیت فعال شد. کدهای بازیابی را در جای امن نگهداری کنید.");
        await loadStatus();
      } else {
        setMessage(data.error || "کد نامعتبر است.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authedFetch("/api/modules/2fa/disable", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (data.ok) {
        setCode("");
        setMessage("تأیید دومرحله‌ای غیرفعال شد.");
        await loadStatus();
      } else {
        setMessage(data.error || "کد نامعتبر است.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">تأیید دومرحله‌ای (TOTP Authenticator)</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            کلیدهای محرمانه به‌صورت رمزنگاری‌شده در سرور نگهداری می‌شوند و با Google Authenticator سازگارند.
          </p>
        </div>
        <span className={`text-xs font-semibold ${enabled ? "text-emerald-700" : "text-slate-500"}`}>
          {enabled ? `فعال (${recoveryRemaining} کد بازیابی)` : "غیرفعال"}
        </span>
      </div>

      {!enabled && !setupSecret && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleStartSetup()}
          className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          شروع راه‌اندازی TOTP
        </button>
      )}

      {setupSecret && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
          <p className="font-semibold text-slate-800">
            این کلید را در اپلیکیشن Authenticator (مثل Google Authenticator) وارد کنید:
          </p>
          <div className="select-all rounded border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-wider text-slate-900">
            {setupSecret}
          </div>
          {otpauthUrl && (
            <p className="break-all font-mono text-[11px] text-slate-500">{otpauthUrl}</p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              inputMode="numeric"
              placeholder="کد ۶ رقمی"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-40 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={busy || code.trim().length < 6}
              onClick={() => void handleConfirm()}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              تأیید و فعال‌سازی
            </button>
          </div>
        </div>
      )}

      {enabled && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="کد ۶ رقمی یا کد بازیابی"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="w-52 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={busy || !code.trim()}
            onClick={() => void handleDisable()}
            className="rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            غیرفعال‌سازی
          </button>
        </div>
      )}

      {recoveryCodes.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="mb-2 text-xs font-bold text-amber-900">کدهای بازیابی یک‌بارمصرف:</p>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs text-amber-900 sm:grid-cols-3">
            {recoveryCodes.map((rc) => (
              <div key={rc} className="rounded bg-white px-2 py-1 text-center border border-amber-200">
                {rc}
              </div>
            ))}
          </div>
        </div>
      )}

      {message && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {message}
        </div>
      )}
    </div>
  );
};
