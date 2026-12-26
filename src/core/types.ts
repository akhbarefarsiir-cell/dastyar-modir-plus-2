/**
 * @file src/core/types.ts
 * @summary قرارداد استاندارد هر ماژول سرور (`PlatformModule`).
 * @description
 * مشخص می‌کند هر قابلیت مستقل (پرداخت، 2FA، تیم، بکاپ، پیام‌رسان‌ها و...) چه
 * مشخصاتی (شناسه، مسیر پایه، روتر، وضعیت سلامت، شروع و خاموشی) باید داشته باشد
 * تا رجیستری مرکزی بتواند بدون وابستگی مستقیم آن را بارگذاری کند.
 */
import type { Express, RequestHandler } from "express";

export interface ModuleHealth {
  id: string;
  label: string;
  status: "ok" | "degraded" | "unconfigured";
  detail?: string;
}

export interface PlatformModule {
  id: string;
  label: string;
  description: string;
  basePath: string;
  createRouter: () => RequestHandler;
  init?: () => void | Promise<void>;
  shutdown?: () => void | Promise<void>;
  health?: () => ModuleHealth;
}
