import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, notFound } from "../common/errors.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import type { AIProviderManager } from "../ai/providers.js";
import { recordAudit } from "../audit/audit.service.js";
import { rebuildReportIfExists } from "../reports/reports.service.js";
import { runEvaluation } from "./evaluations.service.js";

const RETRYABLE = ["PENDING", "FAILED", "REQUIRES_REVIEW"] as const;
const idParam = z.object({ id: z.string().uuid() });

export function evaluationsRoutes(db: Db, mw: AuthMiddleware, ai: AIProviderManager): Router {
  const router = Router();
  // Mounted at the API root: guard per route so other routers are not affected.
  const staff = [mw.authenticate, mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD")];

  // Retry one evaluation.
  router.post(
    "/evaluations/:id/retry",
    ...staff,
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const { id } = idParam.parse(req.params);
      const ev = await db.evaluation.findFirst({
        where: { id, status: { in: [...RETRYABLE] }, answer: { interviewQuestion: { interview: { companyId } } } },
        include: { answer: { include: { interviewQuestion: { select: { interviewId: true } } } } },
      });
      if (!ev) throw notFound("Baholash topilmadi yoki qayta urinish shart emas");
      const result = await runEvaluation(db, ai, ev.id);
      await rebuildReportIfExists(db, ai, ev.answer.interviewQuestion.interviewId);
      await recordAudit(db, { action: "evaluation.retry", actorId: req.auth!.userId, companyId, entityType: "Evaluation", entityId: id, metadata: { status: result.status }, ip: req.ip });
      res.json({ id, status: result.status });
    }),
  );

  // Retry every unfinished evaluation of one interview.
  router.post(
    "/interviews/:id/evaluations/retry",
    ...staff,
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const { id } = idParam.parse(req.params);
      const interview = await db.interview.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!interview) throw notFound("Intervyu topilmadi");
      const evals = await db.evaluation.findMany({
        where: { status: { in: [...RETRYABLE] }, answer: { interviewQuestion: { interviewId: id } } },
        select: { id: true },
        orderBy: { createdAt: "asc" },
      });
      const results: { id: string; status: string }[] = [];
      for (const e of evals) results.push({ id: e.id, status: (await runEvaluation(db, ai, e.id)).status });
      await rebuildReportIfExists(db, ai, id);
      await recordAudit(db, { action: "evaluation.retry_all", actorId: req.auth!.userId, companyId, entityType: "Interview", entityId: id, metadata: { count: results.length }, ip: req.ip });
      res.json({ items: results });
    }),
  );
  return router;
}
