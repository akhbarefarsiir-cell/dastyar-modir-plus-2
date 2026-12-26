-- ============================================================================
-- دستیار مدیر پلاس (Dastyar Modir Plus) — Portable Relational Schema (PostgreSQL)
-- ============================================================================
-- این اسکریپت ساختار هدف پایگاه داده اصلی را برای مهاجرت بدون ازدست‌دادن اطلاعات
-- تعریف می‌کند. کلیدها و روابط به‌گونه‌ای طراحی شده‌اند که با حداقل تغییر روی
-- MySQL 8+ یا SQLite 3+ نیز قابل پیاده‌سازی باشند.
--
-- اجرای اولیه روی PostgreSQL:
--   psql "$DATABASE_URL" -f docs/sql/schema.sql
-- ============================================================================

-- جدول تطبیقی برای آداپتور KeyValueStoreAdapter (مهاجرت فوری بدون تغییر ماژول‌ها)
CREATE TABLE IF NOT EXISTS platform_kv (
  namespace     VARCHAR(120) PRIMARY KEY,
  value_json    JSONB        NOT NULL,
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- کاربران و هویت واحد
CREATE TABLE IF NOT EXISTS users (
  id                UUID         PRIMARY KEY,
  firebase_uid      VARCHAR(128) UNIQUE,
  telegram_user_id  BIGINT       UNIQUE,
  email             VARCHAR(255) UNIQUE,
  full_name         VARCHAR(160) NOT NULL DEFAULT '',
  status            VARCHAR(24)  NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'PENDING')),
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- فضاهای کاری (سازمان‌ها)
CREATE TABLE IF NOT EXISTS workspaces (
  id            UUID         PRIMARY KEY,
  owner_user_id UUID         NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  slug          VARCHAR(100) UNIQUE NOT NULL,
  title         VARCHAR(160) NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- اعضای فضای کاری و نقش‌های RBAC
CREATE TABLE IF NOT EXISTS workspace_members (
  id            UUID         PRIMARY KEY,
  workspace_id  UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       UUID         REFERENCES users(id) ON DELETE SET NULL,
  email         VARCHAR(255) NOT NULL,
  display_name  VARCHAR(120) NOT NULL DEFAULT '',
  role          VARCHAR(24)  NOT NULL
    CHECK (role IN ('OWNER', 'ADMIN', 'EDITOR', 'VIEWER')),
  status        VARCHAR(24)  NOT NULL DEFAULT 'INVITED'
    CHECK (status IN ('ACTIVE', 'INVITED', 'REVOKED')),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, email)
);

