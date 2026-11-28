import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, notFound } from "../common/errors.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";

// Notifications are personal: every query is limited to the caller's own user id.
export function notificationsRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const unreadOnly = req.query.unread === "true";
      const items = await db.notification.findMany({
        where: { userId: req.auth!.userId, ...(unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const unread = await db.notification.count({ where: { userId: req.auth!.userId, readAt: null } });
      res.json({ items, unread });
    }),
  );

  router.post(
    "/read-all",
    asyncHandler(async (req, res) => {
      const r = await db.notification.updateMany({ where: { userId: req.auth!.userId, readAt: null }, data: { readAt: new Date() } });
      res.json({ updated: r.count });
    }),
  );

  router.post(
    "/:id/read",
    asyncHandler(async (req, res) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
      const r = await db.notification.updateMany({ where: { id, userId: req.auth!.userId }, data: { readAt: new Date() } });
      if (r.count === 0) throw notFound("Bildirishnoma topilmadi");
      res.json({ ok: true });
    }),
  );
  return router;
}
