export enum UserStatus {
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
  SUSPENDED = "SUSPENDED",
}

export enum WorkspaceStatus {
  ACTIVE = "ACTIVE",
  SUSPENDED = "SUSPENDED",
}

export enum SubscriptionStatus {
  PENDING = "PENDING",
  ACTIVE = "ACTIVE",
  EXPIRED = "EXPIRED",
  CANCELLED = "CANCELLED",
}

export enum PaymentMethod {
  GATEWAY = "GATEWAY",
  CARD_TO_CARD = "CARD_TO_CARD",
  MANUAL_REQUEST = "MANUAL_REQUEST",
}

export enum PaymentStatus {
  PENDING_REVIEW = "PENDING_REVIEW",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
  COMPLETED = "COMPLETED",
}

export enum ScheduleMode {
  IMMEDIATE = "IMMEDIATE",
  SCHEDULED = "SCHEDULED",
  RECURRING = "RECURRING",
  MANUAL_APPROVAL = "MANUAL_APPROVAL",
}

export enum JobStatus {
  PENDING = "PENDING",
  PROCESSING = "PROCESSING",
  PUBLISHED = "PUBLISHED",
  FAILED = "FAILED",
  RETRYING = "RETRYING",
  DEAD = "DEAD",
}

export interface UserRecord {
  id: string;
  telegramUserId: number;
  username: string | null;
  fullName: string | null;
  status: UserStatus;
  createdAt: Date;
}

export interface PlatformAdminRecord {
  id: string;
  userId: string;
  isActive: boolean;
  permissions: Set<string>;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  status: WorkspaceStatus;
  createdAt: Date;
}

export interface WorkspaceMemberRecord {
  id: string;
  workspaceId: string;
  userId: string;
  role: string;
  permissions: Set<string>;
}

export interface ChannelRecord {
  id: string;
  workspaceId: string;
  name: string;
  chatId: string;
  platform: string;
  isActive: boolean;
  createdAt: Date;
}

export interface SubscriptionRecord {
  id: string;
  workspaceId: string;
  status: SubscriptionStatus;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface PaymentRecord {
  id: string;
  workspaceId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  gatewayReference: string | null;
  createdAt: Date;
}

export interface PublishingJobRecord {
  id: string;
  workspaceId: string;
  channelId: string;
  status: JobStatus;
  scheduleMode: ScheduleMode;
  createdAt: Date;
}

export interface QueueJobRecord {
  id: string;
  queueName: string;
  status: JobStatus;
}

export interface AuditLogRecord {
  id: string;
  scope: "PLATFORM" | "WORKSPACE";
  actorId: string;
  workspaceId?: string;
  action: string;
  targetType: string;
  targetId: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
}

export interface PlatformContext {
  platformAdminId: string;
  userId: string;
  telegramUserId: number;
  permissions: Set<string>;
}

export interface TenantContext {
  userId: string;
  telegramUserId: number;
  workspaceId: string;
  permissions: Set<string>;
}
