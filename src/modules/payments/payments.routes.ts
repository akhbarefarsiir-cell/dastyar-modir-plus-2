/**
 * @file src/modules/payments/payments.routes.ts
 * @summary مسیرهای API ماژول پرداخت و تعریف `paymentsModule` برای ثبت در رجیستری.
 * @description
 * مسیرهای بررسی وضعیت درگاه، فهرست فاکتورها، ساخت سفارش جدید و دریافت Callback
 * آبان‌گیت‌وی را زیر `/api/modules/payments` ارائه می‌دهد.
 */
import { Router, type Request, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import {
  createAbanGatewayOrder,
  isAbanGatewayConfigured,
  listOrdersForUser,
  verifyAbanGatewayCallback,
} from "./abangateway.service.js";

function createRouter() {
  const router = Router();

  router.get("/status", requireFirebaseAuth, (_req: FirebaseAuthRequest, res: Response) => {
    res.json({
      ok: true,
      gateway: "abangateway",
      configured: isAbanGatewayConfigured(),
    });
  });

  router.get("/orders", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    res.json({
      ok: true,
      orders: listOrdersForUser(user.uid, user.isAdmin),
    });
  });

  router.post("/orders", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = typeof req.body?.workspaceId === "string" ? req.body.workspaceId.trim() : "";
    const planId = typeof req.body?.planId === "string" ? req.body.planId.trim() : "";
    const planName = typeof req.body?.planName === "string" ? req.body.planName.trim() : "";
    const amountToman = Number(req.body?.amountToman ?? 0);

    if (!workspaceId || !planId || !planName) {
      res.status(400).json({ ok: false, error: "اطلاعات فضای کاری و پلن الزامی است." });
      return;
    }

    const result = await createAbanGatewayOrder({
      workspaceId,
      ownerUid: user.uid,
      planId,
      planName,
      amountToman,
      description: typeof req.body?.description === "string" ? req.body.description : undefined,
    });

    res.status(result.ok ? 201 : 400).json(result);
  });

  router.post("/abangateway/callback", async (req: Request, res: Response) => {
    const result = await verifyAbanGatewayCallback({
      invoiceCode: String(req.body?.order_id || req.query?.order_id || ""),
      authority: String(req.body?.authority || req.body?.token || req.query?.authority || ""),
      trackingCode: String(req.body?.tracking_code || req.body?.ref_id || ""),
      status: String(req.body?.status || req.query?.status || ""),
    });
    res.status(result.ok ? 200 : 400).json(result);
  });

  return router;
}

export const paymentsModule: PlatformModule = {
  id: "payments",
  label: "درگاه پرداخت آبان‌گیت‌وی",
  description: "ساخت فاکتور، ثبت شناسه رهگیری، تأیید سمت سرور و جلوگیری از ثبت تکراری پرداخت.",
  basePath: "/api/modules/payments",
  createRouter,
  health: () => ({
    id: "payments",
    label: "AbanGateway",
    status: isAbanGatewayConfigured() ? "ok" : "unconfigured",
    detail: isAbanGatewayConfigured() ? "متصل" : "نیازمند ABANGATEWAY_API_TOKEN",
  }),
};
