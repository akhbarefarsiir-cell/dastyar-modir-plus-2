import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { INSECURE_SECRET_VALUES, settings } from "../config.js";

export const botRouter = Router();

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

botRouter.post("/webhook", (req: Request, res: Response) => {
  if (
    !settings.telegramWebhookPublicUrl ||
    INSECURE_SECRET_VALUES.has(settings.telegramWebhookSecret)
  ) {
    res.status(404).json({ detail: "webhook mode is not enabled" });
    return;
  }

  const provided = req.header("x-telegram-bot-api-secret-token") || "";
  if (!safeTokenEquals(provided, settings.telegramWebhookSecret)) {
    res.status(401).json({ detail: "invalid secret token" });
    return;
  }

  res.status(501).json({
    error: "Not yet migrated",
    detail: "Telegram aiogram bot webhook dispatcher was not migrated from Python.",
  });
});
