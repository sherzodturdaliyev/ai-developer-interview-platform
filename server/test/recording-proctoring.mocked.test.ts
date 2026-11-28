// MOCKED tests: Gemini HTTP is replaced by test/ai-mock.ts, storage by PGlite or a fake S3 client. No live service is used.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/modules/common/db.js";
import { DbChunkStorage, S3ChunkStorage, type ChunkStorage, type S3Like } from "../src/modules/recordings/storage.js";
import { purgeExpiredRecordings } from "../src/modules/recordings/recordings.service.js";
import { pcmToWav } from "../src/modules/ai/providers.js";
import { bearer, consentAs, loginAs, makeUser, resetDb, testEnv } from "./helpers.js";
import { createMockAI } from "./ai-mock.js";

const AI_ENV = { GEMINI_API_KEY: "test-gemini-key", AI_RETRY_DELAY_MS: "0", AI_MAX_RETRIES: "1", PROCTORING_MIN_INTERVAL_SEC: "0" };

function build(env: Record<string, string>, chunkStorage?: ChunkStorage) {
  const e = testEnv(env);
  const db = createDb(e.DATABASE_URL);
  const mock = createMockAI();
  return { db, mock, request: supertest(createApp({ env: e, db, fetchImpl: mock.fetch, chunkStorage })) };
}

const main = build(AI_ENV);
const { db, request, mock } = main;
const noKey = build({ AI_RETRY_DELAY_MS: "0", PROCTORING_MIN_INTERVAL_SEC: "0" });
const slow = build({ ...AI_ENV, PROCTORING_MIN_INTERVAL_SEC: "15" });
const capped = build({ ...AI_ENV, PROCTORING_MAX_FRAMES: "2" });
const tiny = build({ ...AI_ENV, RECORDING_MAX_MB: "0.001" });

const jpeg = Buffer.alloc(300, 7);
const tok = async (email: string) => (await loginAs(request, email)).accessToken;

let companyA: string;
let companyB: string;
let candA: string;
let interviewId: string;
let questionId: string;
let cand: string;
let hr: string;

beforeEach(async () => {
  await resetDb(db);
  mock.calls.length = 0;
  mock.frame = { person_count: { count: 1, confidence: 0.95 }, phone_visible: { value: false, confidence: 0.95 }, candidate_present: { value: true, confidence: 0.95 } };
  mock.transcript = "Bu mock transkripsiya.";
  mock.tts = "ok";
  companyA = (await db.company.create({ data: { name: "A", slug: "a" } })).id;
  companyB = (await db.company.create({ data: { name: "B", slug: "b" } })).id;
  await makeUser(db, { email: "hr-a@x.com", role: "HR_MANAGER", companyId: companyA });
  await makeUser(db, { email: "tech-a@x.com", role: "TECH_LEAD", companyId: companyA });
  candA = (await makeUser(db, { email: "cand-a@x.com", role: "CANDIDATE", companyId: companyA })).id;
  await makeUser(db, { email: "cand-a2@x.com", role: "CANDIDATE", companyId: companyA });
  await makeUser(db, { email: "hr-b@x.com", role: "HR_MANAGER", companyId: companyB });
  const iv = await db.interview.create({
    data: {
      companyId: companyA,
      candidateId: candA,
      status: "ASSIGNED",
      sections: { create: [{ type: "PROGRAMMING", topics: ["Node.js"], position: 0 }] },
    },
  });
  interviewId = iv.id;
  questionId = (await db.interviewQuestion.create({ data: { interviewId, position: 1, prompt: "Massivni qanday teskari aylantirasiz?", rubric: [] } })).id;
  cand = await tok("cand-a@x.com");
  hr = await tok("hr-a@x.com");
});
afterAll(() => db.$disconnect());

const base = () => `/api/v1/interviews/${interviewId}`;
async function startConsented(req = request, token = cand) {
  await consentAs(req, interviewId, token);
  await req.post(`${base()}/start`).set(bearer(token)).expect(200);
}
const chunk = (seq: number, data: Buffer, req = request, token = cand) =>
  req.post(`${base()}/recording/chunks?seq=${seq}`).set(bearer(token)).set("content-type", "video/webm;codecs=vp8").send(data);
