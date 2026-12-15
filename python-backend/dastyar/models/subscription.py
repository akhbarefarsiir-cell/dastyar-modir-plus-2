import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from dastyar.db.base import Base
from dastyar.models.enums import PaymentMethod, PaymentStatus, SubscriptionStatus


class Plan(Base):
    """Platform Admin-defined subscription tier (section 22). `limits` is a
    JSON bag rather than dedicated columns so new limit types (e.g. a
    future `ai_requests_per_month`) can be introduced without a migration —
    services read limits by key and treat a missing key as "unlimited" only
    where explicitly documented.
    """

    __tablename__ = "plans"

    key: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(128))
    # None = price not decided yet ("TBD", shown as such in the UI) — distinct
    # from 0, which means an actually free plan (e.g. the free-trial plan).
    price: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True, default=None)
    currency: Mapped[str] = mapped_column(String(8), default="IRT")
    duration_days: Mapped[int] = mapped_column(Integer, default=30)
    limits: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Cap on how many Subscriptions may be ACTIVE on this plan at once — None
    # (the default) means unlimited. Enforced at activation time in
    # `subscription_service._activate_subscription`, the single choke point
    # every activation path (free trial/gateway/card-to-card/coordination)
    # already goes through.
    max_subscribers: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)


class Subscription(Base):
    __tablename__ = "subscriptions"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    plan_id: Mapped[str] = mapped_column(ForeignKey("plans.id"))
    status: Mapped[SubscriptionStatus] = mapped_column(default=SubscriptionStatus.PENDING)
    started_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)

    plan: Mapped["Plan"] = relationship()


class Payment(Base):
    """Backs all three payment methods from section 21. `method` decides
    which fields are meaningful: GATEWAY uses `gateway_reference`,
    CARD_TO_CARD/MANUAL_REQUEST use `receipt_file_id` + the review fields.
    Approval always goes through `services/subscription_service.py` so a
    Payment can never silently activate a Subscription outside the audited
    path.
    """

    __tablename__ = "payments"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    subscription_id: Mapped[str | None] = mapped_column(ForeignKey("subscriptions.id"), nullable=True)
    plan_id: Mapped[str] = mapped_column(ForeignKey("plans.id"))
    # Who actually typed/submitted this request (Workspace member, not
    # necessarily the owner) — nullable because GATEWAY payments have no
    # single "requester" step a human filled in. Never hard-deleted (Users
    # are anonymized+suspended, not dropped — see `delete_user`), so this FK
    # always stays resolvable for as long as the Payment row exists.
    requester_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    method: Mapped[PaymentMethod] = mapped_column()
    amount: Mapped[float] = mapped_column(Numeric(18, 2))
    status: Mapped[PaymentStatus] = mapped_column(default=PaymentStatus.PENDING_REVIEW)
    gateway_reference: Mapped[str | None] = mapped_column(String(128), nullable=True)
    receipt_file_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Free-text details the user typed for a manual/"coordination with admin"
    # request — shown to the reviewing admin alongside the request.
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(ForeignKey("platform_admins.id"), nullable=True)
    reviewed_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    plan: Mapped["Plan"] = relationship()
