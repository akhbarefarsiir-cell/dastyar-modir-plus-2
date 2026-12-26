/**
 * @file src/routes/studio/telegramAdmin.routes.ts
 * @summary مسیرهای مدیریت اتصال ربات تلگرام (وضعیت، هویت ربات، Polling، Webhook و بررسی کانال).
 * @description
 * از `src/routes/studio.ts` تفکیک شده است تا منطق وضعیت و اتصال ربات تلگرام مستقل باشد؛
 * بدون تغییر هیچ مسیر API (متصل با `studioRouter.use(telegramAdminSubRouter)`).
 */
import { Router, type Request, type Response } from "express";
import { settings } from "../../config.js";
import {
  requireFirebaseAdmin,
  requireFirebaseAuth,
  type FirebaseAuthRequest,
} from "../../firebaseAuth.js";
import { DEFAULT_BOT_USERNAME, isValidTelegramChatId } from "../../shared/studio.js";
import {
  callTelegramApi,
  getDefaultRoutingMode,
  getForumTopicBindings,
  getPollingStatus,
  getRelayTokenConfigured,
  getRuntimeConfig,
  getWebhookSecretInfo,
  getWebhookUrlInfo,
  isAuthProtectedPreviewUrl,
  resolveWebhookEndpointUrl,
  resolveWebhookSecret,
  startTelegramPolling,
  stopTelegramPolling,
  syncTelegramBotCommands,
} from "../../telegramRuntime.js";
import { buildSocialConfiguredMap } from "./relays.routes.js";

export const telegramAdminSubRouter = Router();

// Public read-only status (never leaks tokens or secrets)
telegramAdminSubRouter.get("/telegram/status", (_req: Request, res: Response) => {
  let apiHost = "api.telegram.org";
  try {
    apiHost = new URL(settings.telegramApiBaseUrl).host;
  } catch {
    apiHost = "api.telegram.org";
  }

  const configuredBotUsername = (getRuntimeConfig().botUsername || DEFAULT_BOT_USERNAME).replace(/^@/, "");
  const webhookUrlInfo = getWebhookUrlInfo();
  const webhookSecretInfo = getWebhookSecretInfo();
  res.json({
    configured: settings.telegramBotToken.length > 0,
    defaultBotUsername: configuredBotUsername,
    apiHost,
    webhookUrlConfigured: webhookUrlInfo.url !== null,
    resolvedWebhookUrl: webhookUrlInfo.url,
    webhookUrlSource: webhookUrlInfo.source,
    isPreviewUrl: isAuthProtectedPreviewUrl(webhookUrlInfo.url),
    webhookSecretConfigured: webhookSecretInfo.source !== "none",
    webhookSecretSource: webhookSecretInfo.source,
    channelsCount: getRuntimeConfig().channels.length,
    forumBindingsCount: getForumTopicBindings().length,
    defaultRoutingMode: getDefaultRoutingMode(),
    polling: getPollingStatus(),
    relaysConfigured: {
      rubika: getRelayTokenConfigured("rubika"),
      bale: getRelayTokenConfigured("bale"),
      eitaa: getRelayTokenConfigured("eitaa"),
      soroush: getRelayTokenConfigured("soroush"),
      igap: getRelayTokenConfigured("igap"),
    },
    socialConfigured: buildSocialConfiguredMap(),
  });
});

// Live Bot identity + webhook status via real Telegram Bot API (requires signed-in user)
telegramAdminSubRouter.get(
  "/telegram/me",
  requireFirebaseAuth,
  async (_req: FirebaseAuthRequest, res: Response) => {
    if (!settings.telegramBotToken) {
      res.json({
        ok: true,
        configured: false,
        bot: null,
        webhook: null,
        polling: getPollingStatus(),
        isPreviewUrl: isAuthProtectedPreviewUrl(resolveWebhookEndpointUrl()),
      });
      return;
    }

    const [meRes, hookRes] = await Promise.all([
      callTelegramApi<{ id: number; first_name: string; username?: string; can_join_groups?: boolean }>(
        "getMe"
      ),
      callTelegramApi<{
        url?: string;
        pending_update_count?: number;
        last_error_message?: string;
      }>("getWebhookInfo"),
    ]);

    if (!meRes.ok || !meRes.result) {
      res.status(502).json({
        ok: false,
        error: meRes.description || "دریافت اطلاعات ربات از تلگرام ناموفق بود.",
      });
      return;
    }

    res.json({
      ok: true,
      configured: true,
      bot: {
        id: meRes.result.id,
        firstName: meRes.result.first_name,
        username: meRes.result.username || "",
        link: meRes.result.username ? `https://t.me/${meRes.result.username}` : null,
      },
      webhook:
        hookRes.ok && hookRes.result
          ? {
              url: hookRes.result.url || "",
              pendingUpdateCount: hookRes.result.pending_update_count ?? 0,
              lastErrorMessage: hookRes.result.last_error_message || "",
            }
          : null,
      polling: getPollingStatus(),
      isPreviewUrl: isAuthProtectedPreviewUrl(resolveWebhookEndpointUrl()),
    });
  }
);

