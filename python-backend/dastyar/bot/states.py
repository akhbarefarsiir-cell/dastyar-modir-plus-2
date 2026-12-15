from aiogram.fsm.state import State, StatesGroup


class AddChannel(StatesGroup):
    waiting_name = State()
    waiting_chat_id = State()


class CreateWorkspace(StatesGroup):
    waiting_name = State()


class RenameWorkspace(StatesGroup):
    waiting_name = State()


class InviteMember(StatesGroup):
    waiting_username = State()
    waiting_role = State()


class AddMandatoryMembership(StatesGroup):
    waiting_title = State()
    waiting_chat_id = State()
    waiting_link = State()


class EditMembershipTitle(StatesGroup):
    waiting_title = State()


class EditMembershipChatId(StatesGroup):
    waiting_chat_id = State()


class EditMembershipLink(StatesGroup):
    waiting_link = State()


class EditMembershipOrder(StatesGroup):
    waiting_order = State()


class AddPlatformAdmin(StatesGroup):
    waiting_telegram_id = State()


class EditPlanPrice(StatesGroup):
    waiting_price = State()


class EditPlanName(StatesGroup):
    waiting_name = State()


class AbanGatewayTokenSetup(StatesGroup):
    waiting_token = State()


class SearchUser(StatesGroup):
    waiting_query = State()


class BotStatusSchedule(StatesGroup):
    waiting_minutes = State()


class AddPlan(StatesGroup):
    waiting_name = State()
    waiting_price = State()
    waiting_duration_days = State()
    waiting_channels_limit = State()
    waiting_destinations_limit = State()
    waiting_admins_limit = State()
    waiting_max_subscribers = State()


class EditPlanMaxSubscribers(StatesGroup):
    waiting_max_subscribers = State()


class CoordinationRequest(StatesGroup):
    waiting_details = State()


class ApproveCoordination(StatesGroup):
    waiting_duration_days = State()
    waiting_expires_date = State()


class AddFormattingRule(StatesGroup):
    waiting_phrase = State()
    waiting_match_type = State()
    waiting_pattern = State()
    waiting_emoji = State()
    waiting_priority = State()


class WatermarkSetup(StatesGroup):
    waiting_logo = State()


class ChannelSignatureSetup(StatesGroup):
    waiting_text = State()


class ChannelQueueDelaySetup(StatesGroup):
    waiting_minutes = State()


class ChannelWatermarkSetup(StatesGroup):
    waiting_logo = State()


class ChannelFontSetup(StatesGroup):
    waiting_upload = State()


class ChannelRubikaSetup(StatesGroup):
    waiting_name = State()
    waiting_chat_id = State()


class ChannelBaleSetup(StatesGroup):
    waiting_name = State()
    waiting_chat_id = State()


class ChannelEitaaSetup(StatesGroup):
    waiting_name = State()
    waiting_chat_id = State()


class ChannelSoroushSetup(StatesGroup):
    waiting_name = State()
    waiting_chat_id = State()


class ChannelIgapSetup(StatesGroup):
    waiting_name = State()
    waiting_chat_id = State()


class PlatformUserDefaults(StatesGroup):
    """پنل مدیریت → 🧩 تنظیمات پیش‌فرض کاربران: uploading a replacement for
    the platform-wide default watermark logo, or for one of the 5
    "🎬 محتوای اینستاگرامی" kinds' default background images.
    """

    waiting_watermark_upload = State()
    waiting_instagram_upload = State()
    waiting_font_upload = State()


class InstagramContentGenerate(StatesGroup):
    """"🎬 محتوای اینستاگرامی" per-channel generation wizard — the target
    channel + kind are fixed by which button the user came from (stored in
    FSM data), so unlike `StoryGenerate` there is no channel-picking step.
    """

    waiting_title = State()
    waiting_body = State()
    waiting_custom_background = State()
    waiting_caption = State()


class PublishedMessagesManage(StatesGroup):
    """"📊 گزارش‌ها → 🗂 آخرین پیام‌های منتشرشده": editing a single published
    post's text/caption in place. Bulk-select delete needs no state of its
    own beyond FSM data (`pubmsg_selected`) — only the text-input step for
    a single edit needs a real wizard state.
    """

    waiting_new_caption = State()


class PlatformTwoFactorVerify(StatesGroup):
    waiting_code = State()


class PlatformTwoFactorSetup(StatesGroup):
    waiting_code = State()


class PlatformTwoFactorDisable(StatesGroup):
    waiting_code = State()


class TransferPairing(StatesGroup):
    """"🔄 پیام‌رسان‌های داخلی → 🔌 ربات‌های انتقال → ➕": the transfer bot's
    address, then the one-time pairing code shown in that bot's own menu."""

    waiting_url = State()
    waiting_code = State()


class ChannelTransferDestination(StatesGroup):
    """A channel's "🔁 ربات‌های انتقال → ➕ → مقصد جدید": a new destination
    created on the transfer bot itself (name, then chat id/link). The chosen
    channel, connection and messenger live in FSM data."""

    waiting_name = State()
    waiting_chat_id = State()
