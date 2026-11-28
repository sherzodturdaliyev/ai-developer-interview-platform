import { Router } from "express";
import type { Db } from "../common/db.js";
import { z } from "zod";
import { asyncHandler, badRequest, forbidden, notFound } from "../common/errors.js";
import { recordAudit } from "../audit/audit.service.js";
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

  const idParam = z.object({ id: z.string().uuid() });

  // Administrators manage roles of members of their own company.
  router.patch(
    "/:id",
    mw.authenticate,
    mw.requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      const { id } = idParam.parse(req.params);
      const { role } = z.object({ role: z.enum(["CANDIDATE", "HR_MANAGER", "TECH_LEAD", "ADMIN"]) }).parse(req.body);
      const membership = await db.companyMembership.findFirst({ where: { id, companyId } });
      if (!membership) throw notFound("A'zolik topilmadi");
      if (membership.userId === req.auth!.userId) throw badRequest("O'z rolingizni o'zgartirib bo'lmaydi");
      await db.$transaction([
        db.companyMembership.update({ where: { id }, data: { role } }),
        db.user.update({ where: { id: membership.userId }, data: { role } }),
      ]);
      await recordAudit(db, { action: "membership.role_change", actorId: req.auth!.userId, companyId, entityType: "CompanyMembership", entityId: id, metadata: { from: membership.role, to: role }, ip: req.ip });
      res.json({ id, role });
    }),
  );

  router.delete(
    "/:id",
    mw.authenticate,
    mw.requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      const { id } = idParam.parse(req.params);
      const membership = await db.companyMembership.findFirst({ where: { id, companyId } });
      if (!membership) throw notFound("A'zolik topilmadi");
      if (membership.userId === req.auth!.userId) throw badRequest("O'zingizni o'chirib bo'lmaydi");
      await db.companyMembership.delete({ where: { id } });
      await recordAudit(db, { action: "membership.remove", actorId: req.auth!.userId, companyId, entityType: "CompanyMembership", entityId: id, ip: req.ip });
      res.status(204).end();
    }),
  );
  return router;
}
