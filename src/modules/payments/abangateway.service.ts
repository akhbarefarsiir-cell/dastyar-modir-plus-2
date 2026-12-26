/**
 * @file src/modules/payments/abangateway.service.ts
 * @summary منطق اصلی درگاه پرداخت آبان‌گیت‌وی (AbanGateway).
 * @description
 * سفارش‌ها را پیش از انتقال به درگاه ذخیره می‌کند، درخواست پرداخت می‌سازد و در Callback
 * تراکنش را سمت سرور با API درگاه Verify می‌کند. با محافظت یکتایی (Idempotency) مانع
 * ثبت یا فعال‌سازی تکراری یک سفارش پرداخت‌شده می‌شود.
 */
import crypto from "node:crypto";
import { settings } from "../../config.js";
import { validateSafeHttpUrl } from "../../core/network.js";
import { readNamespace, writeNamespace } from "../../core/persistence.js";

export type PaymentOrderStatus = "PENDING" | "PAID" | "FAILED" | "CANCELLED";

export interface PaymentOrder {
  id: string;
  invoiceCode: string;
  workspaceId: string;
  ownerUid: string;
  planId: string;
  planName: string;
  amountToman: number;
  gateway: "abangateway";
  authority: string;
  trackingCode: string;
  status: PaymentOrderStatus;
  paymentUrl: string;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
}

const NAMESPACE = "payments_orders";

function getOrders(): PaymentOrder[] {
  return readNamespace<PaymentOrder[]>(NAMESPACE, []);
}

function saveOrders(orders: PaymentOrder[]): void {
  writeNamespace(NAMESPACE, orders.slice(0, 500));
}

export function isAbanGatewayConfigured(): boolean {
  return settings.abangatewayApiToken.trim().length > 0;
}

export function listOrdersForUser(ownerUid: string, isAdmin: boolean): PaymentOrder[] {
  const all = getOrders();
  return isAdmin ? all : all.filter((order) => order.ownerUid === ownerUid);
}

export async function createAbanGatewayOrder(input: {
  workspaceId: string;
  ownerUid: string;
  planId: string;
  planName: string;
  amountToman: number;
  description?: string;
}): Promise<{ ok: boolean; order?: PaymentOrder; error?: string }> {
  const amount = Math.round(Number(input.amountToman));
  if (!Number.isFinite(amount) || amount < 1000 || amount > 500_000_000) {
    return { ok: false, error: "مبلغ پرداخت باید بین ۱٬۰۰۰ تا ۵۰۰٬۰۰۰٬۰۰۰ تومان باشد." };
  }

  const now = new Date().toISOString();
  const id = `pay_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const invoiceCode = `DM-${Date.now().toString(36).toUpperCase()}`;

  const order: PaymentOrder = {
    id,
    invoiceCode,
    workspaceId: input.workspaceId,
    ownerUid: input.ownerUid,
    planId: input.planId,
    planName: input.planName.slice(0, 80),
    amountToman: amount,
    gateway: "abangateway",
    authority: "",
    trackingCode: "",
    status: "PENDING",
    paymentUrl: "",
    createdAt: now,
    updatedAt: now,
    paidAt: null,
  };

  if (!isAbanGatewayConfigured()) {
    const orders = getOrders();
    orders.unshift(order);
    saveOrders(orders);
    return {
      ok: true,
      order,
      error: "توکن درگاه ABANGATEWAY_API_TOKEN تنظیم نشده است؛ فاکتور به‌صورت در انتظار ذخیره شد.",
    };
  }

  const baseCheck = validateSafeHttpUrl(settings.abangatewayBaseUrl, { allowHttp: false });
  if (!baseCheck.ok || !baseCheck.url) {
    return { ok: false, error: baseCheck.error || "نشانی درگاه آبان‌گیت‌وی نامعتبر است." };
  }

  const callbackUrl =
    settings.abangatewayPublicCallbackUrl.trim() ||
    (settings.appUrl ? `${settings.appUrl.replace(/\/+$/, "")}/payments/abangateway/callback` : "");

  if (!callbackUrl) {
    return { ok: false, error: "نشانی بازگشت درگاه (ABANGATEWAY_PUBLIC_CALLBACK_URL) تنظیم نشده است." };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const endpoint = new URL("/api/v1/request", baseCheck.url).toString();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.abangatewayApiToken.trim()}`,
      },
      body: JSON.stringify({
        amount_toman: amount,
        order_id: invoiceCode,
        callback_url: callbackUrl,
        description: (input.description || `خرید پلن ${input.planName}`).slice(0, 200),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const payload = (await res.json().catch(() => ({}))) as {
      authority?: string;
      token?: string;
      payment_url?: string;
      url?: string;
      message?: string;
    };

    if (!res.ok) {
      order.status = "FAILED";
      const orders = getOrders();
      orders.unshift(order);
      saveOrders(orders);
      return { ok: false, error: payload.message || `خطای درگاه آبان‌گیت‌وی (${res.status})` };
    }

    order.authority = String(payload.authority || payload.token || invoiceCode).slice(0, 128);
    order.paymentUrl = String(payload.payment_url || payload.url || "").slice(0, 500);
    const orders = getOrders();
    orders.unshift(order);
    saveOrders(orders);
    return { ok: true, order };
  } catch {
    return { ok: false, error: "خطای ارتباط با سرور آبان‌گیت‌وی." };
  }
}

