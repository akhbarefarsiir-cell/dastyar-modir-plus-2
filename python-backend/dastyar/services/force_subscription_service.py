"""Force Subscription / Mandatory Membership engine (sections 13-18).

Design notes:
- `scope` on `MandatoryMembership` is a free string so new scopes can be
  added by Platform Admin without a code change (section 17). Known values
  are `ALL_USERS`, `NEW_USERS_ONLY`, `BEFORE_PURCHASE`, `BEFORE_SERVICE`,
  `MODULE:<module_key>`, `FEATURE:<feature_key>`.
- A verification is never considered valid forever: `RECHECK_TTL_SECONDS`
  forces a fresh `getChatMember` call periodically so a user who left a
  channel after the first check is caught (section 16). Only a positive
  result is reused (≤10 min); "not a member" is re-checked every time.
- A channel the bot can no longer check (removed, bot not admin, wrong id)
  never locks users out: it is skipped, logged, and the platform admins
  get one alert per channel per process (owner rule `bot-standard`).
"""

import asyncio
import datetime
import html
import logging
import re

import aiohttp

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.db.base import ensure_aware
from dastyar.i18n import t
from dastyar.integrations.telegram_api import TelegramAPIError, export_chat_invite_link, get_bot_id, get_chat, get_chat_member, send_message
from dastyar.models.force_subscription import MandatoryMembership, MembershipVerification
from dastyar.models.enums import MembershipVerificationStatus
from dastyar.models.platform import PlatformAdmin, User

logger = logging.getLogger(__name__)

RECHECK_TTL_SECONDS = 60 * 10
ALERT_SEND_TIMEOUT = 5.0

# Memberships whose broken state the admins were already told about (this process).
_alerted_broken: set[str] = set()

_TELEGRAM_STATUS_MAP = {
    "creator": MembershipVerificationStatus.VERIFIED,
    "administrator": MembershipVerificationStatus.VERIFIED,
    "member": MembershipVerificationStatus.VERIFIED,
    "left": MembershipVerificationStatus.LEFT,
    "kicked": MembershipVerificationStatus.NOT_JOINED,
}


def status_from_member(member: dict) -> MembershipVerificationStatus:
    """`restricted` counts only while the user is still in the chat (`is_member`)."""
    status = member.get("status")
    if status == "restricted":
        return MembershipVerificationStatus.VERIFIED if member.get("is_member") else MembershipVerificationStatus.NOT_JOINED
    return _TELEGRAM_STATUS_MAP.get(status, MembershipVerificationStatus.NOT_JOINED)


async def _admin_chat_ids(session: AsyncSession) -> list[int]:
    rows = await session.execute(
        select(User.telegram_user_id).join(PlatformAdmin, PlatformAdmin.user_id == User.id).where(PlatformAdmin.is_active.is_(True))
    )
    return sorted({row for row in rows.scalars() if row})


async def _alert_broken_membership(session: AsyncSession, membership: MandatoryMembership, error: str) -> None:
    """Tell every platform admin once that a mandatory channel can't be checked."""
    if membership.id in _alerted_broken:
        return
    _alerted_broken.add(membership.id)
    text = t(
        "fsub.broken_channel_alert", "fa",
        title=html.escape(membership.display_title), chat_id=html.escape(membership.chat_id), error=html.escape(error),
    )

    async def one(chat_id: int) -> None:
        try:
            await asyncio.wait_for(send_message(chat_id, text), ALERT_SEND_TIMEOUT)
        except Exception as exc:  # noqa: BLE001 — an alert must never break the user's request
            logger.warning("broken-channel alert to %s not sent: %s", chat_id, exc)

    try:
        chat_ids = await _admin_chat_ids(session)
    except Exception:  # noqa: BLE001
        logger.exception("could not load admins for the broken-channel alert")
        return
    await asyncio.gather(*(one(chat_id) for chat_id in chat_ids))


