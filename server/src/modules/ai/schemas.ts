import { z } from "zod";

export const rubricSchema = z
  .array(
    z.object({
      criterion: z.string().min(1).max(300),
      weight: z.number().min(0).max(10).default(1),
      description: z.string().max(1000).default(""),
    }),
  )
  .min(1)
  .max(10);

export const generatedQuestionSchema = z.object({
  prompt: z.string().min(10).max(4000),
  topic: z.string().min(1).max(100),
  difficulty: z.number().int().min(1).max(5),
  rubric: rubricSchema,
});
export type GeneratedQuestion = z.infer<typeof generatedQuestionSchema>;

export const evaluationOutputSchema = z
  .object({
    score: z.number().min(0),
    maxScore: z.number().positive(),
    reasoning: z.string().min(1).max(4000),
    strengths: z.array(z.string().max(500)).max(10),
    gaps: z.array(z.string().max(500)).max(10),
    limitations: z.array(z.string().max(500)).max(10),
    requiresHumanReview: z.boolean(),
  })
  .refine((v) => v.score <= v.maxScore, { message: "score must not exceed maxScore" });
export type EvaluationOutput = z.infer<typeof evaluationOutputSchema>;

export const narrativeSchema = z.object({
  narrative: z.string().min(1).max(6000),
  limitations: z.array(z.string().max(500)).max(10),
});
export type NarrativeOutput = z.infer<typeof narrativeSchema>;

export interface QuestionContext {
  type: "PROGRAMMING" | "ALGORITHMS" | "DATABASE";
  topics: string[];
  level: "JUNIOR" | "MIDDLE" | "SENIOR";
  targetDifficulty: number;
  requiredTechnologies: string[];
  previous: { prompt: string; difficulty: number; answerSummary?: string; scoreRatio?: number | null }[];
}

export interface EvaluationInput {
  prompt: string;
  rubric: unknown;
  answer: string;
  format: "TEXT" | "CODE";
  language?: string | null;
  maxScore: number;
}

export interface NarrativeInput {
  level: string;
  sections: { type: string; score: number | null; maxScore: number; answered: number; evaluated: number }[];
  overallScore: number | null;
  evaluationSummaries: { prompt: string; score: number | null; maxScore: number | null; reasoning: string | null }[];
}

const unit = z.number().min(0).max(1);

/** Strict answer of the proctoring frame check. Nothing about identity, emotion, gaze or appearance. */
export const frameAnalysisSchema = z.object({
  person_count: z.object({ count: z.number().int().min(0).max(20), confidence: unit }),
  phone_visible: z.object({ value: z.boolean(), confidence: unit }),
  candidate_present: z.object({ value: z.boolean(), confidence: unit }),
});
export type FrameAnalysis = z.infer<typeof frameAnalysisSchema>;

export const transcriptSchema = z.object({ transcript: z.string().max(20000) });
