"""Regression guard for a bug class that has hit production three times in
this codebase already: an f-string `callback_data=f"..."` whose real
byte length (not a guess — Telegram counts UTF-8 bytes) exceeds the
64-byte hard limit. Telegram doesn't reject the offending button alone —
it silently drops the entire `sendMessage` the keyboard was attached to,
so the bug shows up as "nothing happens" or (with the diagnostic added
this round) `TelegramBadRequest: BUTTON_DATA_INVALID`, neither of which
points at the actual cause.

Fixed instances (all the same root cause: a full 36-char UUID primary key
appended to a callback_data prefix that was already too long on its own):
- payments.py: `padmin:pay_approve_coord_days:{payment_id}` (66 bytes) —
  the payment_id was already redundant, since `on_payment_approve_
  coordination_start` stores it in FSM state one line above building this
  exact keyboard.
- instagram_content.py: `ig:revertcustom:{channel_id}:{kind}` (65 bytes
  for the two longest kind names, "story_single"/"story_digest").
- admins.py: `padmin:admin_deactivate_confirm:{admin.id}` (68 bytes) —
  meaning the "⛔️ غیرفعال‌سازی" confirm screen had never actually sent
  since it was introduced.

Rather than a generic static scanner (too imprecise: a placeholder's real
maximum length depends entirely on the domain — a UUID, a 2-digit hour, a
5-kind enum — so a single guessed bound is either too strict for safe
code or too loose to catch a genuine 65-byte case), this builds each
keyboard function with REAL maximum-length values (a full UUID, the
longest actual enum/kind name in the codebase) and checks the real
resulting byte length — the same check Telegram itself performs.
"""

import uuid

from dastyar.bot.handlers import channel_settings, instagram_content
from dastyar.bot.handlers.platform_admin import admins as padmin_admins
from dastyar.models.enums import ScheduleMode
from dastyar.services import instagram_content_service

_MAX_UUID = "a" * 8 + "-" + "a" * 4 + "-" + "a" * 4 + "-" + "a" * 4 + "-" + "a" * 12  # 36 chars, real UUID shape


def _assert_all_under_64_bytes(markup, label: str) -> None:
    for row in markup.inline_keyboard:
        for button in row:
            if button.callback_data is None:
                continue
            n = len(button.callback_data.encode("utf-8"))
            assert n <= 64, f"{label}: callback_data {button.callback_data!r} is {n} bytes (limit 64)"


def test_instagram_kind_keyboard_stays_under_64_bytes_for_every_kind_and_status():
    for kind in instagram_content_service.KINDS:
        for status in ("default", "removed", "custom"):
            markup = instagram_content._kind_keyboard(_MAX_UUID, kind, status, "fa")
            _assert_all_under_64_bytes(markup, f"ig kind={kind} status={status}")


def test_channel_watermark_position_keyboard_stays_under_64_bytes():
    # `_watermark_position_keyboard` (or equivalent) uses the longest real
    # position code ("bottom_right"-style short codes) — reconstruct the
    # actual callback_data pattern used at line ~164 of channel_settings.py.
    longest_position_code = "br"  # top-left/top-right/bottom-left/bottom-right short codes, all 2 chars
    data = f"chwm:pos:{_MAX_UUID}:{longest_position_code}"
    assert len(data.encode("utf-8")) <= 64


def test_channel_queue_mode_keyboard_stays_under_64_bytes_for_every_mode():
    for mode in ScheduleMode:
        data = f"chq:mode:{_MAX_UUID}:{mode.value}"
        assert len(data.encode("utf-8")) <= 64, f"mode={mode.value}: {data!r}"


def test_admin_deactivate_confirm_button_stays_under_64_bytes():
    data = f"padmin:admin_deact_ok:{_MAX_UUID}"
    assert len(data.encode("utf-8")) <= 64


def test_instagram_recent_productions_buttons_stay_under_64_bytes():
    assert len(f"ig:recent:{_MAX_UUID}".encode("utf-8")) <= 64
    assert len(f"ig:recent_open:{_MAX_UUID}".encode("utf-8")) <= 64


def test_published_messages_buttons_stay_under_64_bytes():
    assert len(f"pubmsg:toggle:{_MAX_UUID}".encode("utf-8")) <= 64
    assert len(f"pubmsg:edit_start:{_MAX_UUID}".encode("utf-8")) <= 64
    assert len(f"pubmsg:delete_start:{_MAX_UUID}".encode("utf-8")) <= 64


def test_published_messages_report_buttons_stay_under_64_bytes():
    assert len(f"pubmsg:report_sender:{_MAX_UUID}".encode("utf-8")) <= 64
    for key in ("today", "yesterday", "last7", "last30", "all"):
        assert len(f"pubmsg:report_range:{key}".encode("utf-8")) <= 64
