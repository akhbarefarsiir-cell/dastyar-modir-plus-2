/**
 * @file src/modules/messaging/messaging.routes.ts
 * @summary مسیرهای API ماژول پیام‌رسان‌های روبیکا، آیگپ و واتس‌اپ (`messagingModule`).
 * @description
 * مدیریت پراکسی/مقصدها، پیش‌نمایش تبدیل فرمت Metadata/TextSigns و دریافت وبهوک
 * اختصاصی روبیکا را زیر مسیر `/api/modules/messaging` ارائه می‌دهد.
 */
import { Router, type Request, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import { htmlToIgapTextSigns } from "./igap.adapter.js";
import {
  listBridgeConfigs,
  matchRubikaWebhookSecret,
  saveBridgeConfig,
} from "./messaging.service.js";
import { htmlToRubikaMetadata } from "./rubika.adapter.js";

function createRouter() {
  const router = Router();

  router.get("/bridges", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = String(req.query.workspaceId || "").trim();
    if (!workspaceId) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری الزامی است." });
      return;
    }
    res.json({
      ok: true,
      bridges: listBridgeConfigs(workspaceId, user.uid, user.isAdmin),
    });
  });

  router.post("/bridges", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const messenger = req.body?.messenger;
    if (messenger !== "rubika" && messenger !== "igap" && messenger !== "whatsapp") {
      res.status(400).json({ ok: false, error: "نوع پیام‌رسان باید rubika، igap یا whatsapp باشد." });
      return;
    }
    const workspaceId = String(req.body?.workspaceId || "").trim();
    if (!workspaceId) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری الزامی است." });
      return;
    }
    const result = saveBridgeConfig({
      workspaceId,
      ownerUid: user.uid,
      messenger,
      targetChatId: String(req.body?.targetChatId || ""),
      label: String(req.body?.label || ""),
      proxyUrl: typeof req.body?.proxyUrl === "string" ? req.body.proxyUrl : "",
      webhookEnabled: Boolean(req.body?.webhookEnabled),
    });
    res.status(result.ok ? 201 : 400).json(result);
  });

  router.post("/preview-format", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const html = typeof req.body?.html === "string" ? req.body.html.slice(0, 4096) : "";
    res.json({
      ok: true,
      rubika: htmlToRubikaMetadata(html),
      igap: htmlToIgapTextSigns(html),
    });
  });

  // Secret-path webhook for Rubika per destination (constant-time-safe unique token path)
  router.post("/rubika/webhook/:secretPath", (req: Request, res: Response) => {
    const secretPath = String(req.params.secretPath || "");
    const match = matchRubikaWebhookSecret(secretPath);
    if (!match) {
      res.status(404).json({ ok: false, error: "مسیر وبهوک نامعتبر یا غیرفعال است." });
      return;
    }
    res.json({
      ok: true,
      accepted: true,
      destinationId: match.id,
      receivedAt: new Date().toISOString(),
    });
  });

  return router;
}

export const messagingModule: PlatformModule = {
  id: "messaging",
  label: "آداپتورهای روبیکا، آیگپ و پراکسی",
  description: "تبدیل فرمت Metadata روبیکا، TextSigns آیگپ، تنظیم پراکسی اختصاصی و وبهوک امن هر مقصد.",
  basePath: "/api/modules/messaging",
  createRouter,
  health: () => ({ id: "messaging", label: "Rubika / iGap", status: "ok", detail: "آماده" }),
};
