/**
 * @file src/modules/rbac/rbac.service.ts
 * @summary سرویس مدیریت اعضای تیم و نقش‌های دسترسی (RBAC) در هر فضای کاری.
 * @description
 * نقش‌های مالک (OWNER)، ادمین (ADMIN)، ویرایشگر (EDITOR) و ناظر (VIEWER) را تعریف
 * کرده و عملیات افزودن، ویرایش و لغو دسترسی اعضا را با تفکیک مالک فضای کاری انجام می‌دهد.
 */
import crypto from "node:crypto";
import { readNamespace, writeNamespace } from "../../core/persistence.js";

export type WorkspaceMemberRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";

export const ROLE_PERMISSIONS: Record<WorkspaceMemberRole, string[]> = {
  OWNER: ["*"],
  ADMIN: [
    "channels.manage",
    "routing.manage",
    "posts.publish",
    "posts.edit",
    "reports.view",
    "team.manage",
    "transfer.manage",
  ],
  EDITOR: ["posts.publish", "posts.edit", "reports.view", "content.tools"],
  VIEWER: ["reports.view"],
};

export interface WorkspaceTeamMember {
  id: string;
  workspaceId: string;
  ownerUid: string;
  email: string;
  displayName: string;
  role: WorkspaceMemberRole;
  telegramUserId: string;
  status: "ACTIVE" | "INVITED" | "REVOKED";
  createdAt: string;
  updatedAt: string;
}

const NAMESPACE = "workspace_rbac_members";

function getAllMembers(): WorkspaceTeamMember[] {
  return readNamespace<WorkspaceTeamMember[]>(NAMESPACE, []);
}

function saveAllMembers(members: WorkspaceTeamMember[]): void {
  writeNamespace(NAMESPACE, members.slice(0, 500));
}

export function listWorkspaceMembers(workspaceId: string, ownerUid: string, isAdmin: boolean): WorkspaceTeamMember[] {
  return getAllMembers().filter(
    (m) => m.workspaceId === workspaceId && (isAdmin || m.ownerUid === ownerUid)
  );
}

export function upsertWorkspaceMember(input: {
  workspaceId: string;
  ownerUid: string;
  email: string;
  displayName: string;
  role: WorkspaceMemberRole;
  telegramUserId?: string;
}): { ok: boolean; member?: WorkspaceTeamMember; error?: string } {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "نشانی ایمیل عضو نامعتبر است." };
  }
  const role: WorkspaceMemberRole = ["OWNER", "ADMIN", "EDITOR", "VIEWER"].includes(input.role)
    ? input.role
    : "EDITOR";

  const members = getAllMembers();
  const existing = members.find(
    (m) =>
      m.workspaceId === input.workspaceId &&
      m.ownerUid === input.ownerUid &&
      m.email === email
  );
  const now = new Date().toISOString();

  if (existing) {
    existing.displayName = (input.displayName || existing.displayName).trim().slice(0, 80);
    existing.role = role;
    existing.telegramUserId = (input.telegramUserId || existing.telegramUserId || "").replace(/\D/g, "").slice(0, 20);
    existing.status = "ACTIVE";
    existing.updatedAt = now;
    saveAllMembers(members);
    return { ok: true, member: existing };
  }

  const member: WorkspaceTeamMember = {
    id: `mbr_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    workspaceId: input.workspaceId,
    ownerUid: input.ownerUid,
    email,
    displayName: (input.displayName || email.split("@")[0]).trim().slice(0, 80),
    role,
    telegramUserId: (input.telegramUserId || "").replace(/\D/g, "").slice(0, 20),
    status: "INVITED",
    createdAt: now,
    updatedAt: now,
  };
  members.unshift(member);
  saveAllMembers(members);
  return { ok: true, member };
}

export function revokeWorkspaceMember(
  workspaceId: string,
  memberId: string,
  actorUid: string,
  isAdmin: boolean
): { ok: boolean; error?: string } {
  const members = getAllMembers();
  const target = members.find(
    (m) => m.id === memberId && m.workspaceId === workspaceId && (isAdmin || m.ownerUid === actorUid)
  );
  if (!target) {
    return { ok: false, error: "عضو موردنظر یافت نشد یا اجازه تغییر ندارید." };
  }
  target.status = "REVOKED";
  target.updatedAt = new Date().toISOString();
  saveAllMembers(members);
  return { ok: true };
}
