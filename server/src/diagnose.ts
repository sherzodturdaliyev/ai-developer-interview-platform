import { GeminiMediaProvider, GeminiProvider, modelChain, pcmToWav } from "./modules/ai/providers.js";
import { AIError } from "./modules/ai/errors.js";
import type { AIFailureLog } from "./modules/ai/http.js";
import { parseEnv } from "./modules/common/env.js";

// Minimal live check of every configured Gemini model. Prints status per model and operation.
// It never prints the API key, request bodies or model output. Usage: npm run ai:check
const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";

type Result = { op: string; model: string; ok: boolean; ms: number; detail: string };

async function main() {
  const env = parseEnv();
  if (!env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set");
    process.exit(2);
  }
  const key = env.GEMINI_API_KEY;
  const results: Result[] = [];
  const base = { provider: "gemini", timeoutMs: env.AI_TIMEOUT_MS, maxRetries: 0, retryDelayMs: 0 };
  const fetchImpl = (url: string, init: RequestInit) => fetch(url, init);

  async function check(op: string, model: string, run: (onFailure: (f: AIFailureLog) => void) => Promise<void>) {
    const started = Date.now();
    let failure: AIFailureLog | undefined;
    try {
      await run((f) => (failure = f));
      results.push({ op, model, ok: true, ms: Date.now() - started, detail: "ok" });
    } catch (err) {
      const f = failure as AIFailureLog | undefined;
      const detail = f ? `HTTP ${f.httpStatus ?? "-"} ${f.errorStatus ?? ""} ${f.message}`.trim() : err instanceof AIError ? err.internal : "failed";
      results.push({ op, model, ok: false, ms: Date.now() - started, detail });
    }
  }

  const textModels = modelChain(env.GEMINI_MODEL, env.GEMINI_FALLBACK_MODELS);
  const visionModels = env.PROCTORING_MODEL ? modelChain(env.PROCTORING_MODEL, []) : [];
  for (const model of textModels) {
    await check("text-json", model, async (onFailure) => {
      const p = new GeminiProvider([model], key, fetchImpl, { ...base, onFailure });
      await callJsonProbe(p);
    });
    await check("vision", model, async (onFailure) => {
      await new GeminiMediaProvider([model], key, fetchImpl, { ...base, onFailure }).analyzeFrame(Buffer.from(TINY_PNG, "base64"), "image/png");
    });
    await check("transcribe", model, async (onFailure) => {
      const silence = pcmToWav(Buffer.alloc(16000 * 2), 16000);
      await new GeminiMediaProvider([model], key, fetchImpl, { ...base, onFailure }).transcribe(silence.toString("base64"), "audio/wav", "uz");
    });
  }
  for (const model of visionModels.filter((m) => !textModels.includes(m))) {
    await check("vision", model, async (onFailure) => {
      await new GeminiMediaProvider([model], key, fetchImpl, { ...base, onFailure }).analyzeFrame(Buffer.from(TINY_PNG, "base64"), "image/png");
    });
  }
  for (const model of modelChain(env.GEMINI_TTS_MODEL, env.GEMINI_TTS_FALLBACK_MODELS)) {
    await check("tts", model, async (onFailure) => {
      await new GeminiMediaProvider([model], key, fetchImpl, { ...base, onFailure }).synthesize("Salom");
    });
  }

  for (const r of results) console.log(`${r.ok ? "OK  " : "FAIL"} ${r.op.padEnd(10)} ${r.model.padEnd(32)} ${String(r.ms).padStart(6)} ms  ${r.ok ? "" : r.detail}`);
  process.exit(results.some((r) => !r.ok) ? 1 : 0);
}

// Uses the same JSON mode as question generation, with a trivial prompt.
async function callJsonProbe(p: GeminiProvider) {
  await p.generateQuestion({ type: "ALGORITHMS", topics: ["arrays"], level: "JUNIOR", targetDifficulty: 1, requiredTechnologies: [], previous: [] });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "diagnostic failed");
  process.exit(1);
});
