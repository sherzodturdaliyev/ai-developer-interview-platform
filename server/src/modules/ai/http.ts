import type { ZodType, ZodTypeDef } from "zod";
import { AIError } from "./errors.js";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** One failed provider attempt. Contains no key, request body, prompt, answer, audio or image. */
export interface AIFailureLog {
  provider: string;
  operation: string;
  model: string;
  httpStatus: number | null;
  errorStatus: string | null;
  message: string;
  attempt: number;
  latencyMs: number;
}

export interface CallOptions {
  provider: string;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
  /** Used only for log lines, for example "generateQuestion". */
  operation?: string;
  model?: string;
  /** Do not retry the same model after a timeout (used when a fallback model exists). */
  noRetryOnTimeout?: boolean;
  /** Defaults to a structured console.warn line. */
  onFailure?: (f: AIFailureLog) => void;
}

export const MAX_RETRY_AFTER_MS = 5000;
const MAX_LOG_MESSAGE = 200;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function defaultFailureLogger(f: AIFailureLog): void {
  console.warn(JSON.stringify({ level: "warn", event: "ai_call_failed", ...f }));
}

/** Removes anything that looks like an API key and shortens the text. */
export function sanitizeLogText(text: string): string {
  return text.replace(/AIza[\w-]{10,}/g, "[redacted]").replace(/\s+/g, " ").trim().slice(0, MAX_LOG_MESSAGE);
}

/** Reads Google's `{error:{status,message}}` or an OpenAI style `{error:{type,message}}` body, never throws. */
export async function readErrorBody(res: Response): Promise<{ errorStatus: string | null; message: string }> {
  try {
    const text = (await res.text()).slice(0, 4000);
    try {
      const err = (JSON.parse(text) as { error?: { status?: unknown; type?: unknown; message?: unknown } | string })?.error;
      if (typeof err === "string") return { errorStatus: null, message: sanitizeLogText(err) };
      const status = typeof err?.status === "string" ? err.status : typeof err?.type === "string" ? err.type : null;
      return { errorStatus: status, message: sanitizeLogText(typeof err?.message === "string" ? err.message : "") };
    } catch {
      return { errorStatus: null, message: sanitizeLogText(text) };
    }
  } catch {
    return { errorStatus: null, message: "" };
  }
}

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

type Handled<T> = { ok: true; value: T } | { ok: false; retry: string };

const fallbackStatus = (s: number) => s === 404 || s === 429 || s >= 500;

/**
 * Shared retry loop. `handle` turns a successful HTTP body into a result, or returns
 * `{ ok: false, retry: reason }` for unusable output. Network errors, timeouts, 429/5xx and unusable output
 * are retried a bounded number of times. Other 4xx errors are not retried. Failure never yields a made-up result.
 */
async function execute<T>(
  opts: CallOptions,
  fetchImpl: FetchLike,
  request: () => { url: string; init: RequestInit },
  handle: (body: unknown) => Handled<T>,
): Promise<T> {
  const log = opts.onFailure ?? defaultFailureLogger;
  let lastError = "unknown";
  let lastStatus: number | undefined;
  let lastFallback = false;
  let retryAfterMs: number | null = null;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    if (attempt > 0 && opts.retryDelayMs > 0) await sleep(retryAfterMs ?? opts.retryDelayMs * attempt);
    retryAfterMs = null;
    const { url, init } = request();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    const started = Date.now();
    let httpStatus: number | null = null;
    let errorStatus: string | null = null;
    let stop = false;
    const fail = (message: string) => {
      lastError = message;
      log({
        provider: opts.provider,
        operation: opts.operation ?? "call",
        model: opts.model ?? "unknown",
        httpStatus,
        errorStatus,
        message,
        attempt: attempt + 1,
        latencyMs: Date.now() - started,
      });
    };
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        httpStatus = res.status;
        lastStatus = res.status;
        lastFallback = fallbackStatus(res.status);
        const body = await readErrorBody(res);
        errorStatus = body.errorStatus;
        fail(`HTTP ${res.status}${body.errorStatus ? ` ${body.errorStatus}` : ""}${body.message ? `: ${body.message}` : ""}`);
        if (res.status === 429 || res.status >= 500) {
          retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
          continue;
        }
        stop = true;
      } else {
        httpStatus = res.status;
        const out = handle(await res.json());
        if (out.ok) return out.value;
        lastFallback = false;
        fail(out.retry);
      }
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      lastFallback = true;
      fail(timedOut ? `timeout after ${opts.timeoutMs} ms` : err instanceof Error ? `${err.name}: ${sanitizeLogText(err.message)}` : "request failed");
      if (timedOut && opts.noRetryOnTimeout) stop = true;
    } finally {
      clearTimeout(timer);
    }
    if (stop) break;
  }
  throw new AIError("UNAVAILABLE", opts.provider, lastError, { httpStatus: lastStatus, fallbackEligible: lastFallback });
}

/** Calls a provider, parses its text output as JSON and validates it with Zod. */
export function callJson<T>(
  opts: CallOptions,
  fetchImpl: FetchLike,
  request: () => { url: string; init: RequestInit },
  readText: (body: unknown) => string | undefined,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<T> {
  return execute(opts, fetchImpl, request, (body) => {
    const text = readText(body);
    if (!text) return { ok: false, retry: "empty provider output" };
    let json: unknown;
    try {
      json = extractJson(text);
    } catch {
      return { ok: false, retry: "output is not valid JSON" };
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, retry: `invalid output: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
    }
    return { ok: true, value: parsed.data };
  });
}

/**
 * Like callJson but for responses that are not JSON text (for example synthesized audio).
 * `parse` returns the result or undefined when the body has no usable output (retried).
 */
export function callRaw<T>(
  opts: CallOptions,
  fetchImpl: FetchLike,
  request: () => { url: string; init: RequestInit },
  parse: (body: unknown) => T | undefined,
): Promise<T> {
  return execute(opts, fetchImpl, request, (body) => {
    const out = parse(body);
    return out === undefined ? { ok: false, retry: "empty provider output" } : { ok: true, value: out };
  });
}

/**
 * Runs `run` with each model in turn. Moves to the next model only when the failure is fallback eligible
 * (404, 429, 5xx, timeout, network error). Returns the model that produced the result.
 */
export async function withModelFallback<T>(models: string[], run: (model: string) => Promise<T>): Promise<{ value: T; model: string }> {
  let last: unknown;
  for (const model of models) {
    try {
      return { value: await run(model), model };
    } catch (err) {
      last = err;
      if (!(err instanceof AIError) || !err.fallbackEligible) throw err;
    }
  }
  throw last;
}
