import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callJson, MAX_RETRY_AFTER_MS, parseRetryAfter, type AIFailureLog } from "../src/modules/ai/http.js";
import type { QuestionContext } from "../src/modules/ai/schemas.js";
import { AIError } from "../src/modules/ai/errors.js";
import { GeminiMediaProvider, GeminiProvider, normalizeAudioMime } from "../src/modules/ai/providers.js";

describe("Retry-After handling", () => {
  it("parses seconds and caps long waits", () => {
    expect(parseRetryAfter("2")).toBe(2000);
    expect(parseRetryAfter("600")).toBe(MAX_RETRY_AFTER_MS);
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });

  it("waits for Retry-After after a 429 and then succeeds", async () => {
    let calls = 0;
    const started = Date.now();
    const out = await callJson(
      { provider: "gemini", timeoutMs: 1000, maxRetries: 1, retryDelayMs: 1 },
      async () => (++calls === 1 ? new Response("{}", { status: 429, headers: { "retry-after": "0.2" } }) : new Response(JSON.stringify({ t: '{"ok":true}' }))),
      () => ({ url: "http://x", init: {} }),
      (b) => (b as { t: string }).t,
      z.object({ ok: z.boolean() }),
    );
    expect(out).toEqual({ ok: true });
    expect(calls).toBe(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(190);
  });
});

describe("failure logging and model fallback", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const q = { prompt: "Massivni teskari aylantiring?", topic: "T", difficulty: 2, rubric: [{ criterion: "c", weight: 1, description: "d" }] };
  const ok = () => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(q) }] } }] });
  const ctx: QuestionContext = { type: "ALGORITHMS", topics: [], level: "JUNIOR", targetDifficulty: 2, requiredTechnologies: [], previous: [] };
  const opts = (onFailure: (f: AIFailureLog) => void) => ({ provider: "gemini", timeoutMs: 200, maxRetries: 1, retryDelayMs: 0, onFailure });

  it("logs status, Google error status, attempt and latency without secrets or prompts", async () => {
    const logs: AIFailureLog[] = [];
    const provider = new GeminiProvider(
      ["m1"],
      "AIzaSECRETKEY1234567890",
      async () => json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for AIzaSECRETKEY1234567890" } }, 429),
      opts((f) => logs.push(f)),
    );
    await expect(provider.generateQuestion({ ...ctx, topics: ["SECRET-TOPIC"] })).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ provider: "gemini", operation: "generateQuestion", model: "m1", httpStatus: 429, errorStatus: "RESOURCE_EXHAUSTED", attempt: 1 });
    expect(logs[1]!.attempt).toBe(2);
    expect(typeof logs[0]!.latencyMs).toBe("number");
    const text = JSON.stringify(logs);
    expect(text).not.toContain("AIzaSECRETKEY");
    expect(text).not.toContain("SECRET-TOPIC");
  });

  it("default logger writes one structured warn line per failed attempt", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const provider = new GeminiProvider(["m1"], "k", async () => json({ error: { status: "NOT_FOUND", message: "model not found" } }, 404), {
        provider: "gemini", timeoutMs: 200, maxRetries: 2, retryDelayMs: 0,
      });
      await expect(provider.generateQuestion(ctx)).rejects.toBeInstanceOf(AIError);
      expect(warn).toHaveBeenCalledTimes(1); // 404 is not retried on the same model
      const line = JSON.parse(String(warn.mock.calls[0]![0]));
      expect(line).toMatchObject({ level: "warn", event: "ai_call_failed", httpStatus: 404, errorStatus: "NOT_FOUND", model: "m1" });
    } finally {
      warn.mockRestore();
    }
  });

  it("falls back on 404, 429 and 503 and reports the model that answered", async () => {
    const seen: string[] = [];
    const statuses: Record<string, number> = { m1: 404, m2: 503 };
    const provider = new GeminiProvider(
      ["m1", "m2", "m3"],
      "k",
      async (url) => {
        const model = /models\/([^:]+):/.exec(url)![1]!;
        seen.push(model);
        return statuses[model] ? json({ error: { status: "X", message: "x" } }, statuses[model]) : ok();
      },
      opts(() => {}),
    );
    expect(provider.model).toBe("m1");
    await expect(provider.generateQuestion(ctx)).resolves.toMatchObject({ prompt: "Massivni teskari aylantiring?" });
    expect(seen).toEqual(["m1", "m2", "m2", "m3"]);
    expect(provider.model).toBe("m3");
  });

  it("does not fall back on 400 or 403 and gives up after the last model", async () => {
    const seen: string[] = [];
    const bad = new GeminiProvider(["m1", "m2"], "k", async (url) => (seen.push(url), json({ error: { status: "INVALID_ARGUMENT" } }, 400)), opts(() => {}));
    await expect(bad.generateQuestion(ctx)).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(seen).toHaveLength(1);
    const down = new GeminiProvider(["m1", "m2"], "k", async () => json({ error: {} }, 503), opts(() => {}));
    await expect(down.generateQuestion(ctx)).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(down.model).toBe("m1");
  });

  it("falls back after a timeout without retrying the slow model", async () => {
    const seen: string[] = [];
    const logs: AIFailureLog[] = [];
    const provider = new GeminiProvider(
      ["slow", "fast"],
      "k",
      (url, init) => {
        seen.push(/models\/([^:]+):/.exec(url)![1]!);
        if (url.includes("slow")) return new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
        return Promise.resolve(ok());
      },
      { ...opts((f) => logs.push(f)), timeoutMs: 50 },
    );
    await provider.generateQuestion(ctx);
    expect(seen).toEqual(["slow", "fast"]);
    expect(logs[0]!.message).toContain("timeout");
    expect(provider.model).toBe("fast");
  });

  it("uses the Interactions API for 3.8 TTS and generateContent speechConfig for older models", async () => {
    const calls: { url: string; body: any }[] = [];
    const media = new GeminiMediaProvider(
      ["gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts"],
      "k",
      async (url, init) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        if (url.endsWith("/interactions")) return json({ error: { status: "UNAVAILABLE" } }, 503);
        return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: Buffer.alloc(10).toString("base64") } }] } }] });
      },
      opts(() => {}),
    );
    const wav = await media.synthesize("Salom");
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(calls[0]!.url.endsWith("/v1beta/interactions")).toBe(true);
    expect(calls[0]!.body.input[0].content[0].text).toBe("Salom");
    const legacy = calls.at(-1)!;
    expect(legacy.url).toContain("/models/gemini-2.5-flash-preview-tts:generateContent");
    expect(legacy.body.generationConfig.responseModalities).toEqual(["AUDIO"]);
    expect(legacy.body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Kore");
    expect(media.model).toBe("gemini-2.5-flash-preview-tts");
  });

  it("normalizes browser audio MIME types", () => {
    expect(normalizeAudioMime("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(normalizeAudioMime("audio/mp4")).toBe("audio/m4a");
    expect(normalizeAudioMime("video/webm")).toBe("audio/webm");
  });
});
