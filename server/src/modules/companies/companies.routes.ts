import { Router } from "express";
import type { Db } from "../common/db.js";
import { asyncHandler, forbidden, notFound } from "../common/errors.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";

export function companiesRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate);

  router.get(
    "/me",
    asyncHandler(async (req, res) => {
      const companyId = req.auth!.companyId;
      if (!companyId) throw notFound("Kompaniya topilmadi");
      const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, slug: true, dataRetentionDays: true } });
      if (!company) throw notFound("Kompaniya topilmadi");
      res.json({ company });
    }),
  );

  return router;
}

export function membershipsRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.get(
    "/",
    mw.authenticate,
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      const items = await db.companyMembership.findMany({
        where: { companyId },
        select: { id: true, role: true, createdAt: true, user: { select: { id: true, email: true, fullName: true } } },
        orderBy: { createdAt: "asc" },
      });
      res.json({ items });
    }),
  );
  return router;
}
