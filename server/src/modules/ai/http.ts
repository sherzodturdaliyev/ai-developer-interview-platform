import type { ZodType, ZodTypeDef } from "zod";
import { AIError } from "./errors.js";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface CallOptions {
  provider: string;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
}

export const MAX_RETRY_AFTER_MS = 5000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Honors a numeric Retry-After header, capped so a request is never held open for long. */
export function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(trimmed);
}

/**
 * Calls a provider, parses its text output as JSON and validates it with Zod.
 * Network errors, timeouts, 429/5xx and malformed output are retried a bounded number of times.
 * 4xx errors (other than 429) are not retried. Failure never yields a made-up result.
 */
export async function callJson<T>(
  opts: CallOptions,
  fetchImpl: FetchLike,
  request: () => { url: string; init: RequestInit },
  readText: (body: unknown) => string | undefined,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<T> {
  let lastError = "unknown";
  let retryAfterMs: number | null = null;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    if (attempt > 0 && opts.retryDelayMs > 0) await sleep(retryAfterMs ?? opts.retryDelayMs * attempt);
    retryAfterMs = null;
    const { url, init } = request();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        if (res.status === 429 || res.status >= 500) {
          retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
          continue;
        }
        throw new AIError("UNAVAILABLE", opts.provider, lastError);
      }
      const body: unknown = await res.json();
      const text = readText(body);
      if (!text) {
        lastError = "empty provider output";
        continue;
      }
      const parsed = schema.safeParse(extractJson(text));
      if (!parsed.success) {
        lastError = `invalid output: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`;
        continue;
      }
      return parsed.data;
    } catch (err) {
      if (err instanceof AIError) throw err;
      lastError = err instanceof Error ? `${err.name}: ${err.message}` : "request failed";
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AIError("UNAVAILABLE", opts.provider, lastError);
}

/**
 * Like callJson but for responses that are not JSON text (for example synthesized audio).
 * `parse` returns the result or undefined when the body has no usable output (retried).
 */
export async function callRaw<T>(
  opts: CallOptions,
  fetchImpl: FetchLike,
  request: () => { url: string; init: RequestInit },
  parse: (body: unknown) => T | undefined,
): Promise<T> {
  let lastError = "unknown";
  let retryAfterMs: number | null = null;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    if (attempt > 0 && opts.retryDelayMs > 0) await sleep(retryAfterMs ?? opts.retryDelayMs * attempt);
    retryAfterMs = null;
    const { url, init } = request();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        if (res.status === 429 || res.status >= 500) {
          retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
          continue;
        }
        throw new AIError("UNAVAILABLE", opts.provider, lastError);
      }
      const out = parse(await res.json());
      if (out === undefined) {
        lastError = "empty provider output";
        continue;
      }
      return out;
    } catch (err) {
      if (err instanceof AIError) throw err;
      lastError = err instanceof Error ? `${err.name}: ${err.message}` : "request failed";
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AIError("UNAVAILABLE", opts.provider, lastError);
}
