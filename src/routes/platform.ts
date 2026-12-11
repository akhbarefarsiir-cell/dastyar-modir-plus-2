import { Router, type Response } from "express";
import { type AuthenticatedRequest, hasPermission, requirePlatformContext } from "../security.js";
import { db, logAudit } from "../store.js";
import { JobStatus, PaymentStatus, SubscriptionStatus, UserStatus } from "../types.js";

export const platformRouter = Router();

platformRouter.use(requirePlatformContext);

function parseDateParam(raw: unknown): Date | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function inWindow(createdAt: Date, since: Date | null, until: Date | null): boolean {
  if (since && createdAt < since) return false;
  if (until && createdAt > until) return false;
  return true;
}

platformRouter.get("/dashboard", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.platformContext!;
  if (!hasPermission(ctx.permissions, "monitoring.logs")) {
    res.status(403).json({ detail: "missing permission: monitoring.logs" });
    return;
  }

  const since = parseDateParam(req.query.since);
  const until = parseDateParam(req.query.until);
  const nearExpiryCutoff = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  const users = Array.from(db.users.values()).filter((u) => inWindow(u.createdAt, since, until));
  const subscriptions = Array.from(db.subscriptions.values());
  const payments = Array.from(db.payments.values());
  const windowedPayments = payments.filter((p) => inWindow(p.createdAt, since, until));
  const workspaces = Array.from(db.workspaces.values()).filter((w) =>
    inWindow(w.createdAt, since, until)
  );
  const channels = Array.from(db.channels.values());
  const jobs = Array.from(db.publishingJobs.values()).filter((j) =>
    inWindow(j.createdAt, since, until)
  );

  res.json({
    users: {
      total: users.length,
      active: users.filter((u) => u.status === UserStatus.ACTIVE).length,
      inactive: users.filter((u) => u.status === UserStatus.INACTIVE).length,
      suspended: users.filter((u) => u.status === UserStatus.SUSPENDED).length,
      subscribed: subscriptions.filter((s) => s.status === SubscriptionStatus.ACTIVE).length,
    },
    subscriptions: {
      expired: subscriptions.filter((s) => s.status === SubscriptionStatus.EXPIRED).length,
      near_expiry: subscriptions.filter(
        (s) =>
          s.status === SubscriptionStatus.ACTIVE &&
          s.expiresAt !== null &&
          s.expiresAt <= nearExpiryCutoff
      ).length,
    },
    payments: {
      total: windowedPayments.length,
      pending_review: payments.filter((p) => p.status === PaymentStatus.PENDING_REVIEW).length,
    },
    workspaces: {
      total: workspaces.length,
      channels: channels.filter((c) => c.isActive).length,
      destinations: channels.length,
    },
    activity: {
      publications: jobs.filter((j) => j.status === JobStatus.PUBLISHED).length,
      recent_errors: jobs.filter((j) => j.status === JobStatus.FAILED).length,
    },
  });
});

platformRouter.get("/users", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.platformContext!;
  const query = typeof req.query.q === "string" && req.query.q.trim() !== "" ? req.query.q.trim() : null;
  const requiredPerm = query ? "users.search" : "users.view";
  if (!hasPermission(ctx.permissions, requiredPerm)) {
    res.status(403).json({ detail: `missing permission: ${requiredPerm}` });
    return;
  }

  let users = Array.from(db.users.values());
  if (query) {
    const needle = query.toLowerCase();
    users = users.filter(
      (u) =>
        (u.username && u.username.toLowerCase().includes(needle)) ||
        (u.fullName && u.fullName.toLowerCase().includes(needle))
    );
  }

  res.json(
    users.slice(0, 50).map((u) => ({
      id: u.id,
      telegram_user_id: u.telegramUserId,
      username: u.username,
      status: u.status,
    }))
  );
});

const VALID_USER_STATUSES = new Set<string>(Object.values(UserStatus));

platformRouter.post("/users/:user_id/status", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.platformContext!;
  const rawStatus = req.body?.status;
  if (typeof rawStatus !== "string" || !VALID_USER_STATUSES.has(rawStatus)) {
    res.status(422).json({
      detail: `status must be one of: ${Array.from(VALID_USER_STATUSES).join(", ")}`,
    });
    return;
  }

  const nextStatus = rawStatus as UserStatus;
  const requiredPerm = nextStatus === UserStatus.SUSPENDED ? "users.suspend" : "users.activate";
  if (!hasPermission(ctx.permissions, requiredPerm)) {
    res.status(403).json({ detail: `missing permission: ${requiredPerm}` });
    return;
  }

  const user = db.users.get(String(req.params.user_id));
  if (!user) {
    res.status(404).json({ detail: `user ${req.params.user_id} not found` });
    return;
  }

  user.status = nextStatus;
  logAudit({
    scope: "PLATFORM",
    actorId: ctx.platformAdminId,
    action: `user.set_status:${nextStatus}`,
    targetType: "User",
    targetId: user.id,
  });

  res.json({ id: user.id, status: user.status });
});

platformRouter.get("/workspaces/:workspace_id", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.platformContext!;
  if (!hasPermission(ctx.permissions, "workspace.view_any")) {
    res.status(403).json({ detail: "missing permission: workspace.view_any" });
    return;
  }

  const workspaceId = String(req.params.workspace_id);
  const workspace = db.workspaces.get(workspaceId);
  if (!workspace) {
    res.status(404).json({ detail: `workspace ${workspaceId} not found` });
    return;
  }

  const channelCount = Array.from(db.channels.values()).filter(
    (c) => c.workspaceId === workspaceId
  ).length;
  const memberCount = Array.from(db.workspaceMembers.values()).filter(
    (m) => m.workspaceId === workspaceId
  ).length;

  logAudit({
    scope: "PLATFORM",
    actorId: ctx.platformAdminId,
    action: "workspace.view",
    targetType: "Workspace",
    targetId: workspace.id,
  });

  res.json({
    workspace: { id: workspace.id, name: workspace.name, status: workspace.status },
    channel_count: channelCount,
    member_count: memberCount,
  });
});