// Start / stop Telegram Long Polling (admin only)
telegramAdminSubRouter.post(
  "/telegram/polling/start",
  requireFirebaseAdmin,
  async (_req: FirebaseAuthRequest, res: Response) => {
    const result = await startTelegramPolling();
    if (!result.ok) {
      res.status(502).json(result);
      return;
    }
    res.json(result);
  }
);

telegramAdminSubRouter.post(
  "/telegram/polling/stop",
  requireFirebaseAdmin,
  (_req: FirebaseAuthRequest, res: Response) => {
    stopTelegramPolling();
    res.json({ ok: true, polling: getPollingStatus() });
  }
);

// Register webhook using server-configured TELEGRAM_WEBHOOK_PUBLIC_URL + TELEGRAM_WEBHOOK_SECRET (admin only)
telegramAdminSubRouter.post(
  "/telegram/webhook/enable",
  requireFirebaseAdmin,
  async (req: FirebaseAuthRequest, res: Response) => {
    const url = resolveWebhookEndpointUrl();
    if (!url) {
      res.status(400).json({
        ok: false,
        error:
          "آدرس عمومی HTTPS برای ثبت Webhook یافت نشد. متغیر TELEGRAM_WEBHOOK_PUBLIC_URL را در Secrets قرار دهید.",
      });
      return;
    }
    if (isAuthProtectedPreviewUrl(url) && req.body?.force !== true) {
      res.status(400).json({
        ok: false,
        error:
          "آدرس فعلی پیش‌نمایش پشت صفحهٔ ورود گوگل است و تلگرام هنگام ارسال پیام خطای 302 Found می‌گیرد. در این محیط از دکمهٔ «دریافت مستقیم (Polling)» استفاده کنید یا پس از انتشار عمومی (Publish)، Webhook را فعال نمایید.",
      });
      return;
    }
    const secretToken = resolveWebhookSecret();
    if (!secretToken) {
      res.status(400).json({
        ok: false,
        error: "ابتدا توکن ربات (TELEGRAM_BOT_TOKEN) را در Settings → Secrets ذخیره کنید.",
      });
      return;
    }

    stopTelegramPolling();

    const result = await callTelegramApi("setWebhook", {
      url,
      secret_token: secretToken,
      allowed_updates: ["message", "callback_query"],
    });

    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.description });
      return;
    }
    await syncTelegramBotCommands().catch(() => false);
    res.json({ ok: true, url, polling: getPollingStatus() });
  }
);

telegramAdminSubRouter.post(
  "/telegram/webhook/disable",
  requireFirebaseAdmin,
  async (_req: FirebaseAuthRequest, res: Response) => {
    const result = await callTelegramApi("deleteWebhook", { drop_pending_updates: false });
    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.description });
      return;
    }
    res.json({ ok: true, polling: getPollingStatus() });
  }
);

// Verify a Telegram channel/chat via getChat + getChatMember
telegramAdminSubRouter.post(
  "/telegram/verify-chat",
  requireFirebaseAuth,
  async (req: FirebaseAuthRequest, res: Response) => {
    const chatId = typeof req.body?.chatId === "string" ? req.body.chatId.trim() : "";
    if (!isValidTelegramChatId(chatId)) {
      res.status(422).json({
        ok: false,
        error: "شناسه چت نامعتبر است. مثال: @channel_username یا -1001234567890",
      });
      return;
    }

    const [meRes, chatRes] = await Promise.all([
      callTelegramApi<{ id: number }>("getMe"),
      callTelegramApi<{ id: number; title?: string; username?: string; type?: string }>("getChat", {
        chat_id: chatId,
      }),
    ]);

    if (!chatRes.ok || !chatRes.result) {
      res.status(502).json({
        ok: false,
        error: chatRes.description || "کانال یافت نشد یا ربات به آن دسترسی ندارد.",
      });
      return;
    }

    let botStatus = "unknown";
    if (meRes.ok && meRes.result?.id) {
      const memberRes = await callTelegramApi<{ status?: string }>("getChatMember", {
        chat_id: chatRes.result.id,
        user_id: meRes.result.id,
      });
      if (memberRes.ok && memberRes.result?.status) {
        botStatus = memberRes.result.status;
      }
    }

    res.json({
      ok: true,
      chat: {
        id: String(chatRes.result.id),
        title: chatRes.result.title || chatRes.result.username || chatId,
        username: chatRes.result.username || "",
        type: chatRes.result.type || "channel",
        botStatus,
        isAdmin: botStatus === "administrator" || botStatus === "creator",
      },
    });
  }
);
