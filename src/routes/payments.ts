import { Router, type Request, type Response } from "express";
import { checkRateLimit } from "../core/rateLimit.js";
import { verifyAbanGatewayCallback } from "../modules/payments/abangateway.service.js";

export const paymentsRouter = Router();

paymentsRouter.post("/abangateway/callback", async (req: Request, res: Response) => {
  const clientKey = String(req.ip || req.socket.remoteAddress || "unknown").slice(0, 80);
  const rate = checkRateLimit(clientKey, {
    namespace: "rate_limits_payments_callback",
    windowMs: 60_000,
    maxRequests: 30,
  });
  if (!rate.allowed) {
    res.status(429).json({
      ok: false,
      error: "تعداد درخواست‌های بازگشت درگاه بیش از حد مجاز است؛ کمی بعد تلاش کنید.",
    });
    return;
  }

  const result = await verifyAbanGatewayCallback({
    invoiceCode: String(req.body?.order_id || req.query?.order_id || ""),
    authority: String(req.body?.authority || req.body?.token || req.query?.authority || ""),
    trackingCode: String(req.body?.tracking_code || req.body?.ref_id || ""),
    status: String(req.body?.status || req.query?.status || ""),
  });
  res.status(result.ok ? 200 : 400).json(result);
});

