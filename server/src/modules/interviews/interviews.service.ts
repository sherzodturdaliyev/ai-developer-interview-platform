import { Prisma, type Interview, type Level } from "@prisma/client";
import type { Db } from "../common/db.js";
import { AppError, conflict, notFound } from "../common/errors.js";
import { AIError } from "../ai/errors.js";
import type { AIProviderManager } from "../ai/providers.js";
import { clampDifficulty, runEvaluation } from "../evaluations/evaluations.service.js";
import { templateSectionsSchema } from "../vacancies/templates.routes.js";
import { buildReport } from "../reports/reports.service.js";
import { notify } from "../notifications/notifications.service.js";

const START_DIFFICULTY: Record<Level, number> = { JUNIOR: 2, MIDDLE: 3, SENIOR: 4 };

export interface CandidateQuestion {
  id: string;
  position: number;
  prompt: string;
  type: string | null;
  topics: string[];
  difficulty: number;
  // BANK means a fixed fallback question that is NOT AI generated.
  source: "AI_GENERATED" | "BANK";
  totalQuestions: number;
}

export async function assignInterview(
  db: Db,
  input: { companyId: string; candidateId: string; templateId: string; vacancyId?: string | null },
) {
  const membership = await db.companyMembership.findFirst({
    where: { companyId: input.companyId, userId: input.candidateId, role: "CANDIDATE" },
    select: { id: true },
  });
  if (!membership) throw notFound("Nomzod topilmadi");
  const template = await db.interviewTemplate.findFirst({ where: { id: input.templateId, companyId: input.companyId } });
  if (!template) throw notFound("Shablon topilmadi");
  const vacancyId = input.vacancyId ?? template.vacancyId ?? null;
  if (vacancyId) {
    const v = await db.vacancy.findFirst({ where: { id: vacancyId, companyId: input.companyId }, select: { id: true } });
    if (!v) throw notFound("Vakansiya topilmadi");
  }
  const sections = templateSectionsSchema.parse(template.sections);
  return db.interview.create({
    data: {
      companyId: input.companyId,
      candidateId: input.candidateId,
      vacancyId,
      templateId: template.id,
      level: template.level,
      durationMinutes: template.durationMinutes,
      maxQuestions: template.maxQuestions,
      currentDifficulty: START_DIFFICULTY[template.level],
      sections: { create: sections.map((s, i) => ({ type: s.type, topics: s.topics, position: i })) },
    },
    include: { sections: true },
  });
}

export async function startInterview(db: Db, interview: Interview) {
  if (interview.status !== "ASSIGNED") throw conflict("Intervyu allaqachon boshlangan yoki yakunlangan");
  const consent = await db.interviewConsent.findUnique({ where: { interviewId: interview.id }, select: { id: true } });
  if (!consent) throw new AppError(403, "CONSENT_REQUIRED", "Intervyuni boshlashdan oldin kamera, mikrofon va video yozuvga rozilik berish kerak");
  return db.interview.update({ where: { id: interview.id }, data: { status: "IN_PROGRESS", startedAt: new Date() } });
}

const isTimeUp = (i: Interview) => !!i.startedAt && Date.now() > i.startedAt.getTime() + i.durationMinutes * 60_000;

async function toCandidateQuestion(db: Db, interview: Interview, q: { id: string; position: number; prompt: string; sectionId: string | null; difficulty: number; questionId: string | null }) {
  const [section, bank] = await Promise.all([
    q.sectionId ? db.interviewSection.findUnique({ where: { id: q.sectionId } }) : null,
    q.questionId ? db.question.findUnique({ where: { id: q.questionId }, select: { source: true } }) : null,
  ]);
  const out: CandidateQuestion = {
    id: q.id,
    position: q.position,
    prompt: q.prompt,
    type: section?.type ?? null,
    topics: section?.topics ?? [],
    difficulty: q.difficulty,
    source: bank?.source === "BANK" ? "BANK" : "AI_GENERATED",
    totalQuestions: interview.maxQuestions,
  };
  return out;
}