const frame = (req = request, token = cand, offset = 0) =>
  req.post(`${base()}/proctoring/frame?offsetSec=${offset}`).set(bearer(token)).set("content-type", "image/jpeg").send(jpeg);

describe("consent", () => {
  it("refuses to start without consent and starts with it", async () => {
    const res = await request.post(`${base()}/start`).set(bearer(cand)).expect(403);
    expect(res.body.error.code).toBe("CONSENT_REQUIRED");
    await request.post(`${base()}/consent`).set(bearer(cand)).send({ accepted: true, consentVersion: "old" }).expect(400);
    await request.post(`${base()}/consent`).set(bearer(cand)).send({ accepted: false, consentVersion: "x" }).expect(400);
    await consentAs(request, interviewId, cand);
    await consentAs(request, interviewId, cand); // idempotent
    await request.post(`${base()}/start`).set(bearer(cand)).expect(200);
    expect(await db.interviewConsent.count({ where: { interviewId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "interview.consent" } })).toBe(1);
  });

  it("only the owning candidate can consent", async () => {
    const other = await tok("cand-a2@x.com");
    const cfg = await request.get("/api/v1/recordings/config").set(bearer(cand)).expect(200);
    await request.post(`${base()}/consent`).set(bearer(other)).send({ accepted: true, consentVersion: cfg.body.consentVersion }).expect(404);
    await request.post(`${base()}/consent`).set(bearer(hr)).send({ accepted: true, consentVersion: cfg.body.consentVersion }).expect(403);
  });

  it("config reports the active backend and limits", async () => {
    const res = await request.get("/api/v1/recordings/config").set(bearer(cand)).expect(200);
    expect(res.body).toMatchObject({ storage: "db", maxMb: 40, retentionDays: 14 });
    expect(res.body.consentText).toContain("AI");
  });
});

