import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v : undefined));

const csv = (fallback: string) =>
  z
    .string()
    .optional()
    .transform((v) =>
      (v === undefined ? fallback : v)
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean),
    );

const isPlaceholder = (v: string) => /^change-?me/i.test(v);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string({ required_error: "DATABASE_URL is required" })
    .min(1, "DATABASE_URL is required")
    .refine((v) => /^postgres(ql)?:\/\//.test(v), "DATABASE_URL must be a postgresql:// URL"),
  JWT_ACCESS_SECRET: z
    .string({ required_error: "JWT_ACCESS_SECRET is required" })
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_REFRESH_SECRET: z
    .string({ required_error: "JWT_REFRESH_SECRET is required" })
    .min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("7d"),
  GEMINI_API_KEY: optionalString,
  GEMINI_MODEL: z.string().default("gemini-3.5-flash"),
  // Tried in order after GEMINI_MODEL (text, vision, transcription) on 404, 429, 5xx or timeout.
  GEMINI_FALLBACK_MODELS: csv("gemini-flash-latest,gemini-3.1-flash-lite"),
  // Only Gemini is used for questions. Evaluation defaults to Gemini too, so GEMINI_API_KEY is the only key needed.
  AI_INTERVIEW_PROVIDER: z.literal("gemini").default("gemini"),
  AI_EVALUATION_PROVIDER: z.enum(["gemini", "deepseek"]).default("gemini"),
  DEEPSEEK_API_KEY: optionalString,
  DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),
  DEEPSEEK_MODEL: z.string().default("deepseek-chat"),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(25000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  AI_RETRY_DELAY_MS: z.coerce.number().int().min(0).default(500),
  GEMINI_TTS_MODEL: z.string().default("gemini-3.8-flash-tts"),
  GEMINI_TTS_FALLBACK_MODELS: csv("gemini-3.8-flash-lite-tts,gemini-2.5-flash-preview-tts"),
  // Video recording. S3-compatible storage (for example Cloudflare R2) is used only when all four required S3_* values are set.
  // Otherwise chunks are stored in Postgres with the limits below.
  S3_ENDPOINT: optionalString,
  S3_BUCKET: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  S3_REGION: z.string().default("auto"),
  S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  RECORDING_MAX_MB: z.coerce.number().positive().default(40),
  RECORDING_VIDEO_BITRATE: z.coerce.number().int().positive().default(400000),
  RECORDING_RETENTION_DAYS: z.coerce.number().positive().default(14),
  RECORDING_PURGE_INTERVAL_MIN: z.coerce.number().positive().default(60),
  // AI proctoring (advisory flags for human review). Model defaults to GEMINI_MODEL.
  PROCTORING_MODEL: optionalString,
  PROCTORING_MAX_FRAMES: z.coerce.number().int().positive().default(60),
  PROCTORING_MIN_INTERVAL_SEC: z.coerce.number().min(0).default(15),
  PROCTORING_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.7),
  DEEPGRAM_API_KEY: optionalString,
  ELEVENLABS_API_KEY: optionalString,
  // Comma-separated origins allowed for cross-origin API calls. Empty means same-origin only.
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((o) => o.trim().replace(/\/+$/, ""))
        .filter(Boolean),
    ),
  // When "true", the idempotent seed runs at server start (demo data).
  SEED_ON_START: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(20),
}).superRefine((env, ctx) => {
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    ctx.addIssue({ code: "custom", path: ["JWT_REFRESH_SECRET"], message: "JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET" });
  }
  const s3 = [env.S3_ENDPOINT, env.S3_BUCKET, env.S3_ACCESS_KEY_ID, env.S3_SECRET_ACCESS_KEY];
  if (s3.some(Boolean) && !s3.every(Boolean)) {
    ctx.addIssue({ code: "custom", path: ["S3_ENDPOINT"], message: "S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together" });
  }
  if (env.NODE_ENV === "production") {
    for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const) {
      if (isPlaceholder(env[key])) ctx.addIssue({ code: "custom", path: [key], message: `${key} is a placeholder value. Generate a random secret` });
    }
  }
});

export type Env = z.infer<typeof schema>;

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "EnvValidationError";
  }
}

export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
  return result.data;
}