export type NextQuestionResult = { done: true; reason: "limit" | "time" } | { done: false; question: CandidateQuestion };

export async function nextQuestion(db: Db, ai: AIProviderManager, interview: Interview, useBank: boolean): Promise<NextQuestionResult> {
  if (interview.status !== "IN_PROGRESS") throw conflict("Intervyu davom etmayapti");
  const asked = await db.interviewQuestion.findMany({
    where: { interviewId: interview.id },
    orderBy: { position: "asc" },
    include: { answer: { include: { evaluations: { orderBy: { createdAt: "desc" }, take: 1 } } } },
  });
  // Re-delivering an unanswered question keeps the call idempotent.
  const open = asked.find((q) => !q.answer);
  if (open) return { done: false, question: await toCandidateQuestion(db, interview, open) };
  if (isTimeUp(interview)) return { done: true, reason: "time" };
  if (asked.length >= interview.maxQuestions) return { done: true, reason: "limit" };

  const sections = await db.interviewSection.findMany({ where: { interviewId: interview.id }, orderBy: { position: "asc" } });
  const template = interview.templateId ? await db.interviewTemplate.findUnique({ where: { id: interview.templateId } }) : null;
  const plan = template ? templateSectionsSchema.safeParse(template.sections) : null;
  const counts = new Map<string, number>();
  for (const q of asked) if (q.sectionId) counts.set(q.sectionId, (counts.get(q.sectionId) ?? 0) + 1);
  const section =
    sections.find((s, i) => (counts.get(s.id) ?? 0) < (plan?.success ? (plan.data[i]?.questionCount ?? 1) : 1)) ?? sections[sections.length - 1];
  if (!section) throw new AppError(409, "NO_SECTIONS", "Intervyuda bo'limlar yo'q");

  const difficulty = clampDifficulty(interview.currentDifficulty);
  const position = asked.length + 1;
  let data: { prompt: string; rubric: Prisma.InputJsonValue; difficulty: number; maxScore: number; questionId: string };

  if (useBank) {
    // The fixed public bank is a fallback for when AI is not configured, not a candidate choice.
    let aiAvailable = true;
    try {
      ai.interviewer();
    } catch (err) {
      if (err instanceof AIError && err.kind === "NOT_CONFIGURED") aiAvailable = false;
      else throw err;
    }
    if (aiAvailable) throw conflict("Zaxira banki faqat AI sozlanmagan bo'lsa ishlatiladi");
    const askedIds = asked.map((q) => q.questionId).filter((x): x is string => !!x);
    const candidates = await db.question.findMany({
      where: { source: "BANK", type: section.type, OR: [{ companyId: null }, { companyId: interview.companyId }], id: { notIn: askedIds } },
    });
    const pick = candidates.sort((a, b) => Math.abs(a.difficulty - difficulty) - Math.abs(b.difficulty - difficulty))[0];
    if (!pick) throw notFound("Zaxira bankida mos savol topilmadi");
    data = { prompt: pick.prompt, rubric: pick.rubric as Prisma.InputJsonValue, difficulty: pick.difficulty, maxScore: pick.maxScore, questionId: pick.id };
  } else {
    const vacancy = interview.vacancyId ? await db.vacancy.findUnique({ where: { id: interview.vacancyId }, select: { requiredTechnologies: true } }) : null;
    const gemini = ai.interviewer();
    const gen = await gemini.generateQuestion({
      type: section.type,
      topics: section.topics,
      level: interview.level,
      targetDifficulty: difficulty,
      requiredTechnologies: vacancy?.requiredTechnologies ?? [],
      previous: asked.map((q) => {
        const ev = q.answer?.evaluations[0];
        return {
          prompt: q.prompt,
          difficulty: q.difficulty,
          scoreRatio: ev?.score != null && ev.maxScore ? ev.score / ev.maxScore : null,
        };
      }),
    });
    const saved = await db.question.create({
      data: {
        companyId: interview.companyId,
        type: section.type,
        topic: gen.topic,
        level: interview.level,
        difficulty: gen.difficulty,
        prompt: gen.prompt,
        rubric: gen.rubric,
        source: "AI_GENERATED",
      },
    });
    data = { prompt: gen.prompt, rubric: gen.rubric, difficulty: gen.difficulty, maxScore: 10, questionId: saved.id };
  }

  try {
    const created = await db.interviewQuestion.create({ data: { interviewId: interview.id, sectionId: section.id, position, ...data } });
    return { done: false, question: await toCandidateQuestion(db, interview, created) };
  } catch (err) {
    // Concurrent request already created this position: return that question.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await db.interviewQuestion.findFirstOrThrow({ where: { interviewId: interview.id, position } });
      return { done: false, question: await toCandidateQuestion(db, interview, existing) };
    }
    throw err;
  }
}

