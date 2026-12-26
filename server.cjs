/**
 * @file server.cjs
 * @summary نقطه شروع سازگار با هاست اشتراکی cPanel (Phusion Passenger / Setup Node.js App).
 * @description
 * برخی نسخه‌های Passenger روی cPanel فایل startup را با CommonJS (`require`) اجرا می‌کنند؛
 * این فایل کوچک صرفاً نسخه تولیدی TypeScript کامپایل‌شده (`./dist/server/server.js`) را بارگذاری می‌کند.
 */
process.env.NODE_ENV = process.env.NODE_ENV || "production";

import("./dist/server/server.js").catch((err) => {
  console.error("[dastyar] Failed to boot server from dist/server/server.js:", err);
  process.exit(1);
});
