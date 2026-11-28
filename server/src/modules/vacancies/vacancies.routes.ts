import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, notFound } from "../common/errors.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";

const idParam = z.object({ id: z.string().uuid() });
const levelSchema = z.enum(["JUNIOR", "MIDDLE", "SENIOR"]);
const techs = z.array(z.string().trim().min(1).max(60)).max(30);

const createSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional(),
  level: levelSchema.default("MIDDLE"),
  requiredTechnologies: techs.default([]),
  status: z.enum(["DRAFT", "OPEN", "CLOSED"]).default("OPEN"),
});
const updateSchema = createSchema.partial();

export function vacanciesRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate, mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD"));

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const items = await db.vacancy.findMany({ where: { companyId: requireCompanyId(req) }, orderBy: { createdAt: "desc" } });
      res.json({ items });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const vacancy = await db.vacancy.findFirst({ where: { id, companyId: requireCompanyId(req) } });
      if (!vacancy) throw notFound("Vakansiya topilmadi");
      res.json({ vacancy });
    }),
  );

  router.post(
    "/",
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const input = createSchema.parse(req.body);
      const vacancy = await db.vacancy.create({ data: { ...input, companyId, createdById: req.auth!.userId } });
      await recordAudit(db, { action: "vacancy.create", actorId: req.auth!.userId, companyId, entityType: "Vacancy", entityId: vacancy.id, ip: req.ip });
      res.status(201).json({ vacancy });
    }),
  );

  router.patch(
    "/:id",
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const { id } = idParam.parse(req.params);
      const input = updateSchema.parse(req.body);
      const found = await db.vacancy.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!found) throw notFound("Vakansiya topilmadi");
      const vacancy = await db.vacancy.update({ where: { id }, data: input });
      await recordAudit(db, { action: "vacancy.update", actorId: req.auth!.userId, companyId, entityType: "Vacancy", entityId: id, ip: req.ip });
      res.json({ vacancy });
    }),
  );

  router.delete(
    "/:id",
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const { id } = idParam.parse(req.params);
      const found = await db.vacancy.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!found) throw notFound("Vakansiya topilmadi");
      await db.vacancy.delete({ where: { id } });
      await recordAudit(db, { action: "vacancy.delete", actorId: req.auth!.userId, companyId, entityType: "Vacancy", entityId: id, ip: req.ip });
      res.status(204).end();
    }),
  );

  return router;
}
