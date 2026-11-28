import type { FetchLike } from "../src/modules/ai/http.js";

export interface MockAI {
  fetch: FetchLike;
  calls: { provider: "gemini" | "deepseek"; kind: "evaluation" | "other"; url: string; body: string }[];
  /** Score ratio (0..1) the fake evaluator returns. */
  ratio: number;
  /** Behaviour of evaluation calls, whichever provider (Gemini by default, DeepSeek optional) is configured. */
  evaluation: "ok" | "http500" | "malformed" | "requiresReview";
  gemini: "ok" | "http500";
  /** Proctoring frame answer. "http500" and "malformed" simulate failures. */
  frame: Record<string, unknown> | "http500" | "malformed";
  transcript: string | "http500";
  tts: "ok" | "http500";
  questionCounter: number;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const evalOut = (m: MockAI) => ({
  score: Math.round(m.ratio * 10 * 100) / 100,
  maxScore: 10,
  reasoning: "Mock baholash.",
  strengths: ["Aniq"],
  gaps: [],
  limitations: [],
  requiresHumanReview: m.evaluation === "requiresReview",
});

/** Mocked HTTP for Gemini and DeepSeek. No real network is used. */
export function createMockAI(): MockAI {
  const m: MockAI = {
    calls: [],
    ratio: 0.8,
    evaluation: "ok",
    gemini: "ok",
    questionCounter: 0,
    frame: { person_count: { count: 1, confidence: 0.95 }, phone_visible: { value: false, confidence: 0.95 }, candidate_present: { value: true, confidence: 0.95 } },
    transcript: "Bu mock transkripsiya.",
    tts: "ok",
    fetch: async (url, init) => {
      const body = String(init.body ?? "");
      if (url.includes("generativelanguage.googleapis.com")) {
        const wrap = (text: string) => json({ candidates: [{ content: { parts: [{ text }] } }] });
        if (url.endsWith("/interactions")) {
          m.calls.push({ provider: "gemini", kind: "other", url, body });
          if (m.tts === "http500") return json({ error: { status: "INTERNAL", message: "boom" } }, 500);
          const wav = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(480, 1)]).toString("base64");
          return json({ steps: [{ type: "model_output", content: [{ type: "audio", data: wav, mime_type: "audio/wav" }] }] });
        }
        if (url.includes("tts")) {
          m.calls.push({ provider: "gemini", kind: "other", url, body });
          if (m.tts === "http500") return json({ error: "boom" }, 500);
          const pcm = Buffer.alloc(480, 1).toString("base64");
          return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcm } }] } }] });
        }
        if (body.includes('"image/jpeg"')) {
          m.calls.push({ provider: "gemini", kind: "other", url, body });
          if (m.frame === "http500") return json({ error: "boom" }, 500);
          return wrap(m.frame === "malformed" ? "bu JSON emas" : JSON.stringify(m.frame));
        }
        if (body.includes("so'zma-so'z")) {
          m.calls.push({ provider: "gemini", kind: "other", url, body });
          if (m.transcript === "http500") return json({ error: "boom" }, 500);
          return wrap(JSON.stringify({ transcript: m.transcript }));
        }
        const isEval = body.includes("NOMZOD_JAVOBI");
        m.calls.push({ provider: "gemini", kind: isEval ? "evaluation" : "other", url, body });
        if (isEval) {
          if (m.evaluation === "http500") return json({ error: "boom" }, 500);
          if (m.evaluation === "malformed") return json({ candidates: [{ content: { parts: [{ text: "bu JSON emas" }] } }] });
          return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(evalOut(m)) }] } }] });
        }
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
        m.calls.push({ provider: "deepseek", kind: "evaluation", url, body });
        if (m.evaluation === "http500") return json({ error: "boom" }, 500);
        if (m.evaluation === "malformed") return json({ choices: [{ message: { content: "bu JSON emas" } }] });
        return json({ choices: [{ message: { content: JSON.stringify(evalOut(m)) } }] });
      }
      throw new Error(`Unexpected URL in mocked fetch: ${url}`);
    },
  };
  return m;
}
