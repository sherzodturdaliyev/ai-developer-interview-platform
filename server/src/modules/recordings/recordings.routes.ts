import express, { Router } from "express";
import { z } from "zod";
import type { Db } from "../common/db.js";
import type { Env } from "../common/env.js";
import { asyncHandler, badRequest, conflict, notFound } from "../common/errors.js";
import { loadOwnInterview, loadVisibleInterview } from "../common/access.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";
import type { ChunkStorage } from "./storage.js";
import { CONSENT_VERSION, consentTextHash, nextChunkSeq, readRecording, recordingConfig, saveChunk } from "./recordings.service.js";

const idParam = z.object({ id: z.string().uuid() });
const consentSchema = z.object({ accepted: z.literal(true), consentVersion: z.string() });
const seqQuery = z.object({ seq: z.coerce.number().int().min(0).max(100000) });
const finishSchema = z.object({ durationSec: z.number().int().min(0).max(86400).optional() });

export function recordingsRoutes(db: Db, mw: AuthMiddleware, env: Env, storage: ChunkStorage): Router {
  const router = Router();
  router.use(mw.authenticate);

  router.get("/recordings/config", (_req, res) => {
    res.json(recordingConfig(env, storage));
  });

  router.post(
    "/interviews/:id/consent",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const input = consentSchema.parse(req.body);
      if (input.consentVersion !== CONSENT_VERSION) throw badRequest("Rozilik matni yangilangan. Sahifani yangilang.");
      const interview = await loadOwnInterview(db, req, id);
      if (interview.status === "COMPLETED") throw conflict("Intervyu yakunlangan");
      const data = { userId: req.auth!.userId, consentVersion: CONSENT_VERSION, textHash: consentTextHash(), ip: req.ip, userAgent: req.header("user-agent")?.slice(0, 300) };
      const existing = await db.interviewConsent.findUnique({ where: { interviewId: id } });
      const consent = existing ?? (await db.interviewConsent.create({ data: { interviewId: id, ...data } }));
      if (!existing) {
        await recordAudit(db, { action: "interview.consent", actorId: req.auth!.userId, companyId: interview.companyId, entityType: "Interview", entityId: id, metadata: { consentVersion: CONSENT_VERSION }, ip: req.ip });
      }
      res.status(existing ? 200 : 201).json({ consent: { acceptedAt: consent.acceptedAt, consentVersion: consent.consentVersion } });
    }),
  );

  const maxChunkBytes = Math.ceil(env.RECORDING_MAX_MB * 1024 * 1024);
  router.post(
    "/interviews/:id/recording/chunks",
    mw.requireRole("CANDIDATE"),
    express.raw({ type: () => true, limit: maxChunkBytes }),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const { seq } = seqQuery.parse(req.query);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest("Bo'sh video bo'lagi");
      const mimeType = (req.header("content-type") ?? "video/webm").split(";")[0]!.trim().toLowerCase();
      if (!/^(video|audio)\/[a-z0-9.+-]+$/.test(mimeType)) throw badRequest("Video formati qo'llab-quvvatlanmaydi");
      const interview = await loadOwnInterview(db, req, id);
      const out = await saveChunk(db, env, storage, interview, { seq, data: req.body, mimeType });
      res.status(out.duplicate ? 200 : 201).json(out);
    }),
  );

  router.post(
    "/interviews/:id/recording/finish",
    mw.requireRole("CANDIDATE"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const input = finishSchema.parse(req.body ?? {});
      await loadOwnInterview(db, req, id);
      const recording = await db.interviewRecording.findUnique({ where: { interviewId: id } });
      if (!recording) throw notFound("Yozuv topilmadi");
      if (recording.status === "PURGED") throw conflict("Yozuv o'chirilgan");
      const updated =
        recording.status === "FINISHED"
          ? recording
          : await db.interviewRecording.update({ where: { id: recording.id }, data: { status: "FINISHED", finishedAt: new Date(), durationSec: input.durationSec ?? null } });
      res.json({ recording: meta(updated) });
    }),
  );

  router.get(
    "/interviews/:id/recording",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      await loadVisibleInterview(db, req, id);
      const recording = await db.interviewRecording.findUnique({ where: { interviewId: id } });
      res.json({ recording: recording ? { ...meta(recording), nextSeq: await nextChunkSeq(db, recording.id) } : null });
    }),
  );

  router.get(
    "/interviews/:id/recording/stream",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const interview = await loadVisibleInterview(db, req, id);
      const recording = await db.interviewRecording.findUnique({ where: { interviewId: id } });
      if (!recording || recording.status === "PURGED" || recording.chunkCount === 0) throw notFound("Yozuv topilmadi");
      const data = await readRecording(db, storage, recording.id);
      // One audit entry per playback: seeking (a Range request that does not start at 0) is not logged again.
      const rangeHeader = /^bytes=(\d*)-(\d*)$/.exec(req.header("range") ?? "");
      const startsAtZero = !rangeHeader || (!!rangeHeader[1] && Number(rangeHeader[1]) === 0);
      if (startsAtZero) {
        await recordAudit(db, { action: "recording.view", actorId: req.auth!.userId, companyId: interview.companyId, entityType: "Interview", entityId: id, ip: req.ip });
      }
      res.setHeader("content-type", recording.mimeType);
      res.setHeader("accept-ranges", "bytes");
      res.setHeader("cache-control", "private, no-store");
      const range = rangeHeader;
      if (range && (range[1] || range[2])) {
        let start = range[1] ? Number(range[1]) : data.length - Number(range[2]);
        let end = range[1] && range[2] ? Number(range[2]) : data.length - 1;
        start = Math.max(0, start);
        end = Math.min(end, data.length - 1);
        if (start > end || start >= data.length) {
          res.status(416).setHeader("content-range", `bytes */${data.length}`).end();
          return;
        }
        res.status(206).setHeader("content-range", `bytes ${start}-${end}/${data.length}`);
        res.setHeader("content-length", String(end - start + 1));
        res.end(data.subarray(start, end + 1));
        return;
      }
      res.setHeader("content-length", String(data.length));
      res.end(data);
    }),
  );

  return router;
}

function meta(r: { status: string; mimeType: string; storageKind: string; chunkCount: number; sizeBytes: number; durationSec: number | null; startedAt: Date; finishedAt: Date | null; expiresAt: Date }) {
  return { status: r.status, mimeType: r.mimeType, storageKind: r.storageKind, chunkCount: r.chunkCount, sizeBytes: r.sizeBytes, durationSec: r.durationSec, startedAt: r.startedAt, finishedAt: r.finishedAt, expiresAt: r.expiresAt };
}
