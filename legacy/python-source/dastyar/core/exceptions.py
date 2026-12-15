class DastyarError(Exception):
    """Base class for all application-raised errors."""


class NotAuthenticated(DastyarError):
    pass


class PermissionDenied(DastyarError):
    def __init__(self, permission_key: str):
        self.permission_key = permission_key
        super().__init__(f"missing permission: {permission_key}")


class TenantMismatch(DastyarError):
    """Raised whenever code attempts to touch a row whose workspace_id does
    not match the caller's TenantContext — the last line of defense against
    IDOR (section 52) if a service ever forgets to filter a query.
    """

    def __init__(self, expected_workspace_id: str, actual_workspace_id: str | None):
        self.expected_workspace_id = expected_workspace_id
        self.actual_workspace_id = actual_workspace_id
        super().__init__(
            f"tenant mismatch: expected workspace {expected_workspace_id}, got {actual_workspace_id}"
        )


class NotFound(DastyarError):
    pass


class ForceSubscriptionRequired(DastyarError):
    def __init__(self, pending_memberships: list):
        self.pending_memberships = pending_memberships
        super().__init__("mandatory membership not satisfied")


class PlanCapacityReached(DastyarError):
    """Raised by `subscription_service._activate_subscription` when a Plan's
    `max_subscribers` cap is already met by other ACTIVE subscriptions —
    this Subscription is left as-is (still PENDING), not activated.
    """

    def __init__(self, plan_id: str, max_subscribers: int):
        self.plan_id = plan_id
        self.max_subscribers = max_subscribers
        super().__init__(f"plan {plan_id} is at capacity ({max_subscribers})")


class PlanDeletionNotAllowed(DastyarError):
    """Raised by `subscription_service.delete_plan` — either the plan is one
    of the platform's seeded system plans (never meant to be hard-deleted,
    only deactivated), or a Subscription/Payment still references it and a
    hard delete would violate that foreign key / orphan real payment
    history.
    """

    def __init__(self, plan_id: str, reason: str):
        self.plan_id = plan_id
        self.reason = reason
        super().__init__(f"plan {plan_id} cannot be deleted: {reason}")


class ModuleDisabled(DastyarError):
    def __init__(self, module_key: str):
        self.module_key = module_key
        super().__init__(f"module disabled: {module_key}")


class RateLimited(DastyarError):
    """Raised by `services/rate_limit_service.py::enforce` once a caller
    exceeds GlobalSetting `rate_limit_defaults[bucket]` (section 53 —
    anti-spam/anti-flood). `notify` is False for a repeat hit inside the
    same already-notified window, so a caller doing "notify once" (the bot
    middleware, so a flood of messages doesn't also flood the chat with the
    bot's own "slow down" replies) knows to stay silent.
    """

    def __init__(self, bucket: str, *, notify: bool = True):
        self.bucket = bucket
        self.notify = notify
        super().__init__(f"rate limited: {bucket}")


class TwoFactorRequired(DastyarError):
    """Raised when a Platform Admin with a `two_factor_secret` set tries to
    act before completing TOTP verification for the current session
    (section 45).
    """
