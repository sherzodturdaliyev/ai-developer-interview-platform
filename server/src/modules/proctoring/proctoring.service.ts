import type { Interview, ProctoringEventType } from "@prisma/client";
import type { Db } from "../common/db.js";
import type { Env } from "../common/env.js";
import { AIError } from "../ai/errors.js";
import type { AIProviderManager } from "../ai/providers.js";

export const CLIENT_EVENT_TYPES = ["CAMERA_BLOCKED", "CAMERA_LOST", "TAB_HIDDEN"] as const;
const MAX_CLIENT_EVENTS = 300;

export type FrameResult =
  | { status: "analyzed"; events: { id: string; type: ProctoringEventType; confidence: number | null }[] }
  | { status: "skipped"; reason: "RATE_LIMITED" | "MAX_FRAMES" }
  | { status: "unavailable"; reason: "NOT_CONFIGURED" | "AI_FAILED" };

interface InterviewState {
  frames: number;
  lastAt: number;
  /** Flags that were already raised by the previous analyzed frame (used to drop consecutive duplicates). */
  active: Set<ProctoringEventType>;
}

/**
 * Per-process rate limit and de-duplication state. After a restart the counters begin again,
 * which at worst allows a few extra analyses. Frames themselves are never stored.
 */
export class ProctoringService {
  private readonly state = new Map<string, InterviewState>();

  constructor(
    private readonly db: Db,
    private readonly env: Env,
    private readonly ai: AIProviderManager,
  ) {}

  async analyzeFrame(interview: Interview, jpeg: Buffer, offsetSec: number): Promise<FrameResult> {
    const st = this.state.get(interview.id) ?? { frames: 0, lastAt: 0, active: new Set<ProctoringEventType>() };
    this.state.set(interview.id, st);
    const now = Date.now();
    if (st.frames >= this.env.PROCTORING_MAX_FRAMES) return { status: "skipped", reason: "MAX_FRAMES" };
    if (now - st.lastAt < this.env.PROCTORING_MIN_INTERVAL_SEC * 1000) return { status: "skipped", reason: "RATE_LIMITED" };
    if (!this.ai.isMediaConfigured()) {
      await this.noteUnavailable(interview.id, "AI kaliti sozlanmagan, kamera tahlili ishlamayapti.");
      return { status: "unavailable", reason: "NOT_CONFIGURED" };
    }
    st.lastAt = now;
    st.frames++;
    let analysis;
    try {
      analysis = await this.ai.analyzeFrame(jpeg);
    } catch (err) {
      if (!(err instanceof AIError)) console.error("Proctoring error:", err);
      await this.noteUnavailable(interview.id, "AI kadrni tahlil qila olmadi, kamera tahlili vaqtincha ishlamayapti.");
      return { status: "unavailable", reason: "AI_FAILED" };
    }
    const min = this.env.PROCTORING_MIN_CONFIDENCE;
    const found: { type: ProctoringEventType; confidence: number; note: string }[] = [];
    if (analysis.person_count.count >= 2 && analysis.person_count.confidence >= min) {
      found.push({ type: "EXTRA_PERSON", confidence: analysis.person_count.confidence, note: `Kadrda ${analysis.person_count.count} ta odam ko'rindi` });
    }
    if (analysis.phone_visible.value && analysis.phone_visible.confidence >= min) {
      found.push({ type: "PHONE_VISIBLE", confidence: analysis.phone_visible.confidence, note: "Kadrda telefon ko'rindi" });
    }
    if (!analysis.candidate_present.value && analysis.candidate_present.confidence >= min) {
      found.push({ type: "CANDIDATE_ABSENT", confidence: analysis.candidate_present.confidence, note: "Kamera oldida odam ko'rinmadi" });
    }
    const events: { id: string; type: ProctoringEventType; confidence: number | null }[] = [];
    for (const f of found) {
      if (st.active.has(f.type)) continue;
      const row = await this.db.proctoringEvent.create({
        data: { interviewId: interview.id, type: f.type, offsetSec, confidence: f.confidence, note: f.note, snapshot: new Uint8Array(jpeg) },
        select: { id: true, type: true, confidence: true },
      });
      events.push(row);
    }
    st.active = new Set(found.map((f) => f.type));
    return { status: "analyzed", events };
  }

  async addClientEvent(interview: Interview, input: { type: (typeof CLIENT_EVENT_TYPES)[number]; offsetSec: number; note?: string }) {
    const count = await this.db.proctoringEvent.count({ where: { interviewId: interview.id, type: { in: [...CLIENT_EVENT_TYPES] } } });
    if (count >= MAX_CLIENT_EVENTS) return null;
    return this.db.proctoringEvent.create({
      data: { interviewId: interview.id, type: input.type, offsetSec: input.offsetSec, note: input.note ?? null },
      select: { id: true, type: true, offsetSec: true },
    });
  }

  private async noteUnavailable(interviewId: string, note: string) {
    const exists = await this.db.proctoringEvent.findFirst({ where: { interviewId, type: "PROCTORING_UNAVAILABLE" }, select: { id: true } });
    if (!exists) await this.db.proctoringEvent.create({ data: { interviewId, type: "PROCTORING_UNAVAILABLE", note } });
  }
}

/** Summary for reports. Advisory only: it never feeds scores or recommendations. */
export async function proctoringSummary(db: Db, interviewId: string) {
  const [events, recording] = await Promise.all([
    db.proctoringEvent.findMany({ where: { interviewId }, select: { type: true, reviewState: true } }),
    db.interviewRecording.findUnique({ where: { interviewId }, select: { status: true, durationSec: true, sizeBytes: true } }),
  ]);
  const counts: Record<string, { total: number; open: number; confirmed: number; dismissed: number }> = {};
  for (const e of events) {
    const c = (counts[e.type] ??= { total: 0, open: 0, confirmed: 0, dismissed: 0 });
    c.total++;
    if (e.reviewState === "OPEN") c.open++;
    else if (e.reviewState === "CONFIRMED") c.confirmed++;
    else c.dismissed++;
  }
  return {
    label: "AI belgilari, inson tekshiruvi kerak",
    recording: recording ? { available: recording.status !== "PURGED" && recording.sizeBytes > 0, status: recording.status, durationSec: recording.durationSec } : { available: false, status: null, durationSec: null },
    counts,
    totalEvents: events.length,
  };
}
export type ProctoringSummary = Awaited<ReturnType<typeof proctoringSummary>>;
