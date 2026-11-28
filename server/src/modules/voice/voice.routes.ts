import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { AppError, asyncHandler, badRequest, conflict, notFound } from "../common/errors.js";
import { loadOwnInterview } from "../common/access.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import type { AIProviderManager } from "../ai/providers.js";
import { hasConsent } from "../recordings/recordings.service.js";

const idParam = z.object({ id: z.string().uuid() });
const speakSchema = z.object({ interviewQuestionId: z.string().uuid() });
const MAX_SPEAK_CHARS = 1500;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

export function voiceRoutes(db: Db, mw: AuthMiddleware, ai: AIProviderManager): Router {
  const router = Router();
  router.use(mw.authenticate);
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.auth?.userId ?? "anonymous",
    message: { error: { code: "RATE_LIMITED", message: "Juda ko'p so'rov. Keyinroq urinib ko'ring." } },
  });

  async function activeOwnInterview(req: express.Request, id: string) {
    const interview = await loadOwnInterview(db, req, id);
    if (interview.status !== "IN_PROGRESS") throw conflict("Intervyu davom etmayapti");
    if (!(await hasConsent(db, id))) throw new AppError(403, "CONSENT_REQUIRED", "Avval rozilik berish kerak");
    return interview;
  }

  // AI failures return AI_UNAVAILABLE / AI_NOT_CONFIGURED so the client falls back to browser speech or typing.
  router.post(
    "/interviews/:id/voice/transcribe",
    mw.requireRole("CANDIDATE"),
    limiter,
    express.raw({ type: ["audio/*", "video/webm"], limit: MAX_AUDIO_BYTES }),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest("Audio yuborilmadi");
      await activeOwnInterview(req, id);
      const mimeType = (req.header("content-type") ?? "audio/webm").split(";")[0]!.trim().toLowerCase();
      const transcript = await ai.transcribeAudio(req.body.toString("base64"), mimeType, "uz");
      res.json({ transcript });
    }),
  );

  router.post(
    "/interviews/:id/voice/speak",
    mw.requireRole("CANDIDATE"),
    limiter,
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const { interviewQuestionId } = speakSchema.parse(req.body);
      await activeOwnInterview(req, id);
      // Only the interview's own question text can be spoken.
      const question = await db.interviewQuestion.findFirst({ where: { id: interviewQuestionId, interviewId: id }, select: { prompt: true } });
      if (!question) throw notFound("Savol topilmadi");
      if (question.prompt.length > MAX_SPEAK_CHARS) throw badRequest("Savol matni ovozlashtirish uchun juda uzun");
      const wav = await ai.synthesizeSpeech(question.prompt);
      res.setHeader("content-type", "audio/wav");
      res.setHeader("cache-control", "private, no-store");
      res.send(wav);
    }),
  );

  return router;
}
