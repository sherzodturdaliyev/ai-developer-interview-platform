import { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, conflict } from "../common/errors.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";
import { findReportForViewer } from "../reports/reports.service.js";
import { notify } from "../notifications/notifications.service.js";

const schema = z.object({
  decision: z.enum(["RECOMMEND", "HOLD", "NOT_RECOMMEND"]),
  conclusion: z.string().trim().min(5).max(5000),
});

// Human conclusion by HR and Tech Lead. Mounted at /reports so the path is /reports/:id/review.
export function reviewsRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.post(
    "/:id/review",
    mw.authenticate,
    mw.requireRole("HR_MANAGER", "TECH_LEAD"),
    asyncHandler(async (req, res) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
      const input = schema.parse(req.body);
      const auth = req.auth!;
      const report = await findReportForViewer(db, auth, { id });
      if (report.status === "DRAFT") throw conflict("Hisobot hali tayyor emas");
      const type = auth.role === "TECH_LEAD" ? "TECH_LEAD" : "HR";
      const existing = await db.humanReview.findFirst({ where: { reportId: id, reviewerId: auth.userId, type } });
      const review = existing
        ? await db.humanReview.update({ where: { id: existing.id }, data: input })
        : await db.humanReview.create({ data: { ...input, reportId: id, reviewerId: auth.userId, type } });
      const types = new Set((await db.humanReview.findMany({ where: { reportId: id }, select: { type: true } })).map((r) => r.type));
      const reviewed = types.has("HR") && types.has("TECH_LEAD");
      if (reviewed && report.status !== "REVIEWED") {
        await db.interviewReport.update({ where: { id }, data: { status: "REVIEWED" } });
        await notify(db, [
          { userId: report.interview.candidateId, companyId: report.companyId, type: "report.reviewed", title: "Hisobot ko'rib chiqildi", body: "Intervyu hisobotingiz HR va texnik rahbar tomonidan ko'rib chiqildi." },
        ]);
      }
      await recordAudit(db, { action: "report.review", actorId: auth.userId, companyId: report.companyId, entityType: "InterviewReport", entityId: id, metadata: { type, decision: input.decision }, ip: req.ip });
      res.status(existing ? 200 : 201).json({ review, reportStatus: reviewed ? "REVIEWED" : report.status });
    }),
  );
  return router;
}
