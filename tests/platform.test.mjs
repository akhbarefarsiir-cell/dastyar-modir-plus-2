import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { beforeEach } from "node:test";

// Use isolated in-memory storage and ephemeral test secret key
process.env.STORAGE_DRIVER = "memory";
process.env.SECRET_KEY = "test-only-ephemeral-secret-key-for-automated-suite";

const { settings } = await import("../dist/server/config.js");
const { encryptSecret, decryptSecret, safeEqual, sha256Hex } = await import(
  "../dist/server/core/crypto.js"
);
const { validateSafeHttpUrl, validateProxyUrl } = await import(
  "../dist/server/core/network.js"
);
const {
  exportSanitizedSnapshot,
  importVerifiedSnapshot,
  writeNamespace,
  readNamespace,
} = await import("../dist/server/core/persistence.js");
const {
  SECRET_TOKEN_PREFIX,
  loadEncryptedSecretsFile,
  saveEncryptedSecretsFile,
} = await import("../dist/server/runtime/secretsStore.js");
const {
  isStoredMediaPath,
  savePostMediaBufferInDir,
  readStoredMediaFileInDir,
} = await import("../dist/server/runtime/mediaStore.js");
const { db, logAudit, bootstrapStore } = await import(
  "../dist/server/store.js"
);
const {
  computeScheduleTiming,
  getDueScheduledJobs,
  advanceJobAfterRun,
  saveScheduledJobsToFile,
  loadScheduledJobsFromFile,
} = await import("../dist/server/runtime/scheduler.js");
const {
  truncateForTwitter,
  sendToSingleDomesticRelay,
  sendToSingleSocialPlatform,
} = await import("../dist/server/runtime/relayDispatch.js");
const { checkRateLimit, resetRateLimitNamespace } = await import(
  "../dist/server/core/rateLimit.js"
);
const { setStorageAdapter } = await import(
  "../dist/server/core/storage/index.js"
);
const { MemoryStorageAdapter } = await import(
  "../dist/server/core/storage/memoryAdapter.js"
);
const { FileJsonStorageAdapter } = await import(
  "../dist/server/core/storage/fileAdapter.js"
);
const { htmlToRubikaMetadata } = await import(
  "../dist/server/modules/messaging/rubika.adapter.js"
);
const { htmlToIgapTextSigns } = await import(
  "../dist/server/modules/messaging/igap.adapter.js"
);
const { formatExclusiveContent } = await import(
  "../dist/server/modules/contentTools/exclusiveContent.js"
);
const { buildMorningDateBlock } = await import(
  "../dist/server/modules/contentTools/hijriCalendar.js"
);
const { renderStorySvg } = await import(
  "../dist/server/modules/contentTools/storyTemplate.js"
);
const {
  beginTwoFactorSetup,
  confirmTwoFactorSetup,
  verifyTwoFactorAndIssueStepUp,
  isValidStepUpToken,
  disableTwoFactor,
  getTwoFactorStatus,
} = await import("../dist/server/modules/security2fa/totp.service.js");
const {
  upsertWorkspaceMember,
  listWorkspaceMembers,
  revokeWorkspaceMember,
} = await import("../dist/server/modules/rbac/rbac.service.js");
const {
  createPairingCode,
  consumePairingCode,
  revokePairing,
} = await import("../dist/server/modules/transferBots/transferBots.service.js");
const {
  createAbanGatewayOrder,
  verifyAbanGatewayCallback,
} = await import("../dist/server/modules/payments/abangateway.service.js");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function computeTestTotp(secretBase32) {
  const clean = secretBase32.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac("sha1", Buffer.from(bytes)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, "0");
}

beforeEach(() => {
  setStorageAdapter(new MemoryStorageAdapter());
});

test("crypto: AES-256-GCM round-trip, purpose isolation, and tamper detection", () => {
  const enc = encryptSecret("bot-token-12345", "relay-tokens");
  assert.notEqual(enc, "bot-token-12345");
  assert.equal(decryptSecret(enc, "relay-tokens"), "bot-token-12345");
  assert.equal(decryptSecret(enc, "social-tokens"), null);
  const [ivB64, tagB64, dataB64] = enc.split(".");
  const firstChar = dataB64[0] === "A" ? "B" : "A";
  const tampered = `${ivB64}.${tagB64}.${firstChar}${dataB64.slice(1)}`;
  assert.equal(decryptSecret(tampered, "relay-tokens"), null);
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(sha256Hex("hello").length, 64);
});

