import type { Prisma } from "@prisma/client";
import type { Db } from "../common/db.js";
import { AIError } from "../ai/errors.js";
import type { AIProviderManager } from "../ai/providers.js";

export interface SectionScore {
  sectionId: string;
  type: string;
  score: number | null;
  maxScore: number;
  answered: number;
  evaluated: number;
  explanation: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Builds or refreshes the report from stored evaluations. Section and overall scores are computed
 * only from real evaluator results (normalized to 10). Missing evaluations are listed as limitations.
 * The narrative comes from the interviewer provider when available. Scores are advisory.
 */
export async function buildReport(db: Db, ai: AIProviderManager, interviewId: string) {
  const interview = await db.interview.findUniqueOrThrow({
    where: { id: interviewId },
    include: {
      sections: { orderBy: { position: "asc" } },
      questions: { orderBy: { position: "asc" }, include: { answer: { include: { evaluations: { orderBy: { createdAt: "desc" }, take: 1 } } } } },
      report: true,
    },
  });

  const limitations: string[] = ["AI baholari faqat maslahat xarakterida. Yakuniy qaror inson tomonidan qabul qilinadi."];
  const sectionScores: SectionScore[] = [];
  let totalScore = 0;
  let totalMax = 0;
  let unanswered = 0;
  let notScored = 0;
  let needsReview = 0;
  const summaries: { prompt: string; score: number | null; maxScore: number | null; reasoning: string | null }[] = [];

  for (const section of interview.sections) {
    const qs = interview.questions.filter((q) => q.sectionId === section.id);
    let sum = 0;
    let max = 0;
    let answered = 0;
    let evaluated = 0;
    for (const q of qs) {
      if (!q.answer) {
        unanswered++;
        continue;
      }
      answered++;
      const ev = q.answer.evaluations[0];
      const scored = ev && ev.score != null && ev.maxScore != null && (ev.status === "COMPLETED" || ev.status === "REQUIRES_REVIEW");
      summaries.push({ prompt: q.prompt, score: scored ? ev.score : null, maxScore: scored ? ev.maxScore : null, reasoning: ev?.reasoning ?? null });
      if (!scored) {
        notScored++;
        continue;
      }
      if (ev.status === "REQUIRES_REVIEW") needsReview++;
      evaluated++;
      sum += ev.score!;
      max += ev.maxScore!;
    }
    totalScore += sum;
    totalMax += max;
    const score = max > 0 ? round((sum / max) * 10) : null;
    sectionScores.push({
      sectionId: section.id,
      type: section.type,
      score,
      maxScore: 10,
      answered,
      evaluated,
      explanation:
        score === null
          ? "Bu bo'lim uchun AI bahosi mavjud emas."
          : `${evaluated} ta baholangan javob asosida hisoblandi (${answered} ta javob berilgan).`,
    });
  }
  // Questions without a section (should not happen) still count as unanswered/unscored only if present.
  const overallScore = totalMax > 0 ? round((totalScore / totalMax) * 10) : null;
  if (unanswered > 0) limitations.push(`${unanswered} ta savolga javob berilmagan.`);
  if (notScored > 0) limitations.push(`${notScored} ta javob AI tomonidan baholanmagan (kutilmoqda yoki xato). Qayta baholash yoki qo'lda ko'rib chiqish kerak.`);
  if (needsReview > 0) limitations.push(`${needsReview} ta baho inson tekshiruvini talab qiladi.`);

  // A narrative describes one specific score set. Never carry an old one over to recomputed scores.
  let narrative: string | null = null;
  let provider: string | null = null;
  let model: string | null = null;
  if (overallScore === null) {
    limitations.push("Hech bir javob baholanmagani uchun AI tavsifi yaratilmadi.");
  } else {
    try {
      const gemini = ai.interviewer();
      const out = await gemini.writeNarrative({
        level: interview.level,
        sections: sectionScores.map((s) => ({ type: s.type, score: s.score, maxScore: s.maxScore, answered: s.answered, evaluated: s.evaluated })),
        overallScore,
        evaluationSummaries: summaries,
      });
      narrative = out.narrative;
      limitations.push(...out.limitations);
      provider = gemini.provider;
      model = gemini.model;
    } catch (err) {
      if (!(err instanceof AIError)) console.error("Narrative error:", err);
      limitations.push("AI tavsifi yaratilmadi. Hisobot faqat hisoblangan ballarni o'z ichiga oladi.");
    }
  }

  const data = {
    status: "READY" as const,
    overallScore,
    sectionScores: sectionScores as unknown as Prisma.InputJsonValue,
    narrative,
    limitations,
    provider,
    model,
  };
  return db.interviewReport.upsert({
    where: { interviewId },
    update: data,
    create: { ...data, interviewId, companyId: interview.companyId },
  });
}

export async function rebuildReportIfExists(db: Db, ai: AIProviderManager, interviewId: string) {
  const existing = await db.interviewReport.findUnique({ where: { interviewId }, select: { id: true, status: true } });
  if (!existing) {
    // A completed interview whose report build failed earlier gets its missing report here.
    const interview = await db.interview.findUnique({ where: { id: interviewId }, select: { status: true } });
    return interview?.status === "COMPLETED" ? buildReport(db, ai, interviewId) : null;
  }
  const report = await buildReport(db, ai, interviewId);
  // A refreshed report that was already reviewed keeps its REVIEWED status.
  if (existing.status === "REVIEWED") return db.interviewReport.update({ where: { id: report.id }, data: { status: "REVIEWED" } });
  return report;
}

import type { AuthContext } from "../common/types.js";
import { forbidden, notFound } from "../common/errors.js";

const reportInclude = {
  reviews: { include: { reviewer: { select: { id: true, fullName: true } } }, orderBy: { createdAt: "asc" } },
  interview: { select: { id: true, candidateId: true, level: true, completedAt: true, vacancy: { select: { title: true } }, candidate: { select: { fullName: true } } } },
} satisfies Prisma.InterviewReportInclude;

/**
 * Loads a report the caller may see. Staff are limited to their company. A candidate may only see
 * their own report and only after human review. Other candidates' reports look like missing ones.
 */
export async function findReportForViewer(db: Db, auth: AuthContext, where: { id?: string; interviewId?: string }) {
  if (auth.role === "CANDIDATE") {
    const report = await db.interviewReport.findFirst({ where: { ...where, interview: { candidateId: auth.userId } }, include: reportInclude });
    if (!report) throw notFound("Hisobot topilmadi");
    if (report.status !== "REVIEWED") throw forbidden("Hisobot inson tomonidan ko'rib chiqilgandan keyin ochiladi");
    return report;
  }
  if (!auth.companyId) throw forbidden("Kompaniya topilmadi");
  const report = await db.interviewReport.findFirst({ where: { ...where, companyId: auth.companyId }, include: reportInclude });
  if (!report) throw notFound("Hisobot topilmadi");
  return report;
}
