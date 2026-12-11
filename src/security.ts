import type { NextFunction, Request, Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { settings } from "./config.js";
import { db } from "./store.js";
import type { PlatformContext, TenantContext } from "./types.js";

export interface AuthenticatedRequest extends Request {
  platformContext?: PlatformContext;
  tenantContext?: TenantContext;
}

interface DastyarTokenPayload extends JwtPayload {
  sub?: string;
  scope?: string;
  workspace_id?: string;
}

export function createPlatformApiToken(platformAdminId: string): string {
  return jwt.sign(
    { sub: platformAdminId, scope: "platform" },
    settings.secretKey,
    {
      algorithm: settings.apiJwtAlgorithm,
      expiresIn: `${settings.apiJwtExpireMinutes}m`,
    }
  );
}

export function createWorkspaceApiToken(userId: string, workspaceId: string): string {
  return jwt.sign(
    { sub: userId, workspace_id: workspaceId, scope: "workspace" },
    settings.secretKey,
    {
      algorithm: settings.apiJwtAlgorithm,
      expiresIn: `${settings.apiJwtExpireMinutes}m`,
    }
  );
}

export function decodeToken(token: string): DastyarTokenPayload | null {
  try {
    const decoded = jwt.verify(token, settings.secretKey, {
      algorithms: [settings.apiJwtAlgorithm],
    });
    return typeof decoded === "string" ? null : (decoded as DastyarTokenPayload);
  } catch {
    return null;
  }
}

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue || !headerValue.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  return headerValue.slice(7).trim();
}

export function hasPermission(permissions: Set<string>, required: string): boolean {
  return permissions.has("*") || permissions.has(required);
}

export function requirePlatformContext(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req.header("authorization"));
  if (!token) {
    res.status(401).json({ detail: "missing bearer token" });
    return;
  }

  const payload = decodeToken(token);
  if (!payload || payload.scope !== "platform" || !payload.sub) {
    res.status(401).json({ detail: "invalid token" });
    return;
  }

  const admin = db.platformAdmins.get(payload.sub);
  if (!admin || !admin.isActive) {
    res.status(401).json({ detail: "platform admin not found or inactive" });
    return;
  }

  const user = db.users.get(admin.userId);
  if (!user) {
    res.status(401).json({ detail: "user not found" });
    return;
  }

  req.platformContext = {
    platformAdminId: admin.id,
    userId: user.id,
    telegramUserId: user.telegramUserId,
    permissions: admin.permissions,
  };
  next();
}

export function requireWorkspaceContext(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req.header("authorization"));
  if (!token) {
    res.status(401).json({ detail: "missing bearer token" });
    return;
  }

  const payload = decodeToken(token);
  if (!payload || payload.scope !== "workspace" || !payload.sub || !payload.workspace_id) {
    res.status(401).json({ detail: "invalid token" });
    return;
  }

  const user = db.users.get(payload.sub);
  if (!user) {
    res.status(401).json({ detail: "user not found" });
    return;
  }

  const membership = Array.from(db.workspaceMembers.values()).find(
    (m) => m.userId === user.id && m.workspaceId === payload.workspace_id
  );
  if (!membership) {
    res.status(403).json({ detail: "workspace access denied" });
    return;
  }

  req.tenantContext = {
    userId: user.id,
    telegramUserId: user.telegramUserId,
    workspaceId: payload.workspace_id,
    permissions: membership.permissions,
  };
  next();
}
