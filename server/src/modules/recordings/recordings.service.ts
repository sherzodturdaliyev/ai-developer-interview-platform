import { createHash } from "node:crypto";
import type { Interview } from "@prisma/client";
import type { Db } from "../common/db.js";
import type { Env } from "../common/env.js";
import { AppError, conflict } from "../common/errors.js";
import type { ChunkStorage } from "./storage.js";

export const CONSENT_VERSION = "2026-11-v2";

export const CONSENT_TEXT = [
  "Intervyu davomida kamerangiz va mikrofoningiz yoqiladi va video yozib olinadi. Yozuv kompaniya xodimlari (HR va texnik rahbar) tomonidan ko'rib chiqish uchun saqlanadi.",
  "Intervyu paytida kamera kadrlari vaqti-vaqti bilan (taxminan har 15 soniyada) tekshirish uchun Google Gemini API ga yuboriladi. AI faqat uchta narsani qidiradi: kadrda boshqa odam bormi, telefon ko'rinadimi, siz kamera oldidasizmi.",
  "Ovozli javobingiz (audio) matnga aylantirish uchun, savol matni esa ovozlashtirish uchun Google Gemini API ga yuboriladi. Brauzerning ovoz bilan yozish funksiyasidan foydalansangiz, audio brauzer ishlab chiqaruvchisiga (masalan Google yoki Apple) yuborilishi mumkin. Bepul Gemini tarifida Google yuborilgan ma'lumotni o'z xizmatlarini yaxshilash uchun ishlatishi mumkin.",
  "AI shaxsni tanimaydi, kayfiyat, nigoh, tashqi ko'rinish yoki aksentni baholamaydi. Belgilangan kadrlargina dalil sifatida saqlanadi, boshqa kadrlar darhol o'chiriladi.",
  "AI belgilari faqat maslahat va dalil. Ular ball yoki natijaga ta'sir qilmaydi va hech qachon avtomatik rad etishga olib kelmaydi. Yakuniy qarorni inson qabul qiladi.",
  "Yozuvlar cheklangan muddat saqlanadi va keyin avtomatik o'chiriladi. Kamera va mikrofonga ruxsat bermasangiz, intervyuni boshlab bo'lmaydi.",
].join("\n\n");

export const consentTextHash = () => createHash("sha256").update(CONSENT_TEXT).digest("hex");

export function recordingConfig(env: Env, storage: ChunkStorage) {
  return {
    storage: storage.kind,
    maxMb: env.RECORDING_MAX_MB,
    videoBitrate: env.RECORDING_VIDEO_BITRATE,
    retentionDays: env.RECORDING_RETENTION_DAYS,
    consentVersion: CONSENT_VERSION,
    consentText: CONSENT_TEXT,
    proctoring: { minIntervalSec: env.PROCTORING_MIN_INTERVAL_SEC, maxFrames: env.PROCTORING_MAX_FRAMES },
  };
}

export function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === "P2002";
}

/** The next free chunk seq, so a client that lost its local counter does not reuse seq numbers. */
export async function nextChunkSeq(db: Db, recordingId: string): Promise<number> {
  const last = await db.recordingChunk.aggregate({ where: { recordingId }, _max: { seq: true } });
  return (last._max.seq ?? -1) + 1;
}

export async function hasConsent(db: Db, interviewId: string): Promise<boolean> {
  return !!(await db.interviewConsent.findUnique({ where: { interviewId }, select: { id: true } }));
}

