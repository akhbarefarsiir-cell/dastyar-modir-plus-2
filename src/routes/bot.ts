import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { settings } from "../config.js";
import {
  handleTelegramUpdate,
  hasValidWebhookSecret,
  resolveWebhookEndpointUrl,
  resolveWebhookSecret,
} from "../telegramRuntime.js";

export const botRouter = Router();

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

botRouter.post("/webhook", async (req: Request, res: Response) => {
  if (!settings.telegramBotToken || !resolveWebhookEndpointUrl() || !hasValidWebhookSecret()) {
    res.status(404).json({ detail: "webhook mode is not enabled" });
    return;
  }

  const provided = req.header("x-telegram-bot-api-secret-token") || "";
  if (!safeTokenEquals(provided, resolveWebhookSecret())) {
    res.status(401).json({ detail: "invalid secret token" });
    return;
  }

  try {
    await handleTelegramUpdate(req.body ?? {});
  } catch (err) {
    console.error("[dastyar] Telegram webhook handler error:", err);
  }
  res.json({ ok: true });
});
