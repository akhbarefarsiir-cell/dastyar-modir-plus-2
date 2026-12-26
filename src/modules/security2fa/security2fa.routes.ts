/**
 * @file src/modules/security2fa/security2fa.routes.ts
 * @summary مسیرهای API ماژول تأیید دومرحله‌ای (`security2faModule`).
 * @description
 * عملیات مشاهده وضعیت، شروع راه‌اندازی، تأیید و فعال‌سازی، صدور توکن نشست امن و
 * غیرفعال‌سازی TOTP را زیر مسیر `/api/modules/2fa` مدیریت می‌کند.
 */
import { Router, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import {
  beginTwoFactorSetup,
  confirmTwoFactorSetup,
  countEnabledTwoFactorUsers,
  disableTwoFactor,
  getTwoFactorStatus,
  verifyTwoFactorAndIssueStepUp,
} from "./totp.service.js";

function createRouter() {
  const router = Router();

  router.get("/status", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    res.json({ ok: true, ...getTwoFactorStatus(user.uid) });
  });

  router.post("/setup", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const setup = beginTwoFactorSetup(user.uid, user.email || user.uid);
    res.json({ ok: true, ...setup });
  });

  router.post("/confirm", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = confirmTwoFactorSetup(user.uid, code);
    res.status(result.ok ? 200 : 400).json(result);
  });

  router.post("/verify", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = verifyTwoFactorAndIssueStepUp(user.uid, code);
    res.status(result.ok ? 200 : 400).json(result);
  });

  router.post("/disable", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = disableTwoFactor(user.uid, code);
    res.status(result.ok ? 200 : 400).json(result);
  });

  return router;
}

export const security2faModule: PlatformModule = {
  id: "security2fa",
  label: "تأیید دومرحله‌ای (TOTP)",
  description: "امنیت دومرحله‌ای استاندارد با اپلیکیشن‌های Authenticator، کدهای بازیابی و نشست امن.",
  basePath: "/api/modules/2fa",
  createRouter,
  health: () => ({
    id: "security2fa",
    label: "TOTP 2FA",
    status: "ok",
    detail: `${countEnabledTwoFactorUsers()} حساب فعال`,
  }),
};
