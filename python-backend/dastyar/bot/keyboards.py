from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    ReplyKeyboardMarkup,
)

from dastyar.i18n import LANGUAGE_NAMES, SUPPORTED_LANGUAGES, t


def pre_subscription_keyboard(lang: str, *, is_platform_admin: bool = False) -> ReplyKeyboardMarkup:
    """Shown once the Force-Subscription Gate has passed and the Workspace
    has been named, but before it has an active Subscription — every row
    here either helps the user get a subscription or is always-reachable
    (support/announcement channel), per the onboarding funnel spec.
    """
    rows: list[list[KeyboardButton]] = [
        [KeyboardButton(text=t("menu.pre_guide", lang))],
        [KeyboardButton(text=t("menu.pre_intro", lang))],
        [KeyboardButton(text=t("menu.pre_trial", lang)), KeyboardButton(text=t("menu.pre_purchase", lang))],
        [KeyboardButton(text=t("menu.support", lang))],
        [KeyboardButton(text=t("menu.channel", lang))],
        [KeyboardButton(text=t("menu.settings", lang))],
    ]
    if is_platform_admin:
        rows.append([KeyboardButton(text=t("menu.platform_admin_button", lang))])
    return ReplyKeyboardMarkup(keyboard=rows, resize_keyboard=True, is_persistent=True)


def post_subscription_keyboard(lang: str, *, is_platform_admin: bool = False) -> ReplyKeyboardMarkup:
    """Shown once the Workspace has an active Subscription (or trial) — the
    Post-Subscription Main Panel. There is deliberately no "send content"
    button: per the redesign spec, publishing happens by sending or
    forwarding content straight to the bot with no menu step at all
    (`bot/handlers/auto_publish.py`), routed to every Channel marked as a
    default destination — "📌 کانال‌های پیش‌فرض" is where that's picked.

    "⚙️ تنظیمات" (language + workspace rename,
    `bot/handlers/settings.py::on_settings_menu`) used to be dropped from
    this panel entirely once a Workspace subscribed — still reachable via
    `pre_subscription_keyboard`, but with no way back to it after
    subscribing. Kept here too now, same as before subscribing.

    "🔄 پیام‌رسان‌های داخلی" (`bot/handlers/internal_messengers.py`) is
    where a Workspace turns each internal-messenger module (Rubika/Bale/
    Eitaa) on/off — moved out of ⚙️ تنظیمات per the redesign ask, since
    it's a distinct on/off decision, not a general workspace setting.
    Actually connecting a Channel to one still happens per-channel, from
    `bot/handlers/channel_settings.py`'s own "🔄 اتصال به ..." buttons —
    this screen only controls whether that's reachable at all.
    """
    rows: list[list[KeyboardButton]] = [
        [KeyboardButton(text=t("menu.help", lang))],
        [KeyboardButton(text=t("menu.channels", lang)), KeyboardButton(text=t("menu.default_channels", lang))],
        [KeyboardButton(text=t("menu.admins", lang)), KeyboardButton(text=t("menu.post_credit_status", lang))],
        [KeyboardButton(text=t("menu.support", lang)), KeyboardButton(text=t("menu.channel", lang)), KeyboardButton(text=t("menu.reports", lang))],
        [KeyboardButton(text=t("menu.internal_messengers", lang)), KeyboardButton(text=t("menu.settings", lang))],
    ]
    if is_platform_admin:
        rows.append([KeyboardButton(text=t("menu.platform_admin_button", lang))])
    return ReplyKeyboardMarkup(keyboard=rows, resize_keyboard=True, is_persistent=True)


def back_button(target: str = "menu:home", lang: str = "fa") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=target)]])


def confirm_cancel(confirm_cb: str, cancel_cb: str, lang: str = "fa") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[[
            InlineKeyboardButton(text=t("common.confirm", lang), callback_data=confirm_cb),
            InlineKeyboardButton(text=t("common.cancel", lang), callback_data=cancel_cb),
        ]]
    )


def language_picker(lang: str = "fa") -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=LANGUAGE_NAMES[code], callback_data=f"lang:set:{code}")] for code in SUPPORTED_LANGUAGES]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:settings")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def platform_admin_menu(lang: str = "fa") -> ReplyKeyboardMarkup:
    """Section 6: a separate screen from the Workspace panel — but,
    per direct request, rendered the exact same way (a persistent bottom
    Reply Keyboard), not inline buttons attached under a chat message.
    Sending this replaces whatever Reply Keyboard was showing (the
    Workspace one), which is exactly how a distinct "panel" should read;
    `padmin.menu.exit` (handled in `bot/handlers/start.py`) sends the
    Workspace one back.
    """
    rows = [
        [KeyboardButton(text=t("padmin.menu.dashboard", lang)), KeyboardButton(text=t("padmin.menu.monitoring", lang))],
        [KeyboardButton(text=t("padmin.menu.users", lang)), KeyboardButton(text=t("padmin.menu.payments", lang))],
        [KeyboardButton(text=t("padmin.menu.plans", lang)), KeyboardButton(text=t("padmin.menu.force_sub", lang))],
        [KeyboardButton(text=t("padmin.menu.admins", lang)), KeyboardButton(text=t("padmin.menu.bot_status", lang))],
        [KeyboardButton(text=t("padmin.menu.security", lang)), KeyboardButton(text=t("padmin.menu.report_backup", lang))],
        [KeyboardButton(text=t("padmin.menu.user_defaults", lang))],
        [KeyboardButton(text=t("padmin.menu.exit", lang))],
    ]
    return ReplyKeyboardMarkup(keyboard=rows, resize_keyboard=True, is_persistent=True)
