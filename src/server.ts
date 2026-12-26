import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { settings } from "./config.js";
import { botRouter } from "./routes/bot.js";
import { paymentsRouter } from "./routes/payments.js";
import { platformRouter } from "./routes/platform.js";
import { studioRouter } from "./routes/studio.js";
import { workerRouter } from "./routes/worker.js";
import { workspaceRouter } from "./routes/workspace.js";
import { initModules, listModuleHealth, mountModules, shutdownModules } from "./core/moduleRegistry.js";
import { flushRegistrySync, getStorageHealth } from "./core/persistence.js";
import { PLATFORM_MODULES } from "./modules/index.js";
import { notifyLifecycleEvent } from "./modules/lifecycle/lifecycle.service.js";
import { bootstrapStore } from "./store.js";
import {
  shouldAutoStartPolling,
  startSchedulerLoop,
  startTelegramPolling,
  stopSchedulerLoop,
  stopTelegramPolling,
} from "./telegramRuntime.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, __dirname.includes(`${path.sep}dist${path.sep}`) ? "../.." : "..");

bootstrapStore();

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  next();
});
app.use(express.json({ limit: "25mb" }));

app.get("/health/live", (_req: Request, res: Response) => {
  res.json({ status: "ok", uptimeSeconds: Math.round(process.uptime()) });
});

app.get("/health/ready", (_req: Request, res: Response) => {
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

app.get("/health", (_req: Request, res: Response) => {
  const storage = getStorageHealth();
  res.status(storage.ok ? 200 : 503).json({
    status: storage.ok ? "ok" : "degraded",
    storageDriver: storage.driver,
  });
});

app.use("/api", studioRouter);
app.use("/platform", platformRouter);
app.use("/workspace", workspaceRouter);
app.use("/bot", botRouter);
app.use("/payments", paymentsRouter);
app.use("/worker", workerRouter);
mountModules(app, PLATFORM_MODULES);

async function attachFrontend(): Promise<void> {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: projectRoot,
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const clientDir = path.resolve(projectRoot, "dist", "client");
    app.use(express.static(clientDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(clientDir, "index.html"));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ detail: "invalid JSON body" });
      return;
    }
    console.error("[dastyar] Unhandled request error:", err);
    res.status(500).json({ detail: "internal server error" });
  });
}

attachFrontend()
  .then(() => {
    const server = app.listen(settings.port, settings.host, () => {
      console.log(`Dastyar Platform running on http://${settings.host}:${settings.port}`);
      startSchedulerLoop();
      void initModules();
      void notifyLifecycleEvent("startup");
      if (shouldAutoStartPolling()) {
        void startTelegramPolling().then((res) => {
          if (!res.ok) {
            console.warn("[dastyar] Auto-start Telegram polling failed:", res.error);
          }
        });
      }
    });

    const shutdown = () => {
      stopSchedulerLoop();
      stopTelegramPolling();
      void shutdownModules();
      void notifyLifecycleEvent("shutdown");
      flushRegistrySync();
      server.close(() => process.exit(0));
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  })
  .catch((err) => {
    console.error("[dastyar] Failed to start server:", err);
    process.exit(1);
  });
