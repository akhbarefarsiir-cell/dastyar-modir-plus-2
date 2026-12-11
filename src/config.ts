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
  telegramApiBaseUrl: string;
  rubikaBotToken: string;
  baleBotToken: string;
  eitaaBotToken: string;
  soroushBotToken: string;
  igapBotToken: string;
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

export function loadSettings(): Settings {
  const environment = process.env.ENVIRONMENT || "development";
  const isProduction = environment.toLowerCase() === "production";
  const secretKey = process.env.SECRET_KEY || "insecure-dev-key";
  const telegramWebhookPublicUrl = process.env.TELEGRAM_WEBHOOK_PUBLIC_URL || "";
  const telegramWebhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || "change-me";

  if (isProduction) {
    const problems: string[] = [];
    if (INSECURE_SECRET_VALUES.has(secretKey)) {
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
    transferAllowPrivateUrls: (process.env.TRANSFER_ALLOW_PRIVATE_URLS ?? "true").toLowerCase() !== "false",
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
    telegramWebhookSecret,
    telegramWebhookPublicUrl,
    telegramApiBaseUrl: process.env.TELEGRAM_API_BASE_URL || "https://api.telegram.org",
    rubikaBotToken: process.env.RUBIKA_BOT_TOKEN || "",
    baleBotToken: process.env.BALE_BOT_TOKEN || "",
    eitaaBotToken: process.env.EITAA_BOT_TOKEN || "",
    soroushBotToken: process.env.SOROUSH_BOT_TOKEN || "",
    igapBotToken: process.env.IGAP_BOT_TOKEN || "",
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
