import { describe, expect, it } from "vitest";
import { z } from "zod";
import { callJson, MAX_RETRY_AFTER_MS, parseRetryAfter } from "../src/modules/ai/http.js";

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
