import type { Prisma } from "@prisma/client";
import type { Db } from "../common/db.js";
import { AIError } from "../ai/errors.js";
import type { AIProviderManager } from "../ai/providers.js";

export const clampDifficulty = (n: number) => Math.max(1, Math.min(5, n));

export interface EvaluateResult {
  status: "PENDING" | "COMPLETED" | "FAILED" | "REQUIRES_REVIEW";
  scoreRatio: number | null;
}

/**
 * Runs the evaluator for one Evaluation row. The answer is already stored, so a failure here
 * only changes the evaluation status. No score is ever made up: PENDING and FAILED carry none.
 */
export async function runEvaluation(db: Db, ai: AIProviderManager, evaluationId: string): Promise<EvaluateResult> {
  const ev = await db.evaluation.findUniqueOrThrow({
    where: { id: evaluationId },
    include: { answer: { include: { interviewQuestion: true } } },
  });
  const { answer } = ev;
  const q = answer.interviewQuestion;
  try {
    const evaluator = ai.evaluator();
    const out = await evaluator.evaluate({
      prompt: q.prompt,
      rubric: q.rubric,
      answer: answer.content,
      format: answer.format,
      language: answer.language,
      maxScore: q.maxScore,
    });
    // Normalize in case the provider answered on another scale.
    const score = Math.round((out.score / out.maxScore) * q.maxScore * 100) / 100;
    const status = out.requiresHumanReview ? "REQUIRES_REVIEW" : "COMPLETED";
    await db.evaluation.update({
      where: { id: ev.id },
      data: {
        status,
        score,
        maxScore: q.maxScore,
        reasoning: out.reasoning,
        strengths: out.strengths,
        gaps: out.gaps,
        limitations: out.limitations,
        requiresHumanReview: out.requiresHumanReview,
        provider: evaluator.provider,
        model: evaluator.model,
        errorMessage: null,
        attempts: { increment: 1 },
      },
    });
    return { status, scoreRatio: q.maxScore > 0 ? score / q.maxScore : null };
  } catch (err) {
    const notConfigured = err instanceof AIError && err.kind === "NOT_CONFIGURED";
    const message = err instanceof AIError ? err.internal : "Unexpected evaluation error";
    if (!(err instanceof AIError)) console.error("Evaluation error:", err);
    const status = notConfigured ? "PENDING" : "FAILED";
    await db.evaluation.update({
      where: { id: ev.id },
      data: {
        status,
        score: null,
        maxScore: null,
        errorMessage: message.slice(0, 500),
        attempts: { increment: notConfigured ? 0 : 1 },
      } satisfies Prisma.EvaluationUpdateInput,
    });
    return { status, scoreRatio: null };
  }
}