describe("recording chunks", () => {
  it("stores chunks (idempotent on seq), streams them byte-identical with Range, and scopes access", async () => {
    await chunk(0, Buffer.from("abc")).expect(409); // not started yet
    await startConsented();
    const a = Buffer.from("AAAA-first");
    const b = Buffer.from("BBBB-second");
    const c = Buffer.from("CCCC-third");
    await chunk(1, b).expect(201);
    await chunk(0, a).expect(201);
    const dup = await chunk(0, Buffer.from("IGNORED")).expect(200);
    expect(dup.body.duplicate).toBe(true);
    await chunk(2, c).expect(201);
    await request.post(`${base()}/recording/finish`).set(bearer(cand)).send({ durationSec: 42 }).expect(200);
    // While the interview runs, a chunk after finish reopens the recording (camera reconnect).
    await chunk(3, c).expect(201);
    await request.post(`${base()}/recording/finish`).set(bearer(cand)).send({ durationSec: 42 }).expect(200);

    const full = Buffer.concat([a, b, c, c]);
    const res = await request.get(`${base()}/recording/stream`).set(bearer(hr)).buffer(true).parse((r, cb) => {
      const parts: Buffer[] = [];
      r.on("data", (d: Buffer) => parts.push(d));
      r.on("end", () => cb(null, Buffer.concat(parts)));
    }).expect(200);
    expect(res.headers["content-type"]).toContain("video/webm");
    expect(Buffer.compare(res.body as Buffer, full)).toBe(0);
    const part = await request.get(`${base()}/recording/stream`).set(bearer(cand)).set("range", "bytes=5-9").expect(206);
    expect(part.headers["content-range"]).toBe(`bytes 5-9/${full.length}`);
    const meta = await request.get(`${base()}/recording`).set(bearer(hr)).expect(200);
    expect(meta.body.recording).toMatchObject({ status: "FINISHED", chunkCount: 4, sizeBytes: full.length, durationSec: 42, storageKind: "db" });
    expect(meta.body.recording.nextSeq).toBe(4);
    // Full playback is audited, a seek (Range not starting at 0) is not.
    expect(await db.auditLog.count({ where: { action: "recording.view" } })).toBe(1);

    // Other candidate, other company's HR and unauthenticated callers cannot read it.
    const other = await tok("cand-a2@x.com");
    const hrB = await tok("hr-b@x.com");
    await request.get(`${base()}/recording/stream`).set(bearer(other)).expect(404);
    await request.get(`${base()}/recording/stream`).set(bearer(hrB)).expect(404);
    await request.get(`${base()}/recording`).set(bearer(hrB)).expect(404);
    await request.get(`${base()}/recording/stream`).expect(401);
    await chunk(9, a, request, other).expect(404);
    await chunk(9, a, request, hr).expect(403);
  });

  it("reopens a finished recording after a camera reconnect, but not once the interview is completed", async () => {
    await startConsented();
    await chunk(0, Buffer.from("one")).expect(201);
    await request.post(`${base()}/recording/finish`).set(bearer(cand)).send({}).expect(200);
    await chunk(1, Buffer.from("two")).expect(201);
    const rec = await db.interviewRecording.findUniqueOrThrow({ where: { interviewId } });
    expect(rec).toMatchObject({ status: "RECORDING", chunkCount: 2, finishedAt: null });
    await request.post(`${base()}/recording/finish`).set(bearer(cand)).send({}).expect(200);
    await db.interview.update({ where: { id: interviewId }, data: { status: "COMPLETED" } });
    await chunk(2, Buffer.from("late")).expect(409);
    expect((await db.interviewRecording.findUniqueOrThrow({ where: { interviewId } })).status).toBe("FINISHED");
  });

  it("does not report a database failure as a duplicate chunk", async () => {
    await startConsented();
    await chunk(0, Buffer.from("one")).expect(201);
    const failing = new Proxy(db, {
      get(target, prop, recv) {
        if (prop === "recordingChunk") return new Proxy(target.recordingChunk, { get: (t, p, r) => (p === "create" ? async () => { throw new Error("connection lost"); } : Reflect.get(t, p, r)) });
        return Reflect.get(target, prop, recv);
      },
    });
    const interview = await db.interview.findUniqueOrThrow({ where: { id: interviewId } });
    const { saveChunk } = await import("../src/modules/recordings/recordings.service.js");
    const storage = new DbChunkStorage();
    await expect(saveChunk(failing as typeof db, testEnv(AI_ENV), storage, interview, { seq: 1, data: Buffer.from("x"), mimeType: "video/webm" })).rejects.toThrow("connection lost");
    expect(await db.recordingChunk.count()).toBe(1);
  });

  it("rejects chunks over the size limit with a clear code", async () => {
    await startConsented(tiny.request);
    await tiny.request.post(`${base()}/recording/chunks?seq=0`).set(bearer(cand)).set("content-type", "video/webm").send(Buffer.alloc(600, 1)).expect(201);
    const res = await tiny.request.post(`${base()}/recording/chunks?seq=1`).set(bearer(cand)).set("content-type", "video/webm").send(Buffer.alloc(600, 1)).expect(413);
    expect(res.body.error.code).toBe("RECORDING_LIMIT_EXCEEDED");
    const big = await tiny.request.post(`${base()}/recording/chunks?seq=2`).set(bearer(cand)).set("content-type", "video/webm").send(Buffer.alloc(5000, 1)).expect(413);
    expect(big.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("purges expired recordings and keeps fresh ones", async () => {
    await startConsented();
    await chunk(0, Buffer.from("old")).expect(201);
    const storage = new DbChunkStorage();
    expect(await purgeExpiredRecordings(db, storage)).toBe(0);
    await db.interviewRecording.update({ where: { interviewId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await purgeExpiredRecordings(db, storage)).toBe(1);
    expect(await db.recordingChunk.count()).toBe(0);
    expect((await db.interviewRecording.findUniqueOrThrow({ where: { interviewId } })).status).toBe("PURGED");
    await request.get(`${base()}/recording/stream`).set(bearer(hr)).expect(404);
  });
});

describe("purge resilience", () => {
  it("keeps purging other recordings when one storage delete fails", async () => {
    const second = (await db.interview.create({ data: { companyId: companyA, candidateId: candA, status: "IN_PROGRESS" } })).id;
    const past = new Date(Date.now() - 1000);
    const r1 = await db.interviewRecording.create({ data: { interviewId, mimeType: "video/webm", storageKind: "s3", expiresAt: past } });
    const r2 = await db.interviewRecording.create({ data: { interviewId: second, mimeType: "video/webm", storageKind: "s3", expiresAt: past } });
    await db.recordingChunk.create({ data: { recordingId: r1.id, seq: 0, objectKey: "k1", size: 1 } });
    await db.recordingChunk.create({ data: { recordingId: r2.id, seq: 0, objectKey: "k2", size: 1 } });
    const deleted: string[] = [];
    const storage = {
      kind: "s3",
      put: async () => ({ bytes: null, objectKey: null }),
      get: async () => Buffer.alloc(0),
      delete: async (c: { objectKey: string | null }) => {
        if (c.objectKey === "k1") throw new Error("s3 down");
        deleted.push(c.objectKey!);
      },
    } as unknown as ChunkStorage;
    expect(await purgeExpiredRecordings(db, storage)).toBe(1);
    expect(deleted).toEqual(["k2"]);
    expect((await db.interviewRecording.findUniqueOrThrow({ where: { id: r1.id } })).status).toBe("RECORDING");
    expect((await db.interviewRecording.findUniqueOrThrow({ where: { id: r2.id } })).status).toBe("PURGED");
  });
});

describe("S3 storage (fake client)", () => {
  function fakeS3() {
    const objects = new Map<string, Buffer>();
    const client: S3Like = {
      async send(cmd: unknown) {
        const { constructor, input } = cmd as { constructor: { name: string }; input: { Key: string; Body?: Buffer } };
        if (constructor.name === "PutObjectCommand") objects.set(input.Key, Buffer.from(input.Body!));
        if (constructor.name === "DeleteObjectCommand") objects.delete(input.Key);
        if (constructor.name === "GetObjectCommand") {
          const data = objects.get(input.Key);
          return { Body: { transformToByteArray: async () => new Uint8Array(data!) } };
        }
        return {};
      },
    };
    return { objects, storage: new S3ChunkStorage(client, "bucket") };
  }

  it("keeps bytes in objects, not in Postgres, and purges them", async () => {
    const { objects, storage } = fakeS3();
    const app = build(AI_ENV, storage);
    await startConsented(app.request);
    await chunk(0, Buffer.from("hello "), app.request).expect(201);
    await chunk(1, Buffer.from("world"), app.request).expect(201);
    expect(objects.size).toBe(2);
    const rows = await db.recordingChunk.findMany({ orderBy: { seq: "asc" } });
    expect(rows.every((r) => r.bytes === null && r.objectKey)).toBe(true);
    const cfg = await app.request.get("/api/v1/recordings/config").set(bearer(hr)).expect(200);
    expect(cfg.body.storage).toBe("s3");
    const res = await app.request.get(`${base()}/recording/stream`).set(bearer(hr)).buffer(true).parse((r, cb) => {
      const parts: Buffer[] = [];
      r.on("data", (d: Buffer) => parts.push(d));
      r.on("end", () => cb(null, Buffer.concat(parts)));
    }).expect(200);
    expect((res.body as Buffer).toString()).toBe("hello world");
    await db.interviewRecording.update({ where: { interviewId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await purgeExpiredRecordings(db, storage);
    expect(objects.size).toBe(0);
  });
});

describe("proctoring", () => {
  const flagged = {
    person_count: { count: 2, confidence: 0.9 },
    phone_visible: { value: true, confidence: 0.85 },
    candidate_present: { value: true, confidence: 0.9 },
  };

  it("maps detections to events, dedups consecutive ones and never touches status or scores", async () => {
    await startConsented();
    const before = await db.interview.findUniqueOrThrow({ where: { id: interviewId } });
    const ok = await frame().expect(200);
    expect(ok.body).toMatchObject({ status: "analyzed", events: [] });
    mock.frame = flagged;
    const r1 = await frame(request, cand, 30).expect(200);
    expect(r1.body.events.map((e: { type: string }) => e.type).sort()).toEqual(["EXTRA_PERSON", "PHONE_VISIBLE"]);
    const r2 = await frame().expect(200);
    expect(r2.body.events).toEqual([]); // same flags as the previous frame
    mock.frame = { ...flagged, person_count: { count: 1, confidence: 0.9 }, phone_visible: { value: false, confidence: 0.9 }, candidate_present: { value: false, confidence: 0.9 } };
    const r3 = await frame().expect(200);
    expect(r3.body.events.map((e: { type: string }) => e.type)).toEqual(["CANDIDATE_ABSENT"]);
    mock.frame = flagged;
    const r4 = await frame().expect(200);
    expect(r4.body.events).toHaveLength(2); // raised again after a clean gap

    const list = await request.get(`${base()}/proctoring/events`).set(bearer(hr)).expect(200);
    expect(list.body.items).toHaveLength(5);
    expect(list.body.items[0]).toMatchObject({ hasSnapshot: true, reviewState: "OPEN" });
    expect(list.body.items[0].snapshot).toBeUndefined();
    const snap = await request.get(`/api/v1/proctoring/events/${list.body.items[0].id}/snapshot`).set(bearer(hr)).expect(200);
    expect(snap.headers["content-type"]).toBe("image/jpeg");

    const after = await db.interview.findUniqueOrThrow({ where: { id: interviewId } });
    expect(after.status).toBe(before.status);
    expect(after.currentDifficulty).toBe(before.currentDifficulty);
    expect(await db.evaluation.count()).toBe(0);
    expect(await db.interviewReport.count()).toBe(0);
  });

  it("ignores low confidence detections", async () => {
    await startConsented();
    mock.frame = { person_count: { count: 3, confidence: 0.3 }, phone_visible: { value: true, confidence: 0.5 }, candidate_present: { value: false, confidence: 0.2 } };
    const res = await frame().expect(200);
    expect(res.body).toMatchObject({ status: "analyzed", events: [] });
    expect(await db.proctoringEvent.count()).toBe(0);
  });

  it("is honest when AI output is malformed, fails or is not configured", async () => {
    await startConsented();
    mock.frame = "malformed";
    const bad = await frame().expect(200);
    expect(bad.body).toEqual({ status: "unavailable", reason: "AI_FAILED" });
    mock.frame = "http500";
    await frame().expect(200);
    const events = await db.proctoringEvent.findMany();
    expect(events.map((e) => e.type)).toEqual(["PROCTORING_UNAVAILABLE"]); // exactly one note, no fabricated flags

    const none = await noKey.request.post(`${base()}/proctoring/frame`).set(bearer(cand)).set("content-type", "image/jpeg").send(jpeg).expect(200);
    expect(none.body).toEqual({ status: "unavailable", reason: "NOT_CONFIGURED" });
  });

  it("rate limits per interview and caps total analyses", async () => {
    await startConsented();
    expect((await frame(slow.request).expect(200)).body.status).toBe("analyzed");
    expect((await frame(slow.request).expect(200)).body).toEqual({ status: "skipped", reason: "RATE_LIMITED" });
    await frame(capped.request).expect(200);
    await frame(capped.request).expect(200);
    expect((await frame(capped.request).expect(200)).body).toEqual({ status: "skipped", reason: "MAX_FRAMES" });
  });

  it("validates frames and ownership", async () => {
    await request.post(`${base()}/proctoring/frame`).set(bearer(cand)).set("content-type", "image/jpeg").send(jpeg).expect(409);
    await startConsented();
    await request.post(`${base()}/proctoring/frame`).set(bearer(cand)).set("content-type", "text/plain").send("x").expect(400);
    const other = await tok("cand-a2@x.com");
    await frame(request, other).expect(404);
  });

  it("records client events and lets reviewers dismiss or confirm with audit, company scoped", async () => {
    await startConsented();
    await request.post(`${base()}/proctoring/events`).set(bearer(cand)).send({ type: "TAB_HIDDEN", offsetSec: 12 }).expect(201);
    await request.post(`${base()}/proctoring/events`).set(bearer(cand)).send({ type: "EXTRA_PERSON" }).expect(400);
    const list = await request.get(`${base()}/proctoring/events`).set(bearer(hr)).expect(200);
    const id = list.body.items[0].id as string;
    await request.get(`${base()}/proctoring/events`).set(bearer(cand)).expect(403);

    const hrB = await tok("hr-b@x.com");
    await request.patch(`/api/v1/proctoring/events/${id}`).set(bearer(hrB)).send({ state: "CONFIRMED" }).expect(404);
    await request.patch(`/api/v1/proctoring/events/${id}`).set(bearer(cand)).send({ state: "CONFIRMED" }).expect(403);
    const tech = await tok("tech-a@x.com");
    const res = await request.patch(`/api/v1/proctoring/events/${id}`).set(bearer(tech)).send({ state: "DISMISSED" }).expect(200);
    expect(res.body.event).toMatchObject({ reviewState: "DISMISSED" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "proctoring.review" } });
    expect(audit.metadata).toMatchObject({ from: "OPEN", to: "DISMISSED" });
  });

  it("adds a labeled proctoring section to reports without changing scores", async () => {
    await startConsented();
    mock.frame = flagged;
    await frame().expect(200);
    await chunk(0, Buffer.from("video")).expect(201);
    const report = await db.interviewReport.create({ data: { interviewId, companyId: companyA, status: "READY", overallScore: 7.5, limitations: [] } });
    const res = await request.get(`/api/v1/reports/${report.id}`).set(bearer(hr)).expect(200);
    expect(res.body.report.overallScore).toBe(7.5);
    expect(res.body.proctoring.label).toBe("AI belgilari, inson tekshiruvi kerak");
    expect(res.body.proctoring.counts.EXTRA_PERSON.total).toBe(1);
    expect(res.body.proctoring.recording.available).toBe(true);
    await request.get(`/api/v1/reports/${report.id}/export`).set(bearer(hr)).expect(200);
    expect((await db.interviewReport.findUniqueOrThrow({ where: { id: report.id } })).overallScore).toBe(7.5);
  });
});

describe("voice", () => {
  const audio = (req = request, token = cand) => req.post(`${base()}/voice/transcribe`).set(bearer(token)).set("content-type", "audio/webm;codecs=opus").send(Buffer.alloc(200, 3));

  it("transcribes audio and speaks the interview's own question as WAV", async () => {
    await startConsented();
    const t = await audio().expect(200);
    expect(t.body).toEqual({ transcript: "Bu mock transkripsiya." });
    expect(mock.calls.at(-1)!.body).toContain("audio/webm");
    expect(mock.calls.at(-1)!.body).not.toContain("test-gemini-key");

    const s = await request.post(`${base()}/voice/speak`).set(bearer(cand)).send({ interviewQuestionId: questionId }).buffer(true).parse((r, cb) => {
      const parts: Buffer[] = [];
      r.on("data", (d: Buffer) => parts.push(d));
      r.on("end", () => cb(null, Buffer.concat(parts)));
    }).expect(200);
    expect(s.headers["content-type"]).toBe("audio/wav");
    const wav = s.body as Buffer;
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.length).toBe(4 + 480);
    expect(mock.calls.at(-1)!.url).toMatch(/\/v1beta\/interactions$/);
    const ttsBody = JSON.parse(mock.calls.at(-1)!.body);
    expect(ttsBody.model).toBe("gemini-3.8-flash-tts");
    expect(ttsBody.response_format).toEqual({ type: "audio", mime_type: "audio/wav" });
    expect(ttsBody.generation_config.speech_config).toEqual([{ voice: "Kore" }]);
    // The text sent to TTS is the stored question prompt, never client text.
    expect(mock.calls.at(-1)!.body).toContain("Massivni qanday teskari aylantirasiz?");
    await request.post(`${base()}/voice/speak`).set(bearer(cand)).send({ interviewQuestionId: "00000000-0000-4000-8000-000000000000" }).expect(404);
    await request.post(`${base()}/voice/speak`).set(bearer(cand)).send({ text: "salom" }).expect(400);
  });

  it("returns clear errors so the client can fall back", async () => {
    await startConsented();
    mock.transcript = "http500";
    const t = await audio().expect(502);
    expect(t.body.error.code).toBe("AI_UNAVAILABLE");
    mock.tts = "http500";
    await request.post(`${base()}/voice/speak`).set(bearer(cand)).send({ interviewQuestionId: questionId }).expect(502);
    const nk = await noKey.request.post(`${base()}/voice/transcribe`).set(bearer(cand)).set("content-type", "audio/webm").send(Buffer.alloc(50, 1)).expect(503);
    expect(nk.body.error.code).toBe("AI_NOT_CONFIGURED");
  });

  it("requires the owning candidate, a running interview and consent", async () => {
    await audio().expect(409);
    await consentAs(request, interviewId, cand);
    await audio().expect(409);
    await request.post(`${base()}/start`).set(bearer(cand)).expect(200);
    await audio(request, await tok("cand-a2@x.com")).expect(404);
    await audio(request, hr).expect(403);
  });

  it("wraps PCM into a valid WAV header", () => {
    const wav = pcmToWav(Buffer.alloc(10), 24000);
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt32LE(40)).toBe(10);
  });
});
