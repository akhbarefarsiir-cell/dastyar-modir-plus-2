import crypto from "node:crypto";
import { settings } from "./config.js";
import { readNamespace, writeNamespace } from "./core/persistence.js";
import {
  AuditLogRecord,
  ChannelRecord,
  PaymentRecord,
  PlatformAdminRecord,
  PublishingJobRecord,
  QueueJobRecord,
  SubscriptionRecord,
  UserRecord,
  UserStatus,
  WorkspaceMemberRecord,
  WorkspaceRecord,
} from "./types.js";

// MOCKED — in-memory store replacing PostgreSQL/SQLAlchemy (data resets when container sleeps)
export const db = {
  users: new Map<string, UserRecord>(),
  platformAdmins: new Map<string, PlatformAdminRecord>(),
  workspaces: new Map<string, WorkspaceRecord>(),
  workspaceMembers: new Map<string, WorkspaceMemberRecord>(),
  channels: new Map<string, ChannelRecord>(),
  subscriptions: new Map<string, SubscriptionRecord>(),
  payments: new Map<string, PaymentRecord>(),
  publishingJobs: new Map<string, PublishingJobRecord>(),
  queueJobs: new Map<string, QueueJobRecord>(),
  auditLogs: [] as AuditLogRecord[],
};

// MOCKED — in-memory Redis client replacing redis/arq (data resets when container sleeps)
const kvStore = new Map<string, string>();
export const redis = {
  ping: async (): Promise<string> => "PONG",
  get: async (key: string): Promise<string | null> => kvStore.get(key) ?? null,
  set: async (key: string, value: string): Promise<string> => {
    kvStore.set(key, value);
    return "OK";
  },
  del: async (key: string): Promise<boolean> => kvStore.delete(key),
  incr: async (key: string): Promise<number> => {
    const next = Number.parseInt(kvStore.get(key) || "0", 10) + 1;
    kvStore.set(key, String(next));
    return next;
  },
};

export const ALL_PLATFORM_PERMISSIONS = [
  "monitoring.logs",
  "users.view",
  "users.search",
  "users.suspend",
  "users.activate",
  "workspace.view_any",
];

const AUDIT_NAMESPACE = "core_audit_logs";

export function logAudit(entry: Omit<AuditLogRecord, "id" | "createdAt">): AuditLogRecord {
  const record: AuditLogRecord = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date(),
  };
  db.auditLogs.push(record);
  if (db.auditLogs.length > 500) {
    db.auditLogs.splice(0, db.auditLogs.length - 500);
  }
  writeNamespace(
    AUDIT_NAMESPACE,
    db.auditLogs.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() }))
  );
  return record;
}

export function bootstrapStore(): void {
  const savedAudit = readNamespace<Array<Omit<AuditLogRecord, "createdAt"> & { createdAt: string }>>(
    AUDIT_NAMESPACE,
    []
  );
  if (db.auditLogs.length === 0 && savedAudit.length > 0) {
    for (const item of savedAudit) {
      db.auditLogs.push({ ...item, createdAt: new Date(item.createdAt) });
    }
  }

  const superAdminTgId = settings.bootstrapSuperAdminTelegramId;
  if (superAdminTgId === null) return;

  const existingUser = Array.from(db.users.values()).find(
    (u) => u.telegramUserId === superAdminTgId
  );
  const user: UserRecord = existingUser ?? {
    id: crypto.randomUUID(),
    telegramUserId: superAdminTgId,
    username: "super_admin",
    fullName: "Super Admin",
    status: UserStatus.ACTIVE,
    createdAt: new Date(),
  };
  db.users.set(user.id, user);

  const existingAdmin = Array.from(db.platformAdmins.values()).find((a) => a.userId === user.id);
  if (!existingAdmin) {
    const admin: PlatformAdminRecord = {
      id: crypto.randomUUID(),
      userId: user.id,
      isActive: true,
      permissions: new Set(ALL_PLATFORM_PERMISSIONS),
    };
    db.platformAdmins.set(admin.id, admin);
  }
}
