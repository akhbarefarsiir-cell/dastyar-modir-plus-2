/**
 * @file src/routes/studio/relays.routes.ts
 * @summary مسیرهای مدیریت و آزمایش اعتبارنامه‌های پیام‌رسان‌های داخلی و شبکه‌های اجتماعی.
 * @description
 * از `src/routes/studio.ts` تفکیک شده است تا تنظیم و تست رله‌ها مستقل و قابل نگهداری باشد؛
 * بدون تغییر هیچ مسیر API (متصل با `studioRouter.use(relaysSubRouter)`).
 */
import { Router, type Response } from "express";
import {
  requireFirebaseAdmin,
  requireFirebaseAuth,
  type FirebaseAuthRequest,
} from "../../firebaseAuth.js";
import {
  DOMESTIC_MESSENGERS,
  safeExternalUrl,
  SOCIAL_PLATFORMS,
  type DomesticMessengerKey,
  type SocialPlatformKey,
} from "../../shared/studio.js";
import {
  getRelayCredentialsSummary,
  getRelayTokenConfigured,
  getSocialCredentialsSummary,
  getSocialTokenConfigured,
  setRelayCredentials,
  setSocialCredentials,
  testDomesticRelayConnection,
  testSocialConnection,
} from "../../telegramRuntime.js";

export const relaysSubRouter = Router();

export function isValidDomesticMessenger(value: unknown): value is DomesticMessengerKey {
  return typeof value === "string" && (DOMESTIC_MESSENGERS as string[]).includes(value);
}

export function isValidSocialPlatform(value: unknown): value is SocialPlatformKey {
  return typeof value === "string" && (SOCIAL_PLATFORMS as string[]).includes(value);
}

export function buildSocialConfiguredMap(): Record<SocialPlatformKey, boolean> {
  return {
    instagram: getSocialTokenConfigured("instagram"),
    youtube: getSocialTokenConfigured("youtube"),
    aparat: getSocialTokenConfigured("aparat"),
    tiktok: getSocialTokenConfigured("tiktok"),
    twitter: getSocialTokenConfigured("twitter"),
    virasty: getSocialTokenConfigured("virasty"),
  };
}

// Masked server-side domestic messenger gateway credentials (admin only; never leaks raw tokens)
relaysSubRouter.get("/relays/credentials", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, credentials: getRelayCredentialsSummary() });
});

relaysSubRouter.post("/relays/credentials", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  if (!isValidDomesticMessenger(key)) {
    res.status(422).json({ ok: false, error: "پیام‌رسان انتخاب‌شده معتبر نیست." });
    return;
  }

  const clearToken = req.body?.clearToken === true;
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : undefined;
  const relayUrlRaw = typeof req.body?.relayUrl === "string" ? req.body.relayUrl.trim() : undefined;

  if (token && token.length > 300) {
    res.status(422).json({ ok: false, error: "طول توکن بیش از حد مجاز است." });
    return;
  }
  if (relayUrlRaw && safeExternalUrl(relayUrlRaw) === null) {
    res.status(422).json({
      ok: false,
      error: "نشانی سرویس انتقال (Worker URL) باید یک آدرس معتبر https:// یا http:// باشد.",
    });
    return;
  }

  const credential = setRelayCredentials(key, {
    token,
    clearToken,
    relayUrl: relayUrlRaw,
  });

  res.json({
    ok: true,
    credential,
    relaysConfigured: {
      rubika: getRelayTokenConfigured("rubika"),
      bale: getRelayTokenConfigured("bale"),
      eitaa: getRelayTokenConfigured("eitaa"),
      soroush: getRelayTokenConfigured("soroush"),
      igap: getRelayTokenConfigured("igap"),
    },
  });
});

relaysSubRouter.post("/relays/test", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  const target = typeof req.body?.target === "string" ? req.body.target.trim() : "";
  if (!isValidDomesticMessenger(key)) {
    res.status(422).json({ ok: false, error: "پیام‌رسان انتخاب‌شده معتبر نیست." });
    return;
  }
  if (!target || target.length > 120) {
    res.status(422).json({ ok: false, error: "شناسه کانال مقصد در پیام‌رسان را وارد کنید." });
    return;
  }

  const outcome = await testDomesticRelayConnection({ key, target });
  res.status(outcome.ok ? 200 : 400).json({ ok: outcome.ok, outcome });
});

// Masked server-side social & video platform credentials (admin only; never leaks raw tokens)
relaysSubRouter.get("/social/credentials", requireFirebaseAdmin, (_req: FirebaseAuthRequest, res: Response) => {
  res.json({ ok: true, credentials: getSocialCredentialsSummary() });
});

relaysSubRouter.post("/social/credentials", requireFirebaseAdmin, (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  if (!isValidSocialPlatform(key)) {
    res.status(422).json({ ok: false, error: "پلتفرم انتخاب‌شده معتبر نیست." });
    return;
  }

  const clearToken = req.body?.clearToken === true;
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : undefined;
  const relayUrlRaw = typeof req.body?.relayUrl === "string" ? req.body.relayUrl.trim() : undefined;

  if (token && token.length > 500) {
    res.status(422).json({ ok: false, error: "طول توکن بیش از حد مجاز است." });
    return;
  }
  if (relayUrlRaw && safeExternalUrl(relayUrlRaw) === null) {
    res.status(422).json({
      ok: false,
      error: "نشانی سرویس انتقال (Worker URL) باید یک آدرس معتبر https:// یا http:// باشد.",
    });
    return;
  }

  const credential = setSocialCredentials(key, {
    token,
    clearToken,
    relayUrl: relayUrlRaw,
  });

  res.json({
    ok: true,
    credential,
    socialConfigured: buildSocialConfiguredMap(),
  });
});

relaysSubRouter.post("/social/test", requireFirebaseAuth, async (req: FirebaseAuthRequest, res: Response) => {
  const key = req.body?.key;
  const target = typeof req.body?.target === "string" ? req.body.target.trim() : "";
  if (!isValidSocialPlatform(key)) {
    res.status(422).json({ ok: false, error: "پلتفرم انتخاب‌شده معتبر نیست." });
    return;
  }
  if (!target || target.length > 160) {
    res.status(422).json({ ok: false, error: "شناسه مقصد در پلتفرم را وارد کنید." });
    return;
  }

  const outcome = await testSocialConnection({ key, target });
  res.status(outcome.ok ? 200 : 400).json({ ok: outcome.ok, outcome });
});
