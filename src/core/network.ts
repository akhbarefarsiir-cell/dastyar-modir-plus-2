/**
 * @file src/core/network.ts
 * @summary اعتبارسنجی امن آدرس‌های اینترنتی خروجی و پراکسی‌ها.
 * @description
 * پیش از هر درخواست سرور به نشانی‌های درگاه، ربات‌های انتقال یا پراکسی،
 * پروتکل، دامنه و محدوده IP را بررسی می‌کند تا از اتصال به آدرس‌های داخلی یا محلی
 * سرور جلوگیری شود.
 */
import net from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("fe80:")) return true;
  if (normalized.startsWith("::ffff:")) {
    return isPrivateIpv4(normalized.slice(7));
  }
  return false;
}

export interface SafeUrlResult {
  ok: boolean;
  url?: URL;
  error?: string;
}

export function validateSafeHttpUrl(
  raw: string,
  options?: { allowedHosts?: string[]; allowHttp?: boolean }
): SafeUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "نشانی اینترنتی خالی است." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "قالب نشانی اینترنتی نامعتبر است." };
  }

  const allowedProtocols = options?.allowHttp ? ["https:", "http:"] : ["https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      ok: false,
      error: options?.allowHttp
        ? "فقط پروتکل‌های http و https مجاز هستند."
        : "فقط پروتکل امن https مجاز است.",
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "درج نام کاربری یا رمز داخل نشانی مجاز نیست." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    return { ok: false, error: "استفاده از نشانی‌های داخلی یا محلی مجاز نیست." };
  }

  const ipType = net.isIP(host);
  if ((ipType === 4 && isPrivateIpv4(host)) || (ipType === 6 && isPrivateIpv6(host))) {
    return { ok: false, error: "اتصال به آدرس‌های IP خصوصی یا محلی مسدود است." };
  }

  if (options?.allowedHosts && options.allowedHosts.length > 0) {
    const allowed = options.allowedHosts.map((h) => h.toLowerCase());
    if (!allowed.includes(host)) {
      return { ok: false, error: "این دامنه در فهرست دامنه‌های مجاز قرار ندارد." };
    }
  }

  return { ok: true, url: parsed };
}

export function validateProxyUrl(raw: string): SafeUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "قالب نشانی پراکسی نامعتبر است." };
  }
  if (!["http:", "https:", "socks5:", "socks5h:"].includes(parsed.protocol)) {
    return { ok: false, error: "پروتکل پراکسی باید http، https یا socks5 باشد." };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".local")) {
    return { ok: false, error: "آدرس پراکسی نامعتبر یا داخلی است." };
  }
  const ipType = net.isIP(host);
  if ((ipType === 4 && isPrivateIpv4(host)) || (ipType === 6 && isPrivateIpv6(host))) {
    return { ok: false, error: "آدرس IP خصوصی برای پراکسی مجاز نیست." };
  }
  return { ok: true, url: parsed };
}
