/**
 * @file src/modules/transferBots/transferBots.routes.ts
 * @summary مسیرهای API اتصال ربات‌های انتقال داخلی و واتس‌اپ (`transferBotsModule`).
 * @description
 * امکان مشاهده، ساخت کد اتصال یک‌بارمصرف، تأیید (Claim) و لغو اتصال ربات‌های انتقال
 * را زیر مسیر `/api/modules/transfer-bots` فراهم می‌کند.
 */
import { Router, type Request, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import {
  consumePairingCode,
  createPairingCode,
  listPairings,
  revokePairing,
  type TransferBotKind,
} from "./transferBots.service.js";

function createRouter() {
  const router = Router();

  router.get("/pairings", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = String(req.query.workspaceId || "").trim();
    if (!workspaceId) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری الزامی است." });
      return;
    }
    res.json({
      ok: true,
      pairings: listPairings(workspaceId, user.uid, user.isAdmin),
    });
  });

  router.post("/pairings", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = String(req.body?.workspaceId || "").trim();
    if (!workspaceId) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری الزامی است." });
      return;
    }
    const kind: TransferBotKind = req.body?.kind === "whatsapp" ? "whatsapp" : "domestic";
    const result = createPairingCode({
      workspaceId,
      ownerUid: user.uid,
      kind,
      botName: String(req.body?.botName || ""),
      endpointUrl: typeof req.body?.endpointUrl === "string" ? req.body.endpointUrl : "",
    });
    res.status(result.ok ? 201 : 400).json(result);
  });

  router.post("/pairings/claim", (req: Request, res: Response) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = consumePairingCode(code);
    res.status(result.ok ? 200 : 400).json(result);
  });

  router.delete("/pairings/:id", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const result = revokePairing(String(req.params.id), user.uid, user.isAdmin);
    res.status(result.ok ? 200 : 404).json(result);
  });

  return router;
}

export const transferBotsModule: PlatformModule = {
  id: "transferBots",
  label: "ربات‌های انتقال داخلی و واتس‌اپ",
  description: "تولید کد اتصال یک‌بارمصرف برای domestic-messenger-transfer-bot و whatsapp-transfer-bot.",
  basePath: "/api/modules/transfer-bots",
  createRouter,
  health: () => ({ id: "transferBots", label: "Transfer Bots", status: "ok", detail: "فعال" }),
};
