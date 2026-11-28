import { Router } from "express";
import type { Db } from "../common/db.js";
import { asyncHandler } from "../common/errors.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";

export function analyticsRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate, mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD"));

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const companyId = requireCompanyId(req);
      const [byStatus, reports, vacancies, candidates, evalStatus, perVacancy] = await Promise.all([
        db.interview.groupBy({ by: ["status"], where: { companyId }, _count: { _all: true } }),
        db.interviewReport.aggregate({ where: { companyId }, _avg: { overallScore: true }, _count: { _all: true } }),
        db.vacancy.count({ where: { companyId } }),
        db.companyMembership.count({ where: { companyId, role: "CANDIDATE" } }),
        db.evaluation.groupBy({ by: ["status"], where: { answer: { interviewQuestion: { interview: { companyId } } } }, _count: { _all: true } }),
        db.interview.groupBy({ by: ["vacancyId"], where: { companyId }, _count: { _all: true } }),
      ]);
      const reviewed = await db.interviewReport.count({ where: { companyId, status: "REVIEWED" } });
      res.json({
        interviewsByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
        evaluationsByStatus: Object.fromEntries(evalStatus.map((r) => [r.status, r._count._all])),
        interviewsByVacancy: perVacancy.map((r) => ({ vacancyId: r.vacancyId, count: r._count._all })),
        reports: { total: reports._count._all, reviewed, averageOverallScore: reports._avg.overallScore },
        vacancies,
        candidates,
      });
    }),
  );
  return router;
}