export async function submitAnswer(
  db: Db,
  ai: AIProviderManager,
  interview: Interview,
  input: { interviewQuestionId: string; content: string; format: "TEXT" | "CODE"; language?: string },
) {
  if (interview.status !== "IN_PROGRESS") throw conflict("Intervyu davom etmayapti");
  const question = await db.interviewQuestion.findFirst({ where: { id: input.interviewQuestionId, interviewId: interview.id }, include: { answer: true } });
  if (!question) throw notFound("Savol topilmadi");
  if (question.answer) throw conflict("Bu savolga javob allaqachon berilgan");
  if (isTimeUp(interview)) throw conflict("Intervyu vaqti tugagan. Intervyuni yakunlang");

  // 1. Persist the answer first. It must survive any AI failure.
  let answer;
  try {
    answer = await db.answer.create({
      data: {
        interviewQuestionId: question.id,
        content: input.content,
        format: input.format,
        language: input.format === "CODE" ? (input.language ?? null) : null,
        evaluations: { create: { status: "PENDING" } },
      },
      include: { evaluations: true },
    });
  } catch (err) {
    // Concurrent double submit: the unique interviewQuestionId rejects the second one.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("Bu savolga javob allaqachon berilgan");
    throw err;
  }

  // 2. Evaluate. Candidate code is only sent as text to the evaluator, never executed.
  const result = await runEvaluation(db, ai, answer.evaluations[0]!.id);

  // 3. Adaptive difficulty from the real score only.
  if (result.scoreRatio != null) {
    const delta = result.scoreRatio >= 0.75 ? 1 : result.scoreRatio <= 0.4 ? -1 : 0;
    if (delta !== 0) {
      await db.interview.update({ where: { id: interview.id }, data: { currentDifficulty: clampDifficulty(interview.currentDifficulty + delta) } });
    }
  }
  return { answerId: answer.id, evaluationStatus: result.status };
}

export async function completeInterview(db: Db, ai: AIProviderManager, interview: Interview) {
  if (interview.status === "COMPLETED") throw conflict("Intervyu allaqachon yakunlangan");
  if (interview.status !== "IN_PROGRESS") throw conflict("Intervyu davom etmayapti");
  await db.interview.update({ where: { id: interview.id }, data: { status: "COMPLETED", completedAt: new Date() } });
  const report = await buildReport(db, ai, interview.id);
  const [hr, candidate] = await Promise.all([
    db.companyMembership.findMany({ where: { companyId: interview.companyId, role: { in: ["HR_MANAGER", "TECH_LEAD"] } }, select: { userId: true } }),
    db.user.findUnique({ where: { id: interview.candidateId }, select: { fullName: true } }),
  ]);
  await notify(
    db,
    hr.map((m) => ({
      userId: m.userId,
      companyId: interview.companyId,
      type: "interview.completed",
      title: "Intervyu yakunlandi",
      body: `${candidate?.fullName ?? "Nomzod"} intervyuni yakunladi. Hisobot ko'rib chiqishga tayyor.`,
    })),
  );
  return report;
}