test("storage: memory and file adapters persist and isolate namespaces", () => {
  writeNamespace("sample_ns", { count: 42 }, true);
  assert.deepEqual(readNamespace("sample_ns", { count: 0 }), { count: 42 });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dastyar-test-"));
  try {
    const adapter = new FileJsonStorageAdapter(tmpDir);
    adapter.set("persisted_ns", { ok: true, items: [1, 2] }, true);
    const reloaded = new FileJsonStorageAdapter(tmpDir);
    assert.deepEqual(reloaded.get("persisted_ns", null), { ok: true, items: [1, 2] });
    assert.equal(reloaded.healthCheck().ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("persistence: exportSanitizedSnapshot redacts sensitive keys recursively", () => {
  writeNamespace("audit_sample", {
    title: "گزارش عمومی",
    botToken: "super-secret-token",
    nested: {
      proxyUrl: "socks5://user:pass@example.com:1080",
      apiKey: "xyz",
      emptySecret: "",
      safeField: "visible",
    },
  });
  const snapshot = exportSanitizedSnapshot();
  const sample = snapshot.audit_sample;
  assert.equal(sample.title, "گزارش عمومی");
  assert.equal(sample.botToken, "[REDACTED]");
  assert.equal(sample.nested.proxyUrl, "[REDACTED]");
  assert.equal(sample.nested.apiKey, "[REDACTED]");
  assert.equal(sample.nested.emptySecret, "[EMPTY]");
  assert.equal(sample.nested.safeField, "visible");
});

test("network: URL and proxy validation blocks private, loopback, metadata, and unsafe schemes", () => {
  assert.equal(validateSafeHttpUrl("https://api.telegram.org/bot").ok, true);
  assert.equal(validateSafeHttpUrl("http://127.0.0.1:8080/internal", { allowHttp: true }).ok, false);
  assert.equal(validateSafeHttpUrl("http://localhost:3000/admin", { allowHttp: true }).ok, false);
  assert.equal(validateSafeHttpUrl("http://169.254.169.254/latest/meta-data", { allowHttp: true }).ok, false);
  assert.equal(validateSafeHttpUrl("http://10.0.0.5/hook", { allowHttp: true }).ok, false);
  assert.equal(validateSafeHttpUrl("file:///etc/passwd").ok, false);
  assert.equal(validateSafeHttpUrl("javascript:alert(1)").ok, false);
  assert.equal(validateProxyUrl("http://127.0.0.1:8080").ok, false);
  assert.equal(validateProxyUrl("https://proxy.example.com:8443").ok, true);
  assert.equal(validateProxyUrl("ftp://proxy.example.com:21").ok, false);
});

test("rateLimit: sliding window persists in storage adapter and resets after expiry", () => {
  const ns = "rate_limits_test";
  resetRateLimitNamespace(ns);
  const t0 = 1_700_000_000_000;

  assert.equal(checkRateLimit("user_1", { namespace: ns, windowMs: 60_000, maxRequests: 2, now: t0 }).allowed, true);
  assert.equal(checkRateLimit("user_1", { namespace: ns, windowMs: 60_000, maxRequests: 2, now: t0 + 1000 }).allowed, true);
  const blocked = checkRateLimit("user_1", { namespace: ns, windowMs: 60_000, maxRequests: 2, now: t0 + 2000 });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterMs > 0);

  // Another user is isolated
  assert.equal(checkRateLimit("user_2", { namespace: ns, windowMs: 60_000, maxRequests: 2, now: t0 + 2000 }).allowed, true);

  // After window expires, user_1 is allowed again
  assert.equal(checkRateLimit("user_1", { namespace: ns, windowMs: 60_000, maxRequests: 2, now: t0 + 61_000 }).allowed, true);
});

test("messaging adapters: Rubika metadata and iGap TextSigns convert HTML tags", () => {
  const rubika = htmlToRubikaMetadata("<b>سلام</b> <i>دنیا</i>");
  assert.ok(rubika.text.includes("سلام"));
  assert.ok(Array.isArray(rubika.metadata.meta_data_parts));
  assert.ok(rubika.metadata.meta_data_parts.length >= 2);

  const igap = htmlToIgapTextSigns("<b>خبر</b> <a href=\"https://example.com\">لینک</a>");
  assert.ok(igap.text.includes("خبر"));
  assert.ok(Array.isArray(igap.textSigns));
  assert.ok(igap.textSigns.length >= 1);
});

test("contentTools: 4-mode exclusive formatter, Hijri morning block, and escaped SVG story", () => {
  const sample = "تیتر مهم\nمتن پاراگراف اول\nhttps://example.com/news";
  for (const mode of ["short_news", "no_link", "with_link", "newspaper"]) {
    const out = formatExclusiveContent({ mode, rawText: sample, signature: "@mychannel" });
    assert.equal(out.mode, mode);
    assert.ok(out.formattedText.includes("تیتر مهم"));
    assert.ok(out.formattedText.includes("@mychannel"));
    assert.deepEqual(out.extractedLinks, ["https://example.com/news"]);
  }
  assert.equal(formatExclusiveContent({ mode: "no_link", rawText: sample }).formattedText.includes("https://"), false);
  assert.equal(formatExclusiveContent({ mode: "with_link", rawText: sample }).formattedText.includes("https://example.com/news"), true);

  const morning = buildMorningDateBlock(new Date("2026-06-01T08:00:00Z"));
  assert.ok(typeof morning.headerLine === "string" && morning.headerLine.length > 0);
  assert.ok(morning.jalaliDate.length > 0);
  assert.ok(morning.hijriDate.length > 0);
  assert.ok(morning.gregorianDate.length > 0);

  const svg = renderStorySvg({
    template: "single_news",
    theme: "navy",
    brandName: "رسانه <تست>",
    headline: 'خبر "مهم" & جدید <script>alert(1)</script>',
  });
  assert.ok(svg.startsWith("<svg"));
  assert.equal(svg.includes("<script>"), false);
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.ok(svg.includes("&amp;"));
});

test("security2fa: TOTP setup, confirm, verify, single-use recovery code, and disable", () => {
  const uid = "u_totp_test";
  assert.equal(getTwoFactorStatus(uid).enabled, false);

  const setup = beginTwoFactorSetup(uid, "test@example.com");
  assert.ok(setup.secret.length >= 16);
  assert.ok(setup.otpauthUrl.startsWith("otpauth://totp/"));

  assert.equal(confirmTwoFactorSetup(uid, "000000").ok, false);

  const confirm = confirmTwoFactorSetup(uid, computeTestTotp(setup.secret));
  assert.equal(confirm.ok, true);
  assert.equal(confirm.recoveryCodes.length, 6);
  assert.equal(getTwoFactorStatus(uid).enabled, true);

  const stepUp = verifyTwoFactorAndIssueStepUp(uid, computeTestTotp(setup.secret));
  assert.equal(stepUp.ok, true);
  assert.equal(isValidStepUpToken(uid, stepUp.stepUpToken), true);
  assert.equal(isValidStepUpToken("other_user", stepUp.stepUpToken), false);

  // Recovery code works once only
  const recoveryCode = confirm.recoveryCodes[0];
  const recUse1 = verifyTwoFactorAndIssueStepUp(uid, recoveryCode);
  assert.equal(recUse1.ok, true);
  assert.equal(recUse1.usedRecoveryCode, true);
  const recUse2 = verifyTwoFactorAndIssueStepUp(uid, recoveryCode);
  assert.equal(recUse2.ok, false);

  // Disable requires valid code
  assert.equal(disableTwoFactor(uid, "000000").ok, false);
  assert.equal(disableTwoFactor(uid, computeTestTotp(setup.secret)).ok, true);
  assert.equal(getTwoFactorStatus(uid).enabled, false);
});

test("rbac: member management enforces owner isolation and revoke", () => {
  const created = upsertWorkspaceMember({
    workspaceId: "ws_1",
    ownerUid: "owner_a",
    email: "editor@example.com",
    displayName: "ویرایشگر",
    role: "EDITOR",
  });
  assert.equal(created.ok, true);
  assert.equal(listWorkspaceMembers("ws_1", "owner_a", false).length, 1);
  assert.equal(listWorkspaceMembers("ws_1", "owner_b", false).length, 0);
  assert.equal(listWorkspaceMembers("ws_1", "owner_b", true).length, 1);

  assert.equal(revokeWorkspaceMember("ws_1", created.member.id, "owner_b", false).ok, false);
  assert.equal(revokeWorkspaceMember("ws_1", created.member.id, "owner_a", false).ok, true);
  assert.equal(listWorkspaceMembers("ws_1", "owner_a", false)[0].status, "REVOKED");
});

test("transferBots: one-time pairing code works once and rejects reuse", () => {
  const badUrl = createPairingCode({
    workspaceId: "ws_1",
    ownerUid: "owner_a",
    kind: "domestic",
    botName: "تست",
    endpointUrl: "http://127.0.0.1:9000/hook",
  });
  assert.equal(badUrl.ok, false);

  const created = createPairingCode({
    workspaceId: "ws_1",
    ownerUid: "owner_a",
    kind: "domestic",
    botName: "ربات بله",
  });
  assert.equal(created.ok, true);
  assert.ok(created.oneTimeCode.startsWith("DM-"));

  const firstUse = consumePairingCode(created.oneTimeCode);
  assert.equal(firstUse.ok, true);
  assert.equal(firstUse.pairing.status, "CONNECTED");

  const secondUse = consumePairingCode(created.oneTimeCode);
  assert.equal(secondUse.ok, false);

  assert.equal(revokePairing(created.pairing.id, "owner_b", false).ok, false);
  assert.equal(revokePairing(created.pairing.id, "owner_a", false).ok, true);
});

test("payments: AbanGateway validates amounts, stores pending order without token, and handles cancel", async () => {
  const tooLow = await createAbanGatewayOrder({
    workspaceId: "ws_1",
    ownerUid: "owner_a",
    planId: "pro",
    planName: "حرفه‌ای",
    amountToman: 100,
  });
  assert.equal(tooLow.ok, false);

  const created = await createAbanGatewayOrder({
    workspaceId: "ws_1",
    ownerUid: "owner_a",
    planId: "pro",
    planName: "حرفه‌ای",
    amountToman: 150000,
  });
  assert.equal(created.ok, true);
  assert.equal(created.order.status, "PENDING");

  const missing = await verifyAbanGatewayCallback({ invoiceCode: "DM-NONEXISTENT" });
  assert.equal(missing.ok, false);

  const cancelled = await verifyAbanGatewayCallback({
    invoiceCode: created.order.invoiceCode,
    status: "cancel",
  });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.order.status, "CANCELLED");
});

test("persistence: importVerifiedSnapshot restores clean data and refuses redacted placeholders", () => {
  writeNamespace("existing_ns", { kept: true }, true);

  const restored = importVerifiedSnapshot({
    clean_ns: { title: "اطلاعات سالم", count: 3 },
    redacted_ns: { botToken: "[REDACTED]" },
    existing_ns: { kept: false },
    "bad/name": { nope: true },
  });

  assert.deepEqual(restored.restored, ["clean_ns"]);
  assert.deepEqual(readNamespace("clean_ns", null), { title: "اطلاعات سالم", count: 3 });
  assert.deepEqual(readNamespace("existing_ns", null), { kept: true });
  assert.equal(readNamespace("redacted_ns", null), null);
  assert.equal(restored.skipped.length, 3);
});

test("secretsStore: encrypts tokens on disk and auto-migrates legacy plaintext files", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dastyar-sec-"));
  const filePath = path.join(tmpDir, "relay-secrets.json");
  try {
    const saved = saveEncryptedSecretsFile(
      filePath,
      { tokens: { bale: "plain-bale-token" }, relayUrls: { bale: "https://relay.example.com" } },
      "relay-tokens"
    );
    assert.equal(saved, true);

    const rawOnDisk = fs.readFileSync(filePath, "utf8");
    assert.equal(rawOnDisk.includes("plain-bale-token"), false);
    assert.equal(rawOnDisk.includes(SECRET_TOKEN_PREFIX), true);

    const loaded = loadEncryptedSecretsFile(filePath, "relay-tokens");
    assert.equal(loaded.needsMigration, false);
    assert.equal(loaded.store.tokens.bale, "plain-bale-token");

    // Legacy plaintext JSON triggers needsMigration=true
    fs.writeFileSync(filePath, JSON.stringify({ tokens: { eitaa: "legacy-token" }, relayUrls: {} }));
    const legacy = loadEncryptedSecretsFile(filePath, "relay-tokens");
    assert.equal(legacy.needsMigration, true);
    assert.equal(legacy.store.tokens.eitaa, "legacy-token");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("mediaStore: saves and reads valid media while blocking path traversal and bad extensions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dastyar-media-"));
  try {
    const savedPath = savePostMediaBufferInDir(tmpDir, {
      buffer: Buffer.from("fake-image-bytes"),
      mime: "image/png",
      ext: "png",
    });
    assert.equal(isStoredMediaPath(savedPath), true);

    const readBack = readStoredMediaFileInDir(tmpDir, savedPath);
    assert.ok(readBack !== null);
    assert.equal(readBack.mime, "image/png");
    assert.equal(readBack.buffer.toString("utf8"), "fake-image-bytes");

    // Unsafe traversal and invalid extension rejected
    assert.equal(readStoredMediaFileInDir(tmpDir, "../secret.txt"), null);
    assert.equal(readStoredMediaFileInDir(tmpDir, "/api/media/../../etc/passwd"), null);
    assert.equal(isStoredMediaPath("/api/media/pm_abcdefghij.sh"), false);

    // Unknown extension safely falls back to jpg/mp4
    const fallbackPath = savePostMediaBufferInDir(tmpDir, {
      buffer: Buffer.from("bytes"),
      mime: "image/jpeg",
      ext: "exe",
    });
    assert.ok(fallbackPath.endsWith(".jpg"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("store: audit logs persist across restart via storage adapter namespace", () => {
  db.auditLogs.length = 0;
  logAudit({
    actorUserId: "u_1",
    action: "test.action",
    targetType: "channel",
    targetId: "ch_1",
    details: { ok: true },
  });
  assert.equal(db.auditLogs.length, 1);

  // Simulate process restart clearing in-memory array
  db.auditLogs.length = 0;
  bootstrapStore();
  assert.equal(db.auditLogs.length, 1);
  assert.equal(db.auditLogs[0].action, "test.action");
});

test("scheduler: calculates delay/once/recurring timings, filters due jobs, and advances runs", () => {
  const nowMs = Date.parse("2026-06-01T10:00:00Z");

  const delay = computeScheduleTiming({ kind: "delay", delayMinutes: 15, nowMs });
  assert.equal(delay.ok, true);
  assert.equal(delay.nextRunMs, nowMs + 15 * 60_000);

  const pastOnce = computeScheduleTiming({
    kind: "once",
    runAt: new Date(nowMs - 120_000).toISOString(),
    nowMs,
  });
  assert.equal(pastOnce.ok, false);

  const recurring = computeScheduleTiming({
    kind: "recurring",
    repeatUnit: "hours",
    repeatEvery: 2,
    nowMs,
  });
  assert.equal(recurring.ok, true);
  assert.equal(recurring.repeatIntervalMinutes, 120);

  const jobDue = {
    id: "j1",
    workspaceId: "ws",
    ownerUid: "u1",
    channelIds: ["c1"],
    channelNames: ["کانال"],
    rawText: "تست",
    kind: "recurring",
    repeatUnit: "minutes",
    repeatEvery: 30,
    repeatIntervalMinutes: 30,
    nextRunAt: new Date(nowMs - 1000).toISOString(),
    lastRunAt: null,
    runCount: 0,
    maxRuns: 1,
    paused: false,
    lastStatus: "pending",
    createdAt: new Date(nowMs).toISOString(),
  };
  const jobFuture = { ...jobDue, id: "j2", nextRunAt: new Date(nowMs + 60_000).toISOString() };
  const jobPaused = { ...jobDue, id: "j3", paused: true };

  assert.deepEqual(
    getDueScheduledJobs([jobDue, jobFuture, jobPaused], nowMs).map((j) => j.id),
    ["j1"]
  );

  advanceJobAfterRun(jobDue, 1, 1, nowMs);
  assert.equal(jobDue.runCount, 1);
  assert.equal(jobDue.paused, true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dastyar-sch-"));
  const filePath = path.join(tmpDir, "scheduled-jobs.json");
  try {
    assert.equal(saveScheduledJobsToFile(filePath, [jobDue]), true);
    const loaded = loadScheduledJobsFromFile(filePath);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, "j1");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("relayDispatch: truncates tweets, blocks unsafe custom worker URLs, and enforces media requirements", async () => {
  const longText = "الف ".repeat(100);
  const tweet = truncateForTwitter(longText);
  assert.ok(tweet.length <= 280);
  assert.ok(tweet.endsWith("…"));

  const blockedDomestic = await sendToSingleDomesticRelay({
    key: "rubika",
    targetChatId: "c123",
    text: "سلام",
    parseMode: "plain",
    token: "tok",
    customWorkerUrl: "http://127.0.0.1:9000/send",
  });
  assert.equal(blockedDomestic.ok, false);

  const blockedSocial = await sendToSingleSocialPlatform({
    key: "twitter",
    target: "@acct",
    text: "سلام",
    titleLine: "سلام",
    token: "tok",
    customWorkerUrl: "http://169.254.169.254/latest/meta-data",
  });
  assert.equal(blockedSocial.ok, false);

  const missingVideo = await sendToSingleSocialPlatform({
    key: "aparat",
    target: "@acct",
    text: "متن بدون ویدیو",
    titleLine: "تیتر",
    token: "tok",
    customWorkerUrl: "",
  });
  assert.equal(missingVideo.ok, false);
});

test("payments: server-side verify transitions to PAID once and duplicate callbacks are idempotent", async () => {
  const prevToken = settings.abangatewayApiToken;
  const prevBase = settings.abangatewayBaseUrl;
  const prevCallback = settings.abangatewayPublicCallbackUrl;
  const prevFetch = globalThis.fetch;

  let verifyCalls = 0;
  let verifyShouldPass = true;

  settings.abangatewayApiToken = "test-gateway-token";
  settings.abangatewayBaseUrl = "https://gateway.example.com";
  settings.abangatewayPublicCallbackUrl = "https://app.example.com/payments/abangateway/callback";

  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith("/api/v1/request")) {
      return new Response(
        JSON.stringify({
          authority: "AUTH-1001",
          payment_url: "https://gateway.example.com/pay/AUTH-1001",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (target.endsWith("/api/v1/verify")) {
      verifyCalls += 1;
      if (verifyShouldPass) {
        return new Response(
          JSON.stringify({ ok: true, verified: true, tracking_code: "TRK-999" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ ok: false, verified: false, message: "تراکنش نامعتبر" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${target}`);
  };

  try {
    const created = await createAbanGatewayOrder({
      workspaceId: "ws_pay",
      ownerUid: "owner_pay",
      planId: "pro",
      planName: "حرفه‌ای",
      amountToman: 490000,
    });
    assert.equal(created.ok, true);
    assert.equal(created.order.status, "PENDING");
    assert.equal(created.order.authority, "AUTH-1001");

    // First callback verifies with gateway and marks PAID
    const first = await verifyAbanGatewayCallback({
      invoiceCode: created.order.invoiceCode,
      authority: "AUTH-1001",
    });
    assert.equal(first.ok, true);
    assert.equal(first.alreadyProcessed, undefined);
    assert.equal(first.order.status, "PAID");
    assert.equal(first.order.trackingCode, "TRK-999");
    assert.equal(verifyCalls, 1);

    // Duplicate callback returns alreadyProcessed without hitting gateway again
    const dup = await verifyAbanGatewayCallback({
      invoiceCode: created.order.invoiceCode,
      authority: "AUTH-1001",
    });
    assert.equal(dup.ok, true);
    assert.equal(dup.alreadyProcessed, true);
    assert.equal(verifyCalls, 1);

    // Failed verification marks FAILED and never activates
    verifyShouldPass = false;
    const secondOrder = await createAbanGatewayOrder({
      workspaceId: "ws_pay",
      ownerUid: "owner_pay",
      planId: "starter",
      planName: "پایه",
      amountToman: 190000,
    });
    const failed = await verifyAbanGatewayCallback({
      invoiceCode: secondOrder.order.invoiceCode,
      authority: secondOrder.order.authority,
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.order.status, "FAILED");
  } finally {
    globalThis.fetch = prevFetch;
    settings.abangatewayApiToken = prevToken;
    settings.abangatewayBaseUrl = prevBase;
    settings.abangatewayPublicCallbackUrl = prevCallback;
  }
});
