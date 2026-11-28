import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler } from "../common/errors.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";
import { renderReportPdf } from "./pdf.js";
import { proctoringSummary } from "../proctoring/proctoring.service.js";
import { findReportForViewer } from "./reports.service.js";

const idParam = z.object({ id: z.string().uuid() });

export function reportsRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate);

  router.get(
    "/",
    mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD"),
    asyncHandler(async (req, res) => {
      const items = await db.interviewReport.findMany({
        where: { companyId: requireCompanyId(req) },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, interviewId: true, status: true, overallScore: true, createdAt: true,
          interview: { select: { candidate: { select: { id: true, fullName: true } }, vacancy: { select: { title: true } } } },
        },
      });
      res.json({ items });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const report = await findReportForViewer(db, req.auth!, { id });
      // AI proctoring flags are reviewer evidence. Candidates never receive them.
      const proctoring = req.auth!.role === "CANDIDATE" ? undefined : await proctoringSummary(db, report.interviewId);
      res.json({ report, ...(proctoring ? { proctoring } : {}) });
    }),
  );

  router.get(
    "/:id/export",
    mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const r = await findReportForViewer(db, req.auth!, { id });
      const proctoring = await proctoringSummary(db, r.interviewId);
      const pdf = await renderReportPdf({
        proctoring: { recordingAvailable: proctoring.recording.available, counts: proctoring.counts },
        candidateName: r.interview.candidate.fullName,
        vacancyTitle: r.interview.vacancy?.title ?? null,
        level: r.interview.level,
        completedAt: r.interview.completedAt,
        overallScore: r.overallScore,
        sectionScores: (r.sectionScores ?? []) as { type: string; score: number | null; maxScore: number; explanation: string }[],
        narrative: r.narrative,
        limitations: r.limitations,
        provider: r.provider,
        model: r.model,
        reviews: r.reviews.map((v) => ({ type: v.type, reviewerName: v.reviewer.fullName, decision: v.decision, conclusion: v.conclusion })),
      });
      await recordAudit(db, { action: "report.export", actorId: req.auth!.userId, companyId: r.companyId, entityType: "InterviewReport", entityId: id, ip: req.ip });
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-disposition", `attachment; filename="report-${id}.pdf"`);
      res.send(pdf);
    }),
  );
  return router;
}