export async function saveChunk(
  db: Db,
  env: Env,
  storage: ChunkStorage,
  interview: Interview,
  input: { seq: number; data: Buffer; mimeType: string },
): Promise<{ duplicate: boolean; sizeBytes: number; chunkCount: number }> {
  if (interview.status === "ASSIGNED") throw conflict("Intervyu hali boshlanmagan");
  if (!(await hasConsent(db, interview.id))) throw new AppError(403, "CONSENT_REQUIRED", "Avval rozilik berish kerak");
  const maxBytes = Math.floor(env.RECORDING_MAX_MB * 1024 * 1024);
  let recording = await db.interviewRecording.findUnique({ where: { interviewId: interview.id } });
  if (!recording) {
    try {
      recording = await db.interviewRecording.create({
        data: {
          interviewId: interview.id,
          mimeType: input.mimeType,
          storageKind: storage.kind,
          expiresAt: new Date(Date.now() + env.RECORDING_RETENTION_DAYS * 86_400_000),
        },
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      recording = await db.interviewRecording.findUniqueOrThrow({ where: { interviewId: interview.id } });
    }
  }
  if (recording.status === "PURGED") throw conflict("Yozuv o'chirilgan");
  if (recording.status === "FINISHED") {
    // The browser finishes the recording whenever the camera stream changes. While the interview runs, a new chunk reopens it.
    if (interview.status !== "IN_PROGRESS") throw conflict("Yozuv yakunlangan");
    recording = await db.interviewRecording.update({ where: { id: recording.id }, data: { status: "RECORDING", finishedAt: null } });
  }
  if (recording.status !== "RECORDING") throw conflict("Yozuv yakunlangan");
  const existing = await db.recordingChunk.findUnique({ where: { recordingId_seq: { recordingId: recording.id, seq: input.seq } }, select: { id: true } });
  if (existing) return { duplicate: true, sizeBytes: recording.sizeBytes, chunkCount: recording.chunkCount };
  if (recording.sizeBytes + input.data.length > maxBytes) {
    throw new AppError(413, "RECORDING_LIMIT_EXCEEDED", `Video yozuv hajmi chegarasi (${env.RECORDING_MAX_MB} MB) oshib ketdi`);
  }
  const stored = await storage.put({ recordingId: recording.id, seq: input.seq }, input.data);
  try {
    await db.recordingChunk.create({
      data: { recordingId: recording.id, seq: input.seq, bytes: stored.bytes ? new Uint8Array(stored.bytes) : null, objectKey: stored.objectKey, size: input.data.length },
    });
  } catch (e) {
    // Only a unique violation means a concurrent retry of the same seq won the race. Anything else is a real failure.
    if (!isUniqueViolation(e)) {
      await storage.delete({ recordingId: recording.id, seq: input.seq, bytes: null, objectKey: stored.objectKey }).catch(() => undefined);
      throw e;
    }
    await storage.delete({ recordingId: recording.id, seq: input.seq, bytes: null, objectKey: stored.objectKey });
    return { duplicate: true, sizeBytes: recording.sizeBytes, chunkCount: recording.chunkCount };
  }
  const updated = await db.interviewRecording.update({
    where: { id: recording.id },
    data: { sizeBytes: { increment: input.data.length }, chunkCount: { increment: 1 } },
  });
  return { duplicate: false, sizeBytes: updated.sizeBytes, chunkCount: updated.chunkCount };
}

/** Concatenates all chunks in seq order. Bounded by RECORDING_MAX_MB. */
export async function readRecording(db: Db, storage: ChunkStorage, recordingId: string): Promise<Buffer> {
  const rows = await db.recordingChunk.findMany({ where: { recordingId }, orderBy: { seq: "asc" } });
  const parts: Buffer[] = [];
  for (const row of rows) parts.push(await storage.get(row));
  return Buffer.concat(parts);
}

/** Deletes chunk data of recordings past their retention date. The recording row stays as a PURGED marker. */
export async function purgeExpiredRecordings(db: Db, storage: ChunkStorage, now = new Date()): Promise<number> {
  const expired = await db.interviewRecording.findMany({ where: { expiresAt: { lt: now }, status: { not: "PURGED" } }, select: { id: true } });
  let purged = 0;
  for (const rec of expired) {
    // One failing recording must not stop the others. It stays unpurged and is retried on the next run.
    try {
      const rows = await db.recordingChunk.findMany({ where: { recordingId: rec.id }, select: { recordingId: true, seq: true, bytes: false, objectKey: true } });
      for (const row of rows) await storage.delete({ ...row, bytes: null });
      await db.recordingChunk.deleteMany({ where: { recordingId: rec.id } });
      await db.interviewRecording.update({ where: { id: rec.id }, data: { status: "PURGED", chunkCount: 0, sizeBytes: 0 } });
      purged++;
    } catch (err) {
      console.error(`Recording purge failed for ${rec.id}:`, err);
    }
  }
  return purged;
}

export function startPurgeJob(db: Db, storage: ChunkStorage, env: Env): NodeJS.Timeout {
  const run = () => purgeExpiredRecordings(db, storage).catch((err) => console.error("Recording purge failed:", err));
  void run();
  const timer = setInterval(run, env.RECORDING_PURGE_INTERVAL_MIN * 60_000);
  timer.unref();
  return timer;
}
