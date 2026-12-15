import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base
from dastyar.models.enums import MembershipKind, MembershipVerificationStatus


class MandatoryMembership(Base):
    """A channel/group Platform Admin requires membership in (section 13-14).
    `scope` is a free-form string, not an enum, so new scopes (section 17:
    "architecture must support new scopes") can be introduced by services
    without a migration — known values today: ALL_USERS, NEW_USERS_ONLY,
    BEFORE_PURCHASE, BEFORE_SERVICE, MODULE:<module_key>, FEATURE:<feature_key>.
    """

    __tablename__ = "mandatory_memberships"

    kind: Mapped[MembershipKind] = mapped_column()
    display_title: Mapped[str] = mapped_column(String(255))
    chat_id: Mapped[str] = mapped_column(String(64))
    invite_link: Mapped[str | None] = mapped_column(String(512), nullable=True)
    scope: Mapped[str] = mapped_column(String(64), default="ALL_USERS")
    display_order: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class MembershipVerification(Base):
    """Cached result of a real `getChatMember` check (section 15-16) — never
    trust a bare button click. `checked_at` drives the recheck TTL enforced
    in `services/force_subscription_service.py`.
    """

    __tablename__ = "membership_verifications"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    mandatory_membership_id: Mapped[str] = mapped_column(ForeignKey("mandatory_memberships.id"), index=True)
    status: Mapped[MembershipVerificationStatus] = mapped_column(default=MembershipVerificationStatus.PENDING)
    checked_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