export async function verifyAbanGatewayCallback(params: {
  invoiceCode?: string;
  authority?: string;
  trackingCode?: string;
  status?: string;
}): Promise<{ ok: boolean; alreadyProcessed?: boolean; order?: PaymentOrder; error?: string }> {
  const invoiceCode = (params.invoiceCode || "").trim();
  const authority = (params.authority || "").trim();
  const trackingCode = (params.trackingCode || "").trim().slice(0, 120);
  const orders = getOrders();

  const order = orders.find(
    (item) =>
      (invoiceCode && item.invoiceCode === invoiceCode) ||
      (authority && item.authority === authority)
  );

  if (!order) {
    return { ok: false, error: "سفارش پرداخت متناظر یافت نشد." };
  }

  // Idempotent guard: never credit or transition a settled order twice.
  if (order.status === "PAID") {
    return { ok: true, alreadyProcessed: true, order };
  }

  if (params.status && ["cancel", "cancelled", "failed", "nok"].includes(params.status.toLowerCase())) {
    order.status = "CANCELLED";
    order.updatedAt = new Date().toISOString();
    saveOrders(orders);
    return { ok: false, order, error: "پرداخت توسط کاربر لغو یا ناموفق شد." };
  }

  if (!isAbanGatewayConfigured()) {
    return { ok: false, error: "تأیید خودکار پرداخت بدون ABANGATEWAY_API_TOKEN مجاز نیست." };
  }

  const baseCheck = validateSafeHttpUrl(settings.abangatewayBaseUrl, { allowHttp: false });
  if (!baseCheck.ok || !baseCheck.url) {
    return { ok: false, error: baseCheck.error || "نشانی درگاه آبان‌گیت‌وی نامعتبر است." };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const endpoint = new URL("/api/v1/verify", baseCheck.url).toString();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.abangatewayApiToken.trim()}`,
      },
      body: JSON.stringify({
        authority: authority || order.authority,
        order_id: order.invoiceCode,
        amount_toman: order.amountToman,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      verified?: boolean;
      status?: string;
      tracking_code?: string;
      ref_id?: string;
      message?: string;
    };

    const verified =
      res.ok &&
      (payload.verified === true ||
        payload.ok === true ||
        String(payload.status || "").toUpperCase() === "PAID");

    const now = new Date().toISOString();
    order.updatedAt = now;
    if (!verified) {
      order.status = "FAILED";
      saveOrders(orders);
      return { ok: false, order, error: payload.message || "تأیید تراکنش توسط درگاه رد شد." };
    }

    order.status = "PAID";
    order.paidAt = now;
    order.trackingCode = String(payload.tracking_code || payload.ref_id || trackingCode).slice(0, 120);
    saveOrders(orders);
    return { ok: true, order };
  } catch {
    return { ok: false, error: "خطای ارتباط در هنگام تأیید پرداخت با آبان‌گیت‌وی." };
  }
}
