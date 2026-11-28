import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, forbidden } from "../common/errors.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  action: z.string().optional(),
});

export function auditRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.get(
    "/",
    mw.authenticate,
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const { limit, action } = querySchema.parse(req.query);
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      const items = await db.auditLog.findMany({
        where: { companyId, ...(action ? { action } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      res.json({ items });
    }),
  );
  return router;
}
