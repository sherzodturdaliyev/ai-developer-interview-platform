import { Router } from "express";
import type { Interview } from "@prisma/client";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, notFound } from "../common/errors.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import type { AIProviderManager } from "../ai/providers.js";
import { recordAudit } from "../audit/audit.service.js";
import { notify } from "../notifications/notifications.service.js";
import { findReportForViewer } from "../reports/reports.service.js";
import { assignInterview, completeInterview, nextQuestion, startInterview, submitAnswer } from "./interviews.service.js";

const idParam = z.object({ id: z.string().uuid() });
const assignSchema = z.object({
  candidateId: z.string().uuid(),
  templateId: z.string().uuid(),
  vacancyId: z.string().uuid().nullable().optional(),
});
const answerSchema = z.object({
  interviewQuestionId: z.string().uuid(),
  content: z.string().trim().min(1).max(20000),
  format: z.enum(["TEXT", "CODE"]).default("TEXT"),
  language: z.string().trim().min(1).max(40).optional(),
});

export function interviewsRoutes(db: Db, mw: AuthMiddleware, ai: AIProviderManager): Router {
  const router = Router();
  router.use(mw.authenticate);

  const isStaff = (role: string) => role !== "CANDIDATE";

  /** Interview visible to the caller: candidates only their own, staff only their company's. Else 404. */
  async function loadVisible(req: Parameters<typeof requireCompanyId>[0], id: string): Promise<Interview> {
    const auth = req.auth!;
    const where = isStaff(auth.role) ? { id, companyId: requireCompanyId(req) } : { id, candidateId: auth.userId };
    const interview = await db.interview.findFirst({ where });
    if (!interview) throw notFound("Intervyu topilmadi");
    return interview;
  }
  const loadOwn = async (req: Parameters<typeof requireCompanyId>[0], id: string): Promise<Interview> => {
    const interview = await db.interview.findFirst({ where: { id, candidateId: req.auth!.userId } });
    if (!interview) throw notFound("Intervyu topilmadi");
    return interview;
  };

  router.post(
    "/",
    mw.requireRole("ADMIN", "HR_MANAGER"),
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const input = assignSchema.parse(req.body);
      const interview = await assignInterview(db, { companyId, ...input });
      await notify(db, [{ userId: input.candidateId, companyId, type: "interview.assigned", title: "Yangi intervyu tayinlandi", body: "Sizga intervyu tayinlandi. Boshlash uchun panelga kiring." }]);
      await recordAudit(db, { action: "interview.assign", actorId: req.auth!.userId, companyId, entityType: "Interview", entityId: interview.id, metadata: { candidateId: input.candidateId }, ip: req.ip });
      res.status(201).json({ interview });
    }),
  );

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const auth = req.auth!;
      const where = isStaff(auth.role) ? { companyId: requireCompanyId(req) } : { candidateId: auth.userId };
      const items = await db.interview.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: { vacancy: { select: { id: true, title: true } }, candidate: { select: { id: true, fullName: true } }, report: { select: { id: true, status: true } } },
      });
      // Candidates must not see report ids or scores before review.
      res.json({ items: isStaff(auth.role) ? items : items.map(({ report: _r, ...rest }) => rest) });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const interview = await loadVisible(req, id);
      if (!isStaff(req.auth!.role)) {
        // Candidate view: own prompts and answers only. No rubrics, scores or provider details.
        const questions = await db.interviewQuestion.findMany({
          where: { interviewId: id },
          orderBy: { position: "asc" },
          select: { id: true, position: true, prompt: true, difficulty: true, answer: { select: { id: true, content: true, format: true, language: true, submittedAt: true } } },
        });
        res.json({ interview, questions });
        return;
      }
      const questions = await db.interviewQuestion.findMany({
        where: { interviewId: id },
        orderBy: { position: "asc" },
        include: { answer: { include: { evaluations: { orderBy: { createdAt: "desc" } } } } },
      });
      const sections = await db.interviewSection.findMany({ where: { interviewId: id }, orderBy: { position: "asc" } });
      res.json({ interview, sections, questions });
    }),
  );

  router.post(
    "/:id/start",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const interview = await startInterview(db, await loadOwn(req, id));
      await recordAudit(db, { action: "interview.start", actorId: req.auth!.userId, companyId: interview.companyId, entityType: "Interview", entityId: id, ip: req.ip });
      res.json({ interview });
    }),
  );

  router.post(
    "/:id/questions/next",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const interview = await loadOwn(req, id);
      // Fixed question bank is used only when the caller explicitly asks for it. It is never AI output.
      const useBank = req.query.source === "bank";
      res.json(await nextQuestion(db, ai, interview, useBank));
    }),
  );

  router.post(
    "/:id/answers",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const interview = await loadOwn(req, id);
      const result = await submitAnswer(db, ai, interview, answerSchema.parse(req.body));
      res.status(201).json(result);
    }),
  );

  router.post(
    "/:id/complete",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const interview = await loadOwn(req, id);
      await completeInterview(db, ai, interview);
      await recordAudit(db, { action: "interview.complete", actorId: req.auth!.userId, companyId: interview.companyId, entityType: "Interview", entityId: id, ip: req.ip });
      res.json({ status: "COMPLETED" });
    }),
  );

  router.get(
    "/:id/report",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      res.json({ report: await findReportForViewer(db, req.auth!, { interviewId: id }) });
    }),
  );

  return router;
}
