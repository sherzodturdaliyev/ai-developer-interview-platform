import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, notFound } from "../common/errors.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";

const idParam = z.object({ id: z.string().uuid() });

const sectionSchema = z.object({
  type: z.enum(["PROGRAMMING", "ALGORITHMS", "DATABASE"]),
  topics: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
  questionCount: z.number().int().min(1).max(30).default(3),
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  vacancyId: z.string().uuid().nullable().optional(),
  level: z.enum(["JUNIOR", "MIDDLE", "SENIOR"]).default("MIDDLE"),
  durationMinutes: z.number().int().min(5).max(240).default(45),
  maxQuestions: z.number().int().min(1).max(50).default(10),
  sections: z.array(sectionSchema).min(1).max(6),
});
const updateSchema = createSchema.partial();

export type TemplateSection = z.infer<typeof sectionSchema>;
export const templateSectionsSchema = z.array(sectionSchema);

export function templatesRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate, mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD"));

  async function assertVacancy(companyId: string, vacancyId?: string | null) {
    if (!vacancyId) return;
    const v = await db.vacancy.findFirst({ where: { id: vacancyId, companyId }, select: { id: true } });
    if (!v) throw notFound("Vakansiya topilmadi");
  }

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const items = await db.interviewTemplate.findMany({ where: { companyId: requireCompanyId(req) }, orderBy: { createdAt: "desc" } });
      res.json({ items });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const template = await db.interviewTemplate.findFirst({ where: { id, companyId: requireCompanyId(req) } });
      if (!template) throw notFound("Shablon topilmadi");
      res.json({ template });
    }),
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const input = createSchema.parse(req.body);
      await assertVacancy(companyId, input.vacancyId);
      const template = await db.interviewTemplate.create({ data: { ...input, companyId, createdById: req.auth!.userId } });
      await recordAudit(db, { action: "template.create", actorId: req.auth!.userId, companyId, entityType: "InterviewTemplate", entityId: template.id, ip: req.ip });
      res.status(201).json({ template });
    }),
  );

  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const { id } = idParam.parse(req.params);
      const input = updateSchema.parse(req.body);
      const found = await db.interviewTemplate.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!found) throw notFound("Shablon topilmadi");
      await assertVacancy(companyId, input.vacancyId);
      const template = await db.interviewTemplate.update({ where: { id }, data: input });
      await recordAudit(db, { action: "template.update", actorId: req.auth!.userId, companyId, entityType: "InterviewTemplate", entityId: id, ip: req.ip });
      res.json({ template });
    }),
  );

  router.delete(
    "/:id",
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const { id } = idParam.parse(req.params);
      const found = await db.interviewTemplate.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!found) throw notFound("Shablon topilmadi");
      await db.interviewTemplate.delete({ where: { id } });
      await recordAudit(db, { action: "template.delete", actorId: req.auth!.userId, companyId, entityType: "InterviewTemplate", entityId: id, ip: req.ip });
      res.status(204).end();
    }),
  );

  return router;
}