def required_scopes(*, is_new_user: bool = False, before_purchase: bool = False, before_service: bool = False,
                     module_key: str | None = None, feature_key: str | None = None) -> list[str]:
    scopes = ["ALL_USERS"]
    if is_new_user:
        scopes.append("NEW_USERS_ONLY")
    if before_purchase:
        scopes.append("BEFORE_PURCHASE")
    if before_service:
        scopes.append("BEFORE_SERVICE")
    if module_key:
        scopes.append(f"MODULE:{module_key}")
    if feature_key:
        scopes.append(f"FEATURE:{feature_key}")
    return scopes


async def get_active_memberships(session: AsyncSession, scopes: list[str]) -> list[MandatoryMembership]:
    result = await session.execute(
        select(MandatoryMembership)
        .where(MandatoryMembership.is_active.is_(True), MandatoryMembership.scope.in_(scopes))
        .order_by(MandatoryMembership.display_order)
    )
    return list(result.scalars().all())


async def _get_or_create_verification(session: AsyncSession, user_id: str, membership_id: str) -> MembershipVerification:
    row = (
        await session.execute(
            select(MembershipVerification).where(
                MembershipVerification.user_id == user_id,
                MembershipVerification.mandatory_membership_id == membership_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        row = MembershipVerification(user_id=user_id, mandatory_membership_id=membership_id)
        session.add(row)
        await session.flush()
    return row


def _is_stale(verification: MembershipVerification) -> bool:
    if verification.status != MembershipVerificationStatus.VERIFIED:
        return True
    if verification.checked_at is None:
        return True
    age = datetime.datetime.now(datetime.timezone.utc) - ensure_aware(verification.checked_at)
    return age.total_seconds() > RECHECK_TTL_SECONDS


async def verify_membership(session: AsyncSession, user_id: str, telegram_user_id: int, membership: MandatoryMembership) -> MembershipVerification:
    """Calls Telegram's real `getChatMember` — the only source of truth.
    Clicking "I joined" in the UI only triggers this function; it never by
    itself sets a status (section 15).
    """
    verification = await _get_or_create_verification(session, user_id, membership.id)
    try:
        member = await get_chat_member(membership.chat_id, telegram_user_id)
        status = status_from_member(member)
        _alerted_broken.discard(membership.id)
    except (TelegramAPIError, aiohttp.ClientError, asyncio.TimeoutError) as exc:
        # The #1 cause in practice: `membership.chat_id` isn't a format
        # Telegram's getChatMember accepts (needs "@username" or the
        # numeric "-100..." id — a bare username or the wrong id fails
        # every single check, silently, for every user, forever, and
        # nothing about the mandatory-membership screen looks broken).
        # This used to be swallowed with no trace anywhere; log it so a
        # Platform Admin actually has something to go on.
        logger.warning(
            "getChatMember failed for mandatory_membership_id=%s chat_id=%r telegram_user_id=%s: %s",
            membership.id, membership.chat_id, telegram_user_id, exc,
        )
        verification.status = MembershipVerificationStatus.RECHECK_REQUIRED
        verification.checked_at = datetime.datetime.now(datetime.timezone.utc)
        await session.flush()
        await _alert_broken_membership(session, membership, str(exc))
        return verification

    verification.status = status
    verification.checked_at = datetime.datetime.now(datetime.timezone.utc)
    await session.flush()
    return verification


_LINK_RE = re.compile(r"^(?:https?://)?(?:t\.me|telegram\.me)/([A-Za-z][A-Za-z0-9_]{3,})/?$")
_USERNAME_RE = re.compile(r"^@?([A-Za-z][A-Za-z0-9_]{3,})$")


class BotNotChannelAdmin(Exception):
    def __init__(self, status: str | None):
        super().__init__(status)
        self.status = status or "—"


def normalize_chat_ref(text: str) -> str:
    """`@name`, `name`, `t.me/name` → `@name`; a `-100…` id (or anything else) is kept as is."""
    text = (text or "").strip()
    match = _LINK_RE.match(text) or _USERNAME_RE.match(text)
    return f"@{match.group(1)}" if match else text


async def inspect_channel(chat_ref: str) -> dict:
    """Live check before a channel is saved: the bot must be an admin there.
    Returns `{"chat_id", "title", "invite_link"}` with the numeric chat id
    (survives a username change). Raises `TelegramAPIError` when Telegram
    can't find the chat, `BotNotChannelAdmin` when the bot isn't an admin.
    """
    member = await get_chat_member(chat_ref, get_bot_id())
    if member.get("status") not in ("administrator", "creator"):
        raise BotNotChannelAdmin(member.get("status"))
    chat = await get_chat(chat_ref)
    invite_link = f"https://t.me/{chat['username']}" if chat.get("username") else chat.get("invite_link")
    if not invite_link:
        try:
            invite_link = await export_chat_invite_link(chat_ref)
        except TelegramAPIError as exc:
            logger.warning("exportChatInviteLink failed for %r: %s", chat_ref, exc)
            invite_link = None
    return {"chat_id": str(chat.get("id", chat_ref)), "title": chat.get("title") or chat_ref, "invite_link": invite_link}


async def create_membership(
    session: AsyncSession,
    *,
    kind,
    display_title: str,
    chat_id: str,
    invite_link: str | None = None,
    scope: str = "ALL_USERS",
    display_order: int = 0,
) -> MandatoryMembership:
    """Platform Admin CRUD (section 14) — no channel/group is ever
    hard-coded; this is the only place rows in this table are created.
    """
    membership = MandatoryMembership(
        kind=kind,
        display_title=display_title,
        chat_id=chat_id,
        invite_link=invite_link,
        scope=scope,
        display_order=display_order,
    )
    session.add(membership)
    await session.flush()
    return membership


async def set_membership_active(session: AsyncSession, membership: MandatoryMembership, active: bool) -> None:
    membership.is_active = active
    await session.flush()


async def update_membership_title(session: AsyncSession, membership: MandatoryMembership, display_title: str) -> MandatoryMembership:
    membership.display_title = display_title
    await session.flush()
    return membership


async def update_membership_chat_id(session: AsyncSession, membership: MandatoryMembership, chat_id: str) -> MandatoryMembership:
    """Changing `chat_id` invalidates every cached `MembershipVerification`
    for this row (they were checked against the *old* chat) — deleting them
    forces a fresh `getChatMember` call for everyone next time `check_all`
    runs, instead of wrongly trusting a stale VERIFIED/NOT_JOINED result
    that was never actually checked against the new chat.
    """
    membership.chat_id = chat_id
    await session.execute(delete(MembershipVerification).where(MembershipVerification.mandatory_membership_id == membership.id))
    await session.flush()
    return membership


async def update_membership_invite_link(session: AsyncSession, membership: MandatoryMembership, invite_link: str | None) -> MandatoryMembership:
    membership.invite_link = invite_link
    await session.flush()
    return membership


async def update_membership_display_order(session: AsyncSession, membership: MandatoryMembership, display_order: int) -> MandatoryMembership:
    membership.display_order = display_order
    await session.flush()
    return membership


async def delete_membership(session: AsyncSession, membership: MandatoryMembership) -> None:
    """Cached verifications reference the row (FK without ON DELETE), so they go first."""
    await session.execute(delete(MembershipVerification).where(MembershipVerification.mandatory_membership_id == membership.id))
    _alerted_broken.discard(membership.id)
    await session.delete(membership)
    await session.flush()


async def check_all(session: AsyncSession, user_id: str, telegram_user_id: int, scopes: list[str]) -> list[MandatoryMembership]:
    """Returns the list of memberships still NOT satisfied. Empty list means
    the user may proceed. Only re-hits Telegram for memberships whose cached
    verification is missing/stale. A membership Telegram can't check right
    now (RECHECK_REQUIRED after a fresh check) is skipped, never blocking.
    """
    memberships = await get_active_memberships(session, scopes)
    pending: list[MandatoryMembership] = []
    for membership in memberships:
        verification = await _get_or_create_verification(session, user_id, membership.id)
        if _is_stale(verification):
            verification = await verify_membership(session, user_id, telegram_user_id, membership)
        if verification.status == MembershipVerificationStatus.RECHECK_REQUIRED:
            continue  # broken channel: logged + admins alerted in verify_membership
        if verification.status != MembershipVerificationStatus.VERIFIED:
            pending.append(membership)
    return pending
