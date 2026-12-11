import express, { type NextFunction, type Request, type Response } from "express";
import { settings } from "./config.js";
import { renderIndexHtml } from "./indexPage.js";
import { botRouter } from "./routes/bot.js";
import { paymentsRouter } from "./routes/payments.js";
import { platformRouter } from "./routes/platform.js";
import { workerRouter } from "./routes/worker.js";
import { workspaceRouter } from "./routes/workspace.js";
import { bootstrapStore } from "./store.js";

bootstrapStore();

export const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req: Request, res: Response) => {
  res.type("html").send(renderIndexHtml());
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok" });
});

app.use("/platform", platformRouter);
app.use("/workspace", workspaceRouter);
app.use("/bot", botRouter);
app.use("/payments", paymentsRouter);
app.use("/worker", workerRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ detail: "invalid JSON body" });
    return;
  }
  console.error("[dastyar] Unhandled request error:", err);
  res.status(500).json({ detail: "internal server error" });
});

app.listen(settings.port, settings.host, () => {
  console.log(`Dastyar Platform API listening on http://${settings.host}:${settings.port}`);
});
