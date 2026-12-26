/**
 * @file src/client/modules/PaymentsCard.tsx
 * @summary کارت رابط کاربری درگاه پرداخت آبان‌گیت‌وی (AbanGateway).
 * @description
 * انتخاب پلن، ایجاد فاکتور سمت سرور و نمایش تاریخچه سفارش‌ها و کدهای رهگیری را
 * درون تب «تنظیمات و اشتراک ← درگاه پرداخت» ارائه می‌دهد.
 */
import React, { useEffect, useState } from "react";
import { authedFetch } from "../firebase";

interface OrderItem {
  id: string;
  invoiceCode: string;
  planName: string;
  amountToman: number;
  status: string;
  trackingCode: string;
  paymentUrl: string;
  createdAt: string;
}

export const PaymentsCard: React.FC<{
  workspaceId: string;
  plans: Array<{ id: string; name: string; priceToman: number }>;
}> = ({ workspaceId, plans }) => {
  const [configured, setConfigured] = useState(false);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState(plans[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    try {
      const [statusRes, ordersRes] = await Promise.all([
        authedFetch("/api/modules/payments/status"),
        authedFetch("/api/modules/payments/orders"),
      ]);
      if (statusRes.ok) {
        const s = (await statusRes.json()) as { configured?: boolean };
        setConfigured(Boolean(s.configured));
      }
      if (ordersRes.ok) {
        const o = (await ordersRes.json()) as { orders?: OrderItem[] };
        setOrders(o.orders ?? []);
      }
    } catch {
      // Ignore transient errors.
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreateOrder = async () => {
    const plan = plans.find((p) => p.id === selectedPlanId) ?? plans[0];
    if (!plan) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await authedFetch("/api/modules/payments/orders", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          planId: plan.id,
          planName: plan.name,
          amountToman: Math.max(1000, plan.priceToman || 1000),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; order?: OrderItem };
      setMessage(
        data.ok
          ? data.error || `فاکتور ${data.order?.invoiceCode || ""} ثبت شد.`
          : data.error || "ثبت فاکتور انجام نشد."
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">درگاه پرداخت آبان‌گیت‌وی (AbanGateway)</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            ساخت فاکتور، ثبت شناسه رهگیری و تأیید خودکار سمت سرور با محافظت در برابر ثبت تکراری.
          </p>
        </div>
        <span className="text-xs font-semibold text-slate-600">
          {configured ? "درگاه متصل" : "در انتظار تنظیم کلید در سرور"}
        </span>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1 text-xs font-semibold text-slate-700">
          انتخاب پلن
          <select
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.priceToman.toLocaleString("fa-IR")} تومان
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy || plans.length === 0}
          onClick={() => void handleCreateOrder()}
          className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {busy ? "در حال ثبت..." : "ایجاد فاکتور آبان‌گیت‌وی"}
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {message}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2 font-semibold">شماره فاکتور</th>
              <th className="py-2 font-semibold">پلن</th>
              <th className="py-2 font-semibold">مبلغ</th>
              <th className="py-2 font-semibold">وضعیت</th>
              <th className="py-2 font-semibold">کد رهگیری</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-400">
                  هنوز فاکتوری ثبت نشده است.
                </td>
              </tr>
            ) : (
              orders.map((order) => (
                <tr key={order.id} className="border-b border-slate-100">
                  <td className="py-2 font-mono text-slate-800">{order.invoiceCode}</td>
                  <td className="py-2 text-slate-700">{order.planName}</td>
                  <td className="py-2 text-slate-700">
                    {order.amountToman.toLocaleString("fa-IR")} تومان
                  </td>
                  <td className="py-2 font-semibold text-slate-700">{order.status}</td>
                  <td className="py-2 font-mono text-slate-500">{order.trackingCode || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
