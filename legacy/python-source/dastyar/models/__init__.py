"""Import every model module so `Base.metadata` is complete for Alembic
autogenerate and so `dastyar.models.X` is a stable import path for the rest
of the codebase.
"""

from dastyar.models.audit import ErrorLog, PlatformAuditLog, WorkspaceAuditLog
from dastyar.models.content import Content, FormattingRule, GeneratedContentFile, PublishingJob, Template
from dastyar.models.force_subscription import MandatoryMembership, MembershipVerification
from dastyar.models.module import Feature, GlobalSetting, Module, WorkspaceModule
from dastyar.models.platform import PlatformAdmin, User, Workspace
from dastyar.models.queue import QueueJobRecord
from dastyar.models.rbac import Permission, Role, RolePermission
from dastyar.models.subscription import Payment, Plan, Subscription
from dastyar.models.telegram_bale import BaleDestination
from dastyar.models.telegram_eitaa import EitaaDestination
from dastyar.models.telegram_igap import IgapDestination
from dastyar.models.telegram_rubika import RubikaDestination
from dastyar.models.telegram_soroush import SoroushDestination
from dastyar.models.transfer import ChannelTransferLink, TransferConnection
from dastyar.models.workspace import Channel, MonitoringGroup, WorkspaceMember, WorkspaceSetting

__all__ = [
    "ChannelTransferLink",
    "TransferConnection",
    "ErrorLog",
    "PlatformAuditLog",
    "WorkspaceAuditLog",
    "Content",
    "FormattingRule",
    "GeneratedContentFile",
    "PublishingJob",
    "Template",
    "MandatoryMembership",
    "MembershipVerification",
    "Feature",
    "GlobalSetting",
    "Module",
    "WorkspaceModule",
    "PlatformAdmin",
    "User",
    "Workspace",
    "QueueJobRecord",
    "Permission",
    "Role",
    "RolePermission",
    "Payment",
    "Plan",
    "Subscription",
    "RubikaDestination",
    "BaleDestination",
    "EitaaDestination",
    "SoroushDestination",
    "IgapDestination",
    "Channel",
    "MonitoringGroup",
    "WorkspaceMember",
    "WorkspaceSetting",
]
