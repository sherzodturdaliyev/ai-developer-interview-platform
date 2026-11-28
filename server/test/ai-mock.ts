import type { FetchLike } from "../src/modules/ai/http.js";

export interface MockAI {
  fetch: FetchLike;
  calls: { provider: "gemini" | "deepseek"; url: string; body: string }[];
  /** Score ratio (0..1) the fake DeepSeek returns. */
  ratio: number;
  /** "ok" | "http500" | "malformed" | "requiresReview" */
  deepseek: "ok" | "http500" | "malformed" | "requiresReview";
  gemini: "ok" | "http500";
  questionCounter: number;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Mocked HTTP for Gemini and DeepSeek. No real network is used. */
export function createMockAI(): MockAI {
  const m: MockAI = {
    calls: [],
    ratio: 0.8,
    deepseek: "ok",
    gemini: "ok",
    questionCounter: 0,
    fetch: async (url, init) => {
      const body = String(init.body ?? "");
      if (url.includes("generativelanguage.googleapis.com")) {
        m.calls.push({ provider: "gemini", url, body });
        if (m.gemini === "http500") return json({ error: "boom" }, 500);
        const isNarrative = body.includes("hisobotini yozuvchi");
        const out = isNarrative
          ? { narrative: "Nomzod asosiy mavzularda yaxshi natija ko'rsatdi.", limitations: ["Faqat matnli javoblar baholandi."] }
          : {
              prompt: `Mock savol raqami ${++m.questionCounter}: massivni qanday teskari aylantirasiz?`,
              topic: "Arrays",
              difficulty: Number(/Maqsadli qiyinlik \(1-5\): (\d)/.exec(body)?.[1] ?? 2),
              rubric: [{ criterion: "To'g'rilik", weight: 2, description: "Yechim to'g'ri ishlaydi" }],
            };
        return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
      }
      if (url.endsWith("/chat/completions")) {
        m.calls.push({ provider: "deepseek", url, body });
        if (m.deepseek === "http500") return json({ error: "boom" }, 500);
        if (m.deepseek === "malformed") return json({ choices: [{ message: { content: "bu JSON emas" } }] });
        const out = {
          score: Math.round(m.ratio * 10 * 100) / 100,
          maxScore: 10,
          reasoning: "Mock baholash.",
          strengths: ["Aniq"],
          gaps: [],
          limitations: [],
          requiresHumanReview: m.deepseek === "requiresReview",
        };
        return json({ choices: [{ message: { content: JSON.stringify(out) } }] });
      }
      throw new Error(`Unexpected URL in mocked fetch: ${url}`);
    },
  };
  return m;
}
