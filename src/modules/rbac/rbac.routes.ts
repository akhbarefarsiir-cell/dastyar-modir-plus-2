/**
 * @file src/modules/rbac/rbac.routes.ts
 * @summary مسیرهای API مدیریت اعضای تیم و دسترسی‌ها (`rbacModule`).
 * @description
 * ماتریس دسترسی نقش‌ها و عملیات فهرست، دعوت/ویرایش و لغو عضویت اعضای فضای کاری
 * را زیر مسیر `/api/modules/rbac` ارائه می‌دهد.
 */
import { Router, type Response } from "express";
import type { PlatformModule } from "../../core/types.js";
import { requireFirebaseAuth, type FirebaseAuthRequest } from "../../firebaseAuth.js";
import {
  ROLE_PERMISSIONS,
  listWorkspaceMembers,
  revokeWorkspaceMember,
  upsertWorkspaceMember,
  type WorkspaceMemberRole,
} from "./rbac.service.js";

function createRouter() {
  const router = Router();

  router.get("/roles", requireFirebaseAuth, (_req: FirebaseAuthRequest, res: Response) => {
    res.json({ ok: true, roles: ROLE_PERMISSIONS });
  });

  router.get("/members", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = String(req.query.workspaceId || "").trim();
    if (!workspaceId) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری الزامی است." });
      return;
    }
    res.json({
      ok: true,
      members: listWorkspaceMembers(workspaceId, user.uid, user.isAdmin),
    });
  });

  router.post("/members", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = String(req.body?.workspaceId || "").trim();
    const email = String(req.body?.email || "").trim();
    const displayName = String(req.body?.displayName || "").trim();
    const role = String(req.body?.role || "EDITOR").toUpperCase() as WorkspaceMemberRole;
    const telegramUserId = String(req.body?.telegramUserId || "").trim();

    if (!workspaceId || !email) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری و ایمیل الزامی است." });
      return;
    }
    const result = upsertWorkspaceMember({
      workspaceId,
      ownerUid: user.uid,
      email,
      displayName,
      role,
      telegramUserId,
    });
    res.status(result.ok ? 201 : 400).json(result);
  });

  router.delete("/members/:memberId", requireFirebaseAuth, (req: FirebaseAuthRequest, res: Response) => {
    const user = req.firebaseUser!;
    const workspaceId = String(req.query.workspaceId || req.body?.workspaceId || "").trim();
    if (!workspaceId) {
      res.status(400).json({ ok: false, error: "شناسه فضای کاری الزامی است." });
      return;
    }
    const result = revokeWorkspaceMember(
      workspaceId,
      String(req.params.memberId),
      user.uid,
      user.isAdmin
    );
    res.status(result.ok ? 200 : 404).json(result);
  });

  return router;
}

export const rbacModule: PlatformModule = {
  id: "rbac",
  label: "تیم و سطح دسترسی (RBAC)",
  description: "مدیریت اعضای فضای کاری با نقش‌های مالک، ادمین، ویرایشگر و ناظر.",
  basePath: "/api/modules/rbac",
  createRouter,
  health: () => ({ id: "rbac", label: "Workspace RBAC", status: "ok", detail: "فعال" }),
};
