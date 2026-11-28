import express, { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, badRequest, conflict, notFound } from "../common/errors.js";
import { loadOwnInterview, loadVisibleInterview, REVIEWER_ROLES } from "../common/access.js";
import { requireCompanyId } from "../common/scope.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";
import { hasConsent } from "../recordings/recordings.service.js";
import { AppError } from "../common/errors.js";
import { CLIENT_EVENT_TYPES, type ProctoringService } from "./proctoring.service.js";

const idParam = z.object({ id: z.string().uuid() });
const offsetQuery = z.object({ offsetSec: z.coerce.number().int().min(0).max(86400).default(0) });
const clientEventSchema = z.object({
  type: z.enum(CLIENT_EVENT_TYPES),
  offsetSec: z.number().int().min(0).max(86400).default(0),
  note: z.string().trim().max(200).optional(),
});
const reviewSchema = z.object({ state: z.enum(["DISMISSED", "CONFIRMED", "OPEN"]) });

export function proctoringRoutes(db: Db, mw: AuthMiddleware, service: ProctoringService): Router {
  const router = Router();
  router.use(mw.authenticate);

  async function activeOwnInterview(req: express.Request, id: string) {
    const interview = await loadOwnInterview(db, req, id);
    if (interview.status !== "IN_PROGRESS") throw conflict("Intervyu davom etmayapti");
    if (!(await hasConsent(db, id))) throw new AppError(403, "CONSENT_REQUIRED", "Avval rozilik berish kerak");
    return interview;
  }

  router.post(
    "/interviews/:id/proctoring/frame",
    mw.requireRole("CANDIDATE"),
    express.raw({ type: ["image/jpeg", "image/jpg"], limit: "400kb" }),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const { offsetSec } = offsetQuery.parse(req.query);
      if (!Buffer.isBuffer(req.body) || req.body.length < 100) throw badRequest("Kadr JPEG formatida yuborilishi kerak");
      const interview = await activeOwnInterview(req, id);
      res.json(await service.analyzeFrame(interview, req.body, offsetSec));
    }),
  );

  router.post(
    "/interviews/:id/proctoring/events",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const input = clientEventSchema.parse(req.body);
      const interview = await activeOwnInterview(req, id);
      const event = await service.addClientEvent(interview, input);
      res.status(event ? 201 : 200).json({ recorded: !!event });
    }),
  );

  router.get(
    "/interviews/:id/proctoring/events",
    mw.requireRole(...REVIEWER_ROLES),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      await loadVisibleInterview(db, req, id);
      const rows = await db.proctoringEvent.findMany({ where: { interviewId: id }, orderBy: { createdAt: "asc" } });
      res.json({
        label: "AI belgilari, inson tekshiruvi kerak",
        items: rows.map(({ snapshot, ...e }) => ({ ...e, hasSnapshot: !!snapshot })),
      });
    }),
  );

  const eventParam = z.object({ eventId: z.string().uuid() });
  async function loadEventForStaff(req: express.Request, eventId: string) {
    const event = await db.proctoringEvent.findFirst({ where: { id: eventId, interview: { companyId: requireCompanyId(req) } } });
    if (!event) throw notFound("Belgi topilmadi");
    return event;
  }

  router.get(
    "/proctoring/events/:eventId/snapshot",
    mw.requireRole(...REVIEWER_ROLES),
    asyncHandler(async (req, res) => {
      const { eventId } = eventParam.parse(req.params);
      const event = await loadEventForStaff(req, eventId);
      if (!event.snapshot) throw notFound("Kadr saqlanmagan");
      await recordAudit(db, { action: "proctoring.snapshot.view", actorId: req.auth!.userId, companyId: req.auth!.companyId, entityType: "ProctoringEvent", entityId: eventId, ip: req.ip });
      res.setHeader("content-type", "image/jpeg");
      res.setHeader("cache-control", "private, no-store");
      res.send(Buffer.from(event.snapshot));
    }),
  );

  router.patch(
    "/proctoring/events/:eventId",
    mw.requireRole(...REVIEWER_ROLES),
    asyncHandler(async (req, res) => {
      const { eventId } = eventParam.parse(req.params);
      const { state } = reviewSchema.parse(req.body);
      const event = await loadEventForStaff(req, eventId);
      const updated = await db.proctoringEvent.update({
        where: { id: eventId },
        data: { reviewState: state, reviewedById: state === "OPEN" ? null : req.auth!.userId, reviewedAt: state === "OPEN" ? null : new Date() },
        select: { id: true, type: true, reviewState: true, reviewedById: true, reviewedAt: true },
      });
      await recordAudit(db, {
        action: "proctoring.review",
        actorId: req.auth!.userId,
        companyId: req.auth!.companyId,
        entityType: "ProctoringEvent",
        entityId: eventId,
        metadata: { from: event.reviewState, to: state },
        ip: req.ip,
      });
      res.json({ event: updated });
    }),
  );

  return router;
}
