/**
 * @file src/core/moduleRegistry.ts
 * @summary رجیستری مرکزی برای بارگذاری خودکار ماژول‌های مستقل سرور.
 * @description
 * هر ماژول ثبت‌شده در `src/modules/index.ts` را به‌صورت خودکار به Express متصل می‌کند،
 * چرخه شروع و خاموشی امن آن را اجرا می‌نماید و وضعیت سلامت همه ماژول‌ها را در
 * مسیر `/api/modules/registry` گزارش می‌دهد.
 */
import type { Express, Request, Response } from "express";
import type { ModuleHealth, PlatformModule } from "./types.js";

const registeredModules: PlatformModule[] = [];

export function mountModules(app: Express, modules: PlatformModule[]): void {
  registeredModules.length = 0;

  for (const mod of modules) {
    registeredModules.push(mod);
    app.use(mod.basePath, mod.createRouter());
  }

  app.get("/api/modules/registry", (_req: Request, res: Response) => {
    const items = registeredModules.map((mod) => ({
      id: mod.id,
      label: mod.label,
      description: mod.description,
      basePath: mod.basePath,
      health: mod.health ? mod.health() : ({ id: mod.id, label: mod.label, status: "ok" } satisfies ModuleHealth),
    }));
    res.json({ ok: true, modules: items });
  });
}

export async function initModules(): Promise<void> {
  for (const mod of registeredModules) {
    if (mod.init) {
      try {
        await mod.init();
      } catch (err) {
        console.warn(`[dastyar] Module "${mod.id}" init failed:`, err);
      }
    }
  }
}

export async function shutdownModules(): Promise<void> {
  for (const mod of [...registeredModules].reverse()) {
    if (mod.shutdown) {
      try {
        await mod.shutdown();
      } catch (err) {
        console.warn(`[dastyar] Module "${mod.id}" shutdown failed:`, err);
      }
    }
  }
}

export function listModuleHealth(): ModuleHealth[] {
  return registeredModules.map((mod) =>
    mod.health ? mod.health() : { id: mod.id, label: mod.label, status: "ok" }
  );
}
