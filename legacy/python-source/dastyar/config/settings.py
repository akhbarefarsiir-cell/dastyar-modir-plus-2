from functools import lru_cache

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


INSECURE_SECRET_VALUES = frozenset({"", "insecure-dev-key", "change-me"})


class Settings(BaseSettings):
    """Process-wide configuration loaded from environment.

    Anything that is a per-tenant *product* setting (branding, plans, force
    subscription, payment methods, ...) does NOT live here — it lives in the
    `GlobalSetting` / `WorkspaceSetting` DB tables so Platform Admins and
    Workspace owners can change it without a redeploy. This module only holds
    process bootstrap config (secrets, connection strings) per section 3/19.
    """

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "development"
    secret_key: str = "insecure-dev-key"

    database_url: str = "postgresql+asyncpg://dastyar:dastyar@localhost:5432/dastyar"
    redis_url: str = "redis://localhost:6379/0"

    transfer_allow_private_urls: bool = True
    """Whether a Workspace may pair with a transfer bot (🔌 ربات‌های انتقال)
    whose address is a private/loopback IP — the normal case when the
    transfer bot runs on this same server or LAN. On a shared multi-tenant
    deployment set it to false so tenants can't make this server send HTTP
    requests into its own internal network."""

    telegram_bot_token: str = ""
    telegram_webhook_secret: str = "change-me"
    telegram_webhook_public_url: str = ""
    telegram_api_base_url: str = "https://api.telegram.org"
    """Base URL for the Telegram Bot API. The public api.telegram.org
    refuses to let a bot *download* any file over 20MB (`getFile failed:
    Bad Request: file is too big`) — a hard platform limit, not something
    any client-side code can work around. Pointing this at a self-hosted
    Local Bot API Server (e.g. `http://localhost:8081`) raises that cap to
    2000MB; both the aiogram Bot session (bot/main.py) and this module's
    own direct calls read this setting. Leave as the default to use the
    public API."""

    telegram_local_files_dir: str = ""
    """A Local Bot API Server running in --local mode (required for the
    2000MB cap above) stops serving files over HTTP — `getFile` instead
    returns an absolute path *inside that server's own filesystem*
    (verified: `/var/lib/telegram-bot-api/<token>/videos/file_0`, and its
    `/file/...` HTTP endpoint 404s on that path). Set this to wherever
    that same directory is reachable from THIS process — e.g. a Windows
    UNC path like `\\\\wsl.localhost\\Ubuntu\\home\\<user>\\telegram-bot-api-data`
    if the server's storage was bind-mounted into a WSL distro (NTFS
    can't hold the `:` in the token that the server uses as a directory
    name, so a plain Windows path won't work) — and files are read
    directly from disk instead of over HTTP. Leave empty to keep
    downloading over HTTP (correct for the public API; wrong the moment
    --local mode is on)."""
    telegram_local_files_container_dir: str = "/var/lib/telegram-bot-api"
    """The Local Bot API Server's own storage directory as it appears in
    `getFile`'s `file_path` (this is the server's own default, and what
    this project's setup docs mount `-v ...:/var/lib/telegram-bot-api`
    to) — the prefix stripped off before resolving a path under
    `telegram_local_files_dir`."""
    telegram_proxy_url: str = ""
    """http/https proxy for reaching api.telegram.org (e.g.
    `http://user:pass@host:port`) — needed wherever Telegram's own servers
    are blocked/filtered at the network level (getaddrinfo/connect
    failures to api.telegram.org are a network problem, not a bug in this
    codebase). Empty means connect directly. Only http/https proxies are
    supported here (aiohttp's plain `proxy=` kwarg); a socks5-only proxy
    needs a local http->socks5 bridge in front of it."""

    backup_bot_token: str = ""
    """Bot token for the second, fully separate "backup notifier" bot
    (`dastyar/backup_notifier/`) — NOT the same bot/token as
    `telegram_bot_token`. This bot only ever talks to the two hard-coded
    super admins in `dastyar/backup_notifier/security.py`; leaving this
    empty simply means that process doesn't start (see
    `dastyar/backup_notifier/main.py`)."""
    backup_bot_interval_hours: int = 12
    """How often the backup notifier bot sends a fresh source-code backup
    once both allowed super admins have started it."""
    backup_notifier_state_file: str = "backup_notifier_data/state.json"
    """Where the backup notifier bot persists who has started it and when
    the last backup was sent — a small local JSON file, not a DB table,
    since this is single-process ops state, not product data (see the
    module docstring in `dastyar/backup_notifier/state.py`). Must point at
    a path that survives container restarts (a mounted volume in
    docker-compose.yml)."""

    data_dir: str = "data"
    """Small runtime files of the bot process that are not product data:
    the start/stop marker (`bot/lifecycle.py`) and the backup switch file
    `report-backup.json` that the server's `backup.py` timer reads
    (`services/report_backup_switch.py`). Relative paths resolve from the
    working directory (the project root, `/app` in Docker, where
    docker-compose.yml bind-mounts `./data`), so the host sees the same
    file at `<project>/data/report-backup.json`."""

    rubika_bot_token: str = ""
    """Platform-wide Rubika bot token (شناسه‌ی ربات:PIN) — used for EVERY
    workspace's Telegram→Rubika channel link (`bot/handlers/channel_settings.py`'s
    Rubika wizard). A workspace only supplies which Rubika chat_id to post
    to and adds this one bot as admin there; workspaces no longer create
    their own Rubika bot. Leave empty to keep the "➕ افزودن مقصد جدید
    روبیکا" button showing a "not configured yet" message instead of a
    wizard that would only ever fail its connection test."""
    rubika_bot_link: str = ""
    """Public https://rubika.ir/<username> link for the bot above, shown in
    the connect wizard so a workspace owner can open it and add the bot to
    their channel/group."""

    bale_bot_token: str = ""
    """Same idea as `rubika_bot_token`, for Bale (tapi.bale.ir) — a normal
    Bale Bot API token from @BotFather inside Bale."""
    bale_bot_link: str = ""
    """Public https://ble.ir/<username> link for the bot above."""

    eitaa_bot_token: str = ""
    """Same idea as `rubika_bot_token`, for Eitaa via eitaayar.ir — the API
    key issued by eitaayar.ir for this bot. Unlike Rubika/Bale, the thing a
    workspace adds to their own Eitaa channel is eitaayar's own shared bot
    account (this token just identifies which eitaayar.ir "robot" record
    to send through), so there's no `eitaa_bot_link` here — the wizard
    prompt names it generically."""

    soroush_bot_token: str = ""
    """Same idea as `rubika_bot_token`, for Soroush Plus (bot.splus.ir)."""
    soroush_bot_link: str = ""
    """Public http://splus.ir/<username> link for the bot above."""

    igap_bot_token: str = ""
    """Same idea as `rubika_bot_token`, for iGap (آیگپ) — note this is a
    fundamentally different (protobuf, not JSON) API; see
    `dastyar/modules/telegram_igap/igap_client.py`'s module docstring."""
    igap_bot_link: str = ""
    """Public link (e.g. https://igap.net/<username>) for the bot above."""

    support_username: str = ""
    """Telegram username (without @) that the main menu's «🆘 پشتیبانی»
    button opens. Empty means the button replies that support isn't set
    up yet instead of linking anywhere."""
    announcement_channel_username: str = ""
    """Telegram username (without @) of this bot's own announcement
    channel, opened by the main menu's «📢 کانال ربات» button. Empty works
    like `support_username`."""
    default_channel_signature: str = ""
    """Platform-wide default signature (HTML allowed) appended to every
    channel's posts unless the channel sets its own or turns the default
    off. Empty means no default signature at all. In `.env` write line
    breaks as `\\n` inside double quotes."""

    # Comma-separated private allow-list; never commit real IDs.
    bootstrap_super_admin_telegram_ids: str = ""
    # Backward-compatible single-ID setting.
    bootstrap_super_admin_telegram_id: int | None = None

    @field_validator("bootstrap_super_admin_telegram_id", mode="before")
    @classmethod
    def _empty_str_to_none(cls, v):
        if v in ("", None):
            return None
        return v

    api_jwt_algorithm: str = "HS256"
    api_jwt_expire_minutes: int = 30

    abangateway_api_token: str = ""
    """Bootstrap/fallback AbanGateway token — real automatic card-to-card
    payments (`services/payment_gateway.py::AbanGatewayAdapter`) activate
    automatically as soon as a token exists here OR a Platform Admin sets
    one from inside the bot (`padmin:abantoken`, which always takes
    priority when set; see `get_effective_abangateway_token`)."""
    abangateway_base_url: str = "https://abangateway.ir"
    abangateway_public_callback_url: str = ""
    """Public HTTPS URL for `dastyar/api/payments_api.py`'s webhook (e.g.
    `https://yourdomain.example/payments/abangateway/callback`) — only
    reachable if `dastyar-api` is exposed behind a real domain+SSL (see
    docs/DEPLOYMENT.md section 7), which is NOT the default deployment.
    Leave empty to skip registering a webhook entirely; confirmation still
    happens via the `check_pending_gateway_payments` cron poll
    (`workers/tasks.py`), just up to ~1 minute slower."""

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"

    @model_validator(mode="after")
    def _reject_insecure_production_defaults(self):
        """A public deployment left on the sample values would let anyone
        forge API tokens (`secret_key` signs every JWT) or feed fake
        Telegram updates into `/bot/webhook` — refuse to start instead."""
        if not self.is_production:
            return self
        problems = []
        if self.secret_key in INSECURE_SECRET_VALUES:
            problems.append("SECRET_KEY (use: openssl rand -hex 32)")
        if self.telegram_webhook_public_url and self.telegram_webhook_secret in INSECURE_SECRET_VALUES:
            problems.append("TELEGRAM_WEBHOOK_SECRET")
        if problems:
            raise ValueError("ENVIRONMENT=production but these are still sample values: " + ", ".join(problems))
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
