-- ============================================================================
-- دستیار مدیر پلاس (Dastyar Modir Plus) — Portable Relational Schema (MySQL / MariaDB)
-- ============================================================================
-- ویژه هاست اشتراکی cPanel (MySQL 8.0+ یا MariaDB 10.6+)
-- نحوه اجرا از طریق phpMyAdmin در cPanel:
--   ۱) در بخش MySQL Databases یک دیتابیس و کاربر جدید بسازید و ALL PRIVILEGES بدهید.
--   ۲) در phpMyAdmin همان دیتابیس را انتخاب و تب Import را باز کنید.
--   ۳) این فایل (docs/sql/schema.mysql.sql) را بارگذاری و اجرا کنید.
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- جدول تطبیقی برای آداپتور KeyValueStoreAdapter (مهاجرت فوری بدون تغییر ماژول‌ها)
CREATE TABLE IF NOT EXISTS platform_kv (
  namespace   VARCHAR(120) NOT NULL,
  value_json  JSON         NOT NULL,
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (namespace)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- کاربران و هویت واحد
CREATE TABLE IF NOT EXISTS users (
  id                CHAR(36)     NOT NULL,
  firebase_uid      VARCHAR(128) NULL,
  telegram_user_id  BIGINT       NULL,
  email             VARCHAR(255) NULL,
  full_name         VARCHAR(160) NOT NULL DEFAULT '',
  status            ENUM('ACTIVE', 'SUSPENDED', 'PENDING') NOT NULL DEFAULT 'ACTIVE',
  created_at        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_firebase_uid (firebase_uid),
  UNIQUE KEY uq_users_telegram_user_id (telegram_user_id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- فضاهای کاری (سازمان‌ها)
CREATE TABLE IF NOT EXISTS workspaces (
  id            CHAR(36)     NOT NULL,
  owner_user_id CHAR(36)     NOT NULL,
  slug          VARCHAR(100) NOT NULL,
  title         VARCHAR(160) NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_workspaces_slug (slug),
  CONSTRAINT fk_workspaces_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- اعضای فضای کاری و نقش‌های RBAC
CREATE TABLE IF NOT EXISTS workspace_members (
  id            CHAR(36)     NOT NULL,
  workspace_id  CHAR(36)     NOT NULL,
  user_id       CHAR(36)     NULL,
  email         VARCHAR(255) NOT NULL,
  display_name  VARCHAR(120) NOT NULL DEFAULT '',
  role          ENUM('OWNER', 'ADMIN', 'EDITOR', 'VIEWER') NOT NULL,
  status        ENUM('ACTIVE', 'INVITED', 'REVOKED') NOT NULL DEFAULT 'INVITED',
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_workspace_members_email (workspace_id, email),
  CONSTRAINT fk_wm_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  CONSTRAINT fk_wm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- پلن‌های اشتراک
CREATE TABLE IF NOT EXISTS plans (
  id            VARCHAR(64)    NOT NULL,
  name          VARCHAR(120)   NOT NULL,
  price_toman   DECIMAL(18, 2) NOT NULL,
  duration_days INT            NOT NULL,
  features_json JSON           NOT NULL,
  is_active     TINYINT(1)     NOT NULL DEFAULT 1,
  created_at    DATETIME(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- اشتراک‌های فعال هر فضای کاری
CREATE TABLE IF NOT EXISTS subscriptions (
  id            CHAR(36)     NOT NULL,
  workspace_id  CHAR(36)     NOT NULL,
  plan_id       VARCHAR(64)  NOT NULL,
  status        ENUM('TRIAL', 'ACTIVE', 'EXPIRED', 'CANCELLED') NOT NULL,
  starts_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at    DATETIME(3)  NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_subscriptions_workspace_exp (workspace_id, expires_at),
  CONSTRAINT fk_subs_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  CONSTRAINT fk_subs_plan FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- سفارش‌ها و تراکنش‌های پرداخت (مبلغ با دقت DECIMAL، نه Float)
CREATE TABLE IF NOT EXISTS payments (
  id             CHAR(36)       NOT NULL,
  invoice_code   VARCHAR(64)    NOT NULL,
  workspace_id   CHAR(36)       NOT NULL,
  user_id        CHAR(36)       NOT NULL,
  plan_id        VARCHAR(64)    NOT NULL,
  gateway        VARCHAR(40)    NOT NULL DEFAULT 'abangateway',
  amount_toman   DECIMAL(18, 2) NOT NULL,
  authority      VARCHAR(160)   NOT NULL DEFAULT '',
  tracking_code  VARCHAR(160)   NOT NULL DEFAULT '',
  status         ENUM('PENDING', 'PAID', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  paid_at        DATETIME(3)    NULL,
  created_at     DATETIME(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_invoice_code (invoice_code),
  KEY idx_payments_workspace_status (workspace_id, status),
  CONSTRAINT fk_pay_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pay_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pay_plan FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- تاریخچه تغییرناپذیر رویدادهای پرداخت (برای Idempotency و حسابرسی)
CREATE TABLE IF NOT EXISTS payment_events (
  id            CHAR(36)     NOT NULL,
  payment_id    CHAR(36)     NOT NULL,
  event_type    VARCHAR(64)  NOT NULL,
  payload_json  JSON         NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_payment_events_payment (payment_id),
  CONSTRAINT fk_pe_payment FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- کانال‌ها و مقاصد انتشار
CREATE TABLE IF NOT EXISTS channels (
  id            CHAR(36)     NOT NULL,
  workspace_id  CHAR(36)     NOT NULL,
  platform      VARCHAR(32)  NOT NULL,
  external_id   VARCHAR(160) NOT NULL,
  title         VARCHAR(200) NOT NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  config_json   JSON         NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_channels_ws_platform_ext (workspace_id, platform, external_id),
  CONSTRAINT fk_ch_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- توکن‌ها و اطلاعات احراز هویت رمزنگاری‌شده هر کانال/پیام‌رسان
CREATE TABLE IF NOT EXISTS channel_credentials (
  id              CHAR(36)     NOT NULL,
  workspace_id    CHAR(36)     NOT NULL,
  platform        VARCHAR(32)  NOT NULL,
  token_encrypted TEXT         NOT NULL,
  relay_url       VARCHAR(500) NOT NULL DEFAULT '',
  rotated_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_cc_ws_platform (workspace_id, platform),
  CONSTRAINT fk_cc_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- فایل‌های رسانه‌ای (مرجع شیء ذخیره‌سازی)
CREATE TABLE IF NOT EXISTS media_assets (
  id            CHAR(36)     NOT NULL,
  workspace_id  CHAR(36)     NOT NULL,
  storage_key   VARCHAR(500) NOT NULL,
  mime_type     VARCHAR(120) NOT NULL,
  size_bytes    BIGINT       NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_media_storage_key (storage_key),
  CONSTRAINT fk_media_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- صف پست‌های زمان‌بندی‌شده
CREATE TABLE IF NOT EXISTS scheduled_posts (
  id              CHAR(36)     NOT NULL,
  workspace_id    CHAR(36)     NOT NULL,
  created_by      CHAR(36)     NULL,
  kind            ENUM('delay', 'once', 'recurring') NOT NULL,
  status          ENUM('PENDING', 'LOCKED', 'SENT', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  run_at          DATETIME(3)  NOT NULL,
  payload_json    JSON         NOT NULL,
  attempts        INT          NOT NULL DEFAULT 0,
  last_error      TEXT         NOT NULL,
  idempotency_key VARCHAR(128) NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sched_idempotency (idempotency_key),
  KEY idx_scheduled_posts_due (status, run_at),
  CONSTRAINT fk_sched_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  CONSTRAINT fk_sched_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- تاریخچه پست‌های منتشرشده
CREATE TABLE IF NOT EXISTS published_posts (
  id              CHAR(36)     NOT NULL,
  workspace_id    CHAR(36)     NOT NULL,
  channel_id      CHAR(36)     NULL,
  external_msg_id VARCHAR(160) NOT NULL DEFAULT '',
  status          ENUM('SENT', 'FAILED') NOT NULL,
  published_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_pub_posts_workspace (workspace_id, published_at),
  CONSTRAINT fk_pub_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  CONSTRAINT fk_pub_channel FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- یکپارچه‌سازی‌های خارجی و ربات‌های انتقال
CREATE TABLE IF NOT EXISTS integrations (
  id            CHAR(36)     NOT NULL,
  workspace_id  CHAR(36)     NOT NULL,
  kind          VARCHAR(40)  NOT NULL,
  endpoint_url  VARCHAR(500) NOT NULL DEFAULT '',
  status        VARCHAR(24)  NOT NULL DEFAULT 'PENDING',
  config_json   JSON         NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  CONSTRAINT fk_int_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ثبت رخدادهای امنیتی و عملیاتی
CREATE TABLE IF NOT EXISTS audit_logs (
  id            CHAR(36)     NOT NULL,
  actor_user_id CHAR(36)     NULL,
  workspace_id  CHAR(36)     NULL,
  action        VARCHAR(120) NOT NULL,
  target_type   VARCHAR(80)  NOT NULL DEFAULT '',
  target_id     VARCHAR(160) NOT NULL DEFAULT '',
  details_json  JSON         NOT NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_audit_logs_created_at (created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_audit_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
