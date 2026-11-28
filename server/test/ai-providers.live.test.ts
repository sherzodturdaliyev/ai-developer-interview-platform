// LIVE tests: call the real Gemini and DeepSeek APIs. They are skipped unless the keys are set,
// so they never run in CI or offline. Run with GEMINI_API_KEY / DEEPSEEK_API_KEY exported.
import { describe, expect, it } from "vitest";
import { AIProviderManager } from "../src/modules/ai/providers.js";
import { parseEnv } from "../src/modules/common/env.js";

const env = parseEnv({
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://x:x@localhost:5432/x_test",
  JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdef0123",
  JWT_REFRESH_SECRET: "test-refresh-secret-0123456789abcdef012",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
  DEEPSEEK_BASE_URL: process.env.DEEPSEEK_BASE_URL,
  DEEPSEEK_MODEL: process.env.DEEPSEEK_MODEL,
});
const ai = new AIProviderManager(env);

describe.skipIf(!process.env.GEMINI_API_KEY)("Gemini live", () => {
  it("generates a schema-valid question", async () => {
    const q = await ai.interviewer().generateQuestion({ type: "PROGRAMMING", topics: ["JavaScript"], level: "MIDDLE", targetDifficulty: 3, requiredTechnologies: ["Node.js"], previous: [] });
    expect(q.prompt.length).toBeGreaterThan(10);
  });
});

describe.skipIf(!process.env.DEEPSEEK_API_KEY)("DeepSeek live", () => {
  it("evaluates an answer with a schema-valid result", async () => {
    const r = await ai.evaluator().evaluate({ prompt: "Closure nima?", rubric: [{ criterion: "Ta'rif", weight: 1 }], answer: "Funksiya va uning leksik muhiti.", format: "TEXT", maxScore: 10 });
    expect(r.score).toBeLessThanOrEqual(r.maxScore);
  });
});
