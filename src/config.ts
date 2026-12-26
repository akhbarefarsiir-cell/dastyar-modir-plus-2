import crypto from "node:crypto";
import "dotenv/config";

export const INSECURE_SECRET_VALUES = new Set(["", "insecure-dev-key", "change-me"]);

export interface Settings {
  port: number;
  host: string;
  environment: string;
  isProduction: boolean;
  secretKey: string;
  apiJwtAlgorithm: "HS256" | "HS384" | "HS512";
  apiJwtExpireMinutes: number;
  databaseUrl: string;
  redisUrl: string;
  transferAllowPrivateUrls: boolean;
  telegramBotToken: string;
  telegramWebhookSecret: string;
  telegramWebhookPublicUrl: string;
  appUrl: string;
  telegramApiBaseUrl: string;
  rubikaBotToken: string;
  baleBotToken: string;
  eitaaBotToken: string;
  soroushBotToken: string;
  igapBotToken: string;
  instagramAccessToken: string;
  youtubeAccessToken: string;
  aparatApiToken: string;
  tiktokAccessToken: string;
  twitterBearerToken: string;
  virastyApiToken: string;
  supportUsername: string;
  announcementChannelUsername: string;
  defaultChannelSignature: string;
  bootstrapSuperAdminTelegramId: number | null;
  abangatewayApiToken: string;
  abangatewayBaseUrl: string;
  abangatewayPublicCallbackUrl: string;
}

function parseOptionalInt(value: string | undefined): number | null {
  if (!value || value.trim() === "") return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseJwtAlgorithm(value: string | undefined): "HS256" | "HS384" | "HS512" {
  if (value === "HS384" || value === "HS512") return value;
  return "HS256";
}

function resolveTelegramApiBaseUrl(raw: string | undefined): string {
  const candidate = (raw || "https://api.telegram.org").trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "https://api.telegram.org";
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "https://api.telegram.org";
  }
}

export function loadSettings(): Settings {
  const environment = process.env.ENVIRONMENT || "development";
  const isProduction = environment.toLowerCase() === "production";
  const envSecret = process.env.SECRET_KEY ?? "";
  const telegramWebhookPublicUrl = process.env.TELEGRAM_WEBHOOK_PUBLIC_URL || "";
  const telegramWebhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || "";

  if (isProduction) {
    const problems: string[] = [];
    if (INSECURE_SECRET_VALUES.has(envSecret)) {
      problems.push("SECRET_KEY (use: openssl rand -hex 32)");
    }
    if (telegramWebhookPublicUrl && INSECURE_SECRET_VALUES.has(telegramWebhookSecret)) {
      problems.push("TELEGRAM_WEBHOOK_SECRET");
    }
    if (problems.length > 0) {
      throw new Error(
        `ENVIRONMENT=production but these are still sample values: ${problems.join(", ")}`
      );
    }
  }

  const secretKey =
    envSecret && !INSECURE_SECRET_VALUES.has(envSecret)
      ? envSecret
      : crypto.randomBytes(32).toString("hex");

  return {
    port: Number.parseInt(process.env.PORT || "3000", 10) || 3000,
    host: "0.0.0.0",
    environment,
    isProduction,
    secretKey,
    apiJwtAlgorithm: parseJwtAlgorithm(process.env.API_JWT_ALGORITHM),
    apiJwtExpireMinutes: Number.parseInt(process.env.API_JWT_EXPIRE_MINUTES || "30", 10) || 30,
    databaseUrl: process.env.DATABASE_URL || "",
    redisUrl: process.env.REDIS_URL || "",
    transferAllowPrivateUrls:
      (process.env.TRANSFER_ALLOW_PRIVATE_URLS ?? "false").toLowerCase() === "true",
    telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN || "").trim(),
    telegramWebhookSecret,
    telegramWebhookPublicUrl,
    appUrl: (process.env.APP_URL || "").trim(),
    telegramApiBaseUrl: resolveTelegramApiBaseUrl(process.env.TELEGRAM_API_BASE_URL),
    rubikaBotToken: process.env.RUBIKA_BOT_TOKEN || "",
    baleBotToken: process.env.BALE_BOT_TOKEN || "",
    eitaaBotToken: process.env.EITAA_BOT_TOKEN || "",
    soroushBotToken: process.env.SOROUSH_BOT_TOKEN || "",
    igapBotToken: process.env.IGAP_BOT_TOKEN || "",
    instagramAccessToken: process.env.INSTAGRAM_ACCESS_TOKEN || "",
    youtubeAccessToken: process.env.YOUTUBE_ACCESS_TOKEN || "",
    aparatApiToken: process.env.APARAT_API_TOKEN || "",
    tiktokAccessToken: process.env.TIKTOK_ACCESS_TOKEN || "",
    twitterBearerToken: process.env.TWITTER_BEARER_TOKEN || "",
    virastyApiToken: process.env.VIRASTY_API_TOKEN || "",
    supportUsername: process.env.SUPPORT_USERNAME || "",
    announcementChannelUsername: process.env.ANNOUNCEMENT_CHANNEL_USERNAME || "",
    defaultChannelSignature: process.env.DEFAULT_CHANNEL_SIGNATURE || "",
    bootstrapSuperAdminTelegramId: parseOptionalInt(process.env.BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID),
    abangatewayApiToken: process.env.ABANGATEWAY_API_TOKEN || "",
    abangatewayBaseUrl: process.env.ABANGATEWAY_BASE_URL || "https://abangateway.ir",
    abangatewayPublicCallbackUrl: process.env.ABANGATEWAY_PUBLIC_CALLBACK_URL || "",
  };
}

export const settings = loadSettings();