-- پلن‌های اشتراک
CREATE TABLE IF NOT EXISTS plans (
  id            VARCHAR(64)    PRIMARY KEY,
  name          VARCHAR(120)   NOT NULL,
  price_toman   NUMERIC(18, 2) NOT NULL CHECK (price_toman >= 0),
  duration_days INTEGER        NOT NULL CHECK (duration_days > 0),
  features_json JSONB          NOT NULL DEFAULT '{}'::jsonb,
  is_active     BOOLEAN        NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- اشتراک‌های فعال هر فضای کاری
CREATE TABLE IF NOT EXISTS subscriptions (
  id            UUID         PRIMARY KEY,
  workspace_id  UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  plan_id       VARCHAR(64)  NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  status        VARCHAR(24)  NOT NULL
    CHECK (status IN ('TRIAL', 'ACTIVE', 'EXPIRED', 'CANCELLED')),
  starts_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  expires_at    TIMESTAMPTZ  NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- سفارش‌ها و تراکنش‌های پرداخت (مبلغ با دقت NUMERIC، نه Float)
CREATE TABLE IF NOT EXISTS payments (
  id             UUID           PRIMARY KEY,
  invoice_code   VARCHAR(64)    UNIQUE NOT NULL,
  workspace_id   UUID           NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  user_id        UUID           NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  plan_id        VARCHAR(64)    NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  gateway        VARCHAR(40)    NOT NULL DEFAULT 'abangateway',
  amount_toman   NUMERIC(18, 2) NOT NULL CHECK (amount_toman > 0),
  authority      VARCHAR(160)   NOT NULL DEFAULT '',
  tracking_code  VARCHAR(160)   NOT NULL DEFAULT '',
  status         VARCHAR(24)    NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CANCELLED')),
  paid_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- تاریخچه تغییرناپذیر رویدادهای پرداخت (برای Idempotency و حسابرسی)
CREATE TABLE IF NOT EXISTS payment_events (
  id            UUID         PRIMARY KEY,
  payment_id    UUID         NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  event_type    VARCHAR(64)  NOT NULL,
  payload_json  JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- کانال‌ها و مقاصد انتشار
CREATE TABLE IF NOT EXISTS channels (
  id            UUID         PRIMARY KEY,
  workspace_id  UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform      VARCHAR(32)  NOT NULL,
  external_id   VARCHAR(160) NOT NULL,
  title         VARCHAR(200) NOT NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  config_json   JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, platform, external_id)
);

-- توکن‌ها و اطلاعات احراز هویت رمزنگاری‌شده هر کانال/پیام‌رسان
CREATE TABLE IF NOT EXISTS channel_credentials (
  id              UUID         PRIMARY KEY,
  workspace_id    UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform        VARCHAR(32)  NOT NULL,
  token_encrypted TEXT         NOT NULL,
  relay_url       VARCHAR(500) NOT NULL DEFAULT '',
  rotated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, platform)
);

-- فایل‌های رسانه‌ای (مرجع شیء ذخیره‌سازی)
CREATE TABLE IF NOT EXISTS media_assets (
  id            UUID         PRIMARY KEY,
  workspace_id  UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  storage_key   VARCHAR(500) NOT NULL UNIQUE,
  mime_type     VARCHAR(120) NOT NULL,
  size_bytes    BIGINT       NOT NULL CHECK (size_bytes >= 0),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- صف پست‌های زمان‌بندی‌شده
CREATE TABLE IF NOT EXISTS scheduled_posts (
  id              UUID         PRIMARY KEY,
  workspace_id    UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by      UUID         REFERENCES users(id) ON DELETE SET NULL,
  kind            VARCHAR(24)  NOT NULL CHECK (kind IN ('delay', 'once', 'recurring')),
  status          VARCHAR(24)  NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'LOCKED', 'SENT', 'FAILED', 'CANCELLED')),
  run_at          TIMESTAMPTZ  NOT NULL,
  payload_json    JSONB        NOT NULL,
  attempts        INTEGER      NOT NULL DEFAULT 0,
  last_error      TEXT         NOT NULL DEFAULT '',
  idempotency_key VARCHAR(128) UNIQUE,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- تاریخچه پست‌های منتشرشده
CREATE TABLE IF NOT EXISTS published_posts (
  id              UUID         PRIMARY KEY,
  workspace_id    UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel_id      UUID         REFERENCES channels(id) ON DELETE SET NULL,
  external_msg_id VARCHAR(160) NOT NULL DEFAULT '',
  status          VARCHAR(24)  NOT NULL CHECK (status IN ('SENT', 'FAILED')),
  published_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- یکپارچه‌سازی‌های خارجی و ربات‌های انتقال
CREATE TABLE IF NOT EXISTS integrations (
  id            UUID         PRIMARY KEY,
  workspace_id  UUID         NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind          VARCHAR(40)  NOT NULL,
  endpoint_url  VARCHAR(500) NOT NULL DEFAULT '',
  status        VARCHAR(24)  NOT NULL DEFAULT 'PENDING',
  config_json   JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ثبت رخدادهای امنیتی و عملیاتی
CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID         PRIMARY KEY,
  actor_user_id UUID         REFERENCES users(id) ON DELETE SET NULL,
  workspace_id  UUID         REFERENCES workspaces(id) ON DELETE SET NULL,
  action        VARCHAR(120) NOT NULL,
  target_type   VARCHAR(80)  NOT NULL DEFAULT '',
  target_id     VARCHAR(160) NOT NULL DEFAULT '',
  details_json  JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ایندکس‌های ضروری عملکرد
CREATE INDEX IF NOT EXISTS idx_payments_workspace_status ON payments (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_scheduled_posts_due ON scheduled_posts (status, run_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_workspace_exp ON subscriptions (workspace_id, expires_at);
