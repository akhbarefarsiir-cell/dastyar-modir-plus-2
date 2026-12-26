/**
 * @file src/modules/index.ts
 * @summary تنها نقطه معرفی و ثبت ماژول‌های فعال سمت سرور.
 * @description
 * برای افزودن یک بخش جدید به پلتفرم، فقط کافی است ماژول خود را در پوشه
 * `src/modules/<نام_ماژول>/` بسازید و یک خط به آرایه `PLATFORM_MODULES` اضافه کنید.
 */
import type { PlatformModule } from "../core/types.js";
import { backupModule } from "./backup/backup.routes.js";
import { contentToolsModule } from "./contentTools/contentTools.routes.js";
import { messagingModule } from "./messaging/messaging.routes.js";
import { paymentsModule } from "./payments/payments.routes.js";
import { rbacModule } from "./rbac/rbac.routes.js";
import { security2faModule } from "./security2fa/security2fa.routes.js";
import { transferBotsModule } from "./transferBots/transferBots.routes.js";

/**
 * Single registration point for all plug-and-play backend modules.
 * To add a new feature: create `src/modules/<feature>/` and append its module here.
 */
export const PLATFORM_MODULES: PlatformModule[] = [
  paymentsModule,
  security2faModule,
  rbacModule,
  backupModule,
  messagingModule,
  transferBotsModule,
  contentToolsModule,
];
