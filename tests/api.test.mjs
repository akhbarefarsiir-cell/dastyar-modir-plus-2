/**
 * @file tests/api.test.mjs
 * @summary تست‌های یکپارچگی HTTP برای سلامت سرور، سرآیندهای امنیتی، محافظت احراز هویت و محدودیت نرخ.
 * @description
 * یک سرور Express موقت روی پورت آزاد (`0`) بالا می‌آورد تا بدون تداخل با پورت ۳۰۰۰
 * مسیرهای واقعی `studioRouter`، `paymentsRouter` و ماژول‌های پلتفرم بررسی شوند.
 */
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import express from "express";

// Use isolated in-memory storage and ephemeral test secret key
process.env.STORAGE_DRIVER = "memory";
process.env.SECRET_KEY = "test-only-ephemeral-secret-key-for-api-suite";

const { studioRouter } = await import("../dist/server/routes/studio.js");
const { paymentsRouter } = await import("../dist/server/routes/payments.js");
const { listModuleHealth, mountModules } = await import("../dist/server/core/moduleRegistry.js");
const { getStorageHealth } = await import("../dist/server/core/persistence.js");
const { resetRateLimitNamespace } = await import("../dist/server/core/rateLimit.js");
const { PLATFORM_MODULES } = await import("../dist/server/modules/index.js");
const { bootstrapStore } = await import("../dist/server/store.js");

let server;
let baseUrl = "";

before(async () => {
  bootstrapStore();
  resetRateLimitNamespace("rate_limits_payments_callback");
  resetRateLimitNamespace("rate_limits_studio_send");

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });
  app.use(express.json({ limit: "2mb" }));

  app.get("/health/live", (_req, res) => {
    res.json({ status: "ok", uptimeSeconds: Math.round(process.uptime()) });
  });

  app.get("/health/ready", (_req, res) => {
    const storage = getStorageHealth();
    const modules = listModuleHealth();
    const ready = storage.ok;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "degraded",
      storage,
      modules,
      checkedAt: new Date().toISOString(),
    });
  });

  app.use("/api", studioRouter);
  app.use("/payments", paymentsRouter);
  mountModules(app, PLATFORM_MODULES);

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ detail: "invalid JSON body" });
      return;
    }
    res.status(500).json({ detail: "internal server error" });
  });

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (!server) return;
  await new Promise((resolve) => server.close(resolve));
});

test("health/live returns 200 ok with expected security headers and without X-Frame-Options", async () => {
  const res = await fetch(`${baseUrl}/health/live`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(res.headers.get("x-dns-prefetch-control"), "off");
  assert.equal(res.headers.get("x-frame-options"), null);
  const body = await res.json();
  assert.equal(body.status, "ok");
  assert.equal(typeof body.uptimeSeconds, "number");
});

test("health/ready reports healthy storage and registered platform modules", async () => {
  const res = await fetch(`${baseUrl}/health/ready`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, "ready");
  assert.equal(body.storage.ok, true);
  assert.equal(body.storage.driver, "memory");
  assert.ok(Array.isArray(body.modules));
  assert.ok(body.modules.length > 0);
});

test("public /api/telegram/status responds 200 without leaking raw tokens or secrets", async () => {
  const res = await fetch(`${baseUrl}/api/telegram/status`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.configured, "boolean");
  assert.equal(typeof body.channelsCount, "number");
  assert.equal("telegramBotToken" in body, false);
  assert.equal("webhookSecret" in body, false);
});

test("malformed JSON body returns clean 400 error", async () => {
  const res = await fetch(`${baseUrl}/api/preview/format`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid-json",
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.detail, "invalid JSON body");
});

test("protected endpoints reject unauthenticated requests with 401", async () => {
  const protectedPaths = [
    "/api/relays/credentials",
    "/api/scheduler/jobs",
    "/api/telegram/me",
    "/api/bot-runtime/events",
    "/api/modules/2fa/status",
    "/api/modules/backup/status",
  ];
  for (const routePath of protectedPaths) {
    const res = await fetch(`${baseUrl}${routePath}`);
    assert.equal(res.status, 401, `expected 401 for ${routePath}, got ${res.status}`);
  }
});

test("payment callback validates order and enforces persistent 429 rate limit", async () => {
  resetRateLimitNamespace("rate_limits_payments_callback");

  const first = await fetch(`${baseUrl}/payments/abangateway/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_id: "unknown-order-000" }),
  });
  assert.equal(first.status, 400);

  let lastStatus = first.status;
  for (let i = 1; i < 31; i += 1) {
    const res = await fetch(`${baseUrl}/payments/abangateway/callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: `unknown-order-${i}` }),
    });
    lastStatus = res.status;
  }
  assert.equal(lastStatus, 429);
});
