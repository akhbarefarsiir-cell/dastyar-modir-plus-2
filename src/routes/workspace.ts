import crypto from "node:crypto";
import { Router, type Response } from "express";
import { type AuthenticatedRequest, hasPermission, requireWorkspaceContext } from "../security.js";
import { db, logAudit } from "../store.js";
import type { ChannelRecord } from "../types.js";

export const workspaceRouter = Router();

// Every route is strictly scoped to ctx.workspaceId from the verified JWT (IDOR defense).
workspaceRouter.use(requireWorkspaceContext);

workspaceRouter.get("/channels", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.tenantContext!;
  const channels = Array.from(db.channels.values()).filter(
    (c) => c.workspaceId === ctx.workspaceId
  );
  res.json(
    channels.map((c) => ({
      id: c.id,
      name: c.name,
      chat_id: c.chatId,
      is_active: c.isActive,
    }))
  );
});

workspaceRouter.post("/channels", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.tenantContext!;
  if (!hasPermission(ctx.permissions, "workspace.channels")) {
    res.status(403).json({ detail: "missing permission: workspace.channels" });
    return;
  }

  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const chatId = typeof req.body?.chat_id === "string" ? req.body.chat_id.trim() : "";
  if (!name || !chatId) {
    res.status(422).json({ detail: "name and chat_id are required non-empty strings" });
    return;
  }

  const channel: ChannelRecord = {
    id: crypto.randomUUID(),
    workspaceId: ctx.workspaceId,
    name,
    chatId,
    platform: "TELEGRAM",
    isActive: true,
    createdAt: new Date(),
  };
  db.channels.set(channel.id, channel);

  logAudit({
    scope: "WORKSPACE",
    actorId: ctx.userId,
    workspaceId: ctx.workspaceId,
    action: "channel.create",
    targetType: "Channel",
    targetId: channel.id,
    meta: { chat_id: chatId },
  });

  res.status(201).json({ id: channel.id, name: channel.name });
});

workspaceRouter.get("/publishing-jobs", (req: AuthenticatedRequest, res: Response) => {
  const ctx = req.tenantContext!;
  const jobs = Array.from(db.publishingJobs.values()).filter(
    (j) => j.workspaceId === ctx.workspaceId
  );
  res.json(
    jobs.map((j) => ({
      id: j.id,
      status: j.status,
      schedule_mode: j.scheduleMode,
    }))
  );
});
