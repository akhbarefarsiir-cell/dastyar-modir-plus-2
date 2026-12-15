import enum


class UserStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    SUSPENDED = "SUSPENDED"


class UserLanguage(str, enum.Enum):
    FA = "fa"
    AR = "ar"
    EN = "en"


class WorkspaceStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"


class RoleScope(str, enum.Enum):
    PLATFORM = "PLATFORM"
    WORKSPACE = "WORKSPACE"


class SubscriptionStatus(str, enum.Enum):
    PENDING = "PENDING"
    ACTIVE = "ACTIVE"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"


class PaymentMethod(str, enum.Enum):
    GATEWAY = "GATEWAY"
    CARD_TO_CARD = "CARD_TO_CARD"
    MANUAL_REQUEST = "MANUAL_REQUEST"


class PaymentStatus(str, enum.Enum):
    PENDING_REVIEW = "PENDING_REVIEW"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    COMPLETED = "COMPLETED"


class MembershipKind(str, enum.Enum):
    CHANNEL = "CHANNEL"
    GROUP = "GROUP"


class MembershipVerificationStatus(str, enum.Enum):
    PENDING = "PENDING"
    VERIFIED = "VERIFIED"
    NOT_JOINED = "NOT_JOINED"
    LEFT = "LEFT"
    RECHECK_REQUIRED = "RECHECK_REQUIRED"


class ContentType(str, enum.Enum):
    TEXT = "TEXT"
    PHOTO = "PHOTO"
    VIDEO = "VIDEO"
    FILE = "FILE"
    VOICE = "VOICE"
    ALBUM = "ALBUM"
    EXCLUSIVE = "EXCLUSIVE"
    STORY_SINGLE = "STORY_SINGLE"
    STORY_FIVE = "STORY_FIVE"
    STORY_MULTISLIDE = "STORY_MULTISLIDE"
    VIDEO_COVER = "VIDEO_COVER"


class ContentStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    APPROVED = "APPROVED"


class ScheduleMode(str, enum.Enum):
    IMMEDIATE = "IMMEDIATE"
    SCHEDULED = "SCHEDULED"
    RECURRING = "RECURRING"
    MANUAL_APPROVAL = "MANUAL_APPROVAL"


class JobStatus(str, enum.Enum):
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"
    RETRYING = "RETRYING"
    DEAD = "DEAD"


class FormattingRuleKind(str, enum.Enum):
    CAPTION_LINE_REMOVAL = "CAPTION_LINE_REMOVAL"
    SIGNATURE_FOOTER_REMOVAL = "SIGNATURE_FOOTER_REMOVAL"
    REGEX_LINE_REMOVAL = "REGEX_LINE_REMOVAL"
    MEDIA_SOURCE_LINE = "MEDIA_SOURCE_LINE"
    TITLE_PHRASE_STRIP = "TITLE_PHRASE_STRIP"
    CONTINUATION_LINK_REMOVAL = "CONTINUATION_LINK_REMOVAL"
    TITLE_EMOJI_RULE = "TITLE_EMOJI_RULE"


class AuditScope(str, enum.Enum):
    PLATFORM = "PLATFORM"
    WORKSPACE = "WORKSPACE"
