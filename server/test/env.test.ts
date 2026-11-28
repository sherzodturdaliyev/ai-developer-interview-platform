import { describe, expect, it } from "vitest";
import { EnvValidationError, parseEnv } from "../src/modules/common/env.js";

const valid = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
};

describe("env validation", () => {
  it("accepts a minimal valid env and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.DEEPSEEK_BASE_URL).toBe("https://api.deepseek.com");
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.DEEPSEEK_API_KEY).toBeUndefined();
    expect(env.GEMINI_MODEL).toBe("gemini-3.5-flash");
    expect(env.AI_INTERVIEW_PROVIDER).toBe("gemini");
    expect(env.AI_EVALUATION_PROVIDER).toBe("gemini");
  });

  it("applies recording defaults and rejects partial S3 settings", () => {
    const env = parseEnv(valid);
    expect(env.RECORDING_MAX_MB).toBe(40);
    expect(env.RECORDING_RETENTION_DAYS).toBe(14);
    expect(env.GEMINI_TTS_MODEL).toBe("gemini-3.8-flash-tts");
    expect(env.GEMINI_FALLBACK_MODELS).toEqual(["gemini-flash-latest", "gemini-3.1-flash-lite"]);
    expect(parseEnv({ ...valid, GEMINI_FALLBACK_MODELS: " a, b ,," }).GEMINI_FALLBACK_MODELS).toEqual(["a", "b"]);
    expect(parseEnv({ ...valid, GEMINI_FALLBACK_MODELS: "" }).GEMINI_FALLBACK_MODELS).toEqual([]);
    expect(() => parseEnv({ ...valid, S3_BUCKET: "b" })).toThrow(EnvValidationError);
    expect(parseEnv({ ...valid, S3_ENDPOINT: "https://x", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" }).S3_BUCKET).toBe("b");
  });

  it("treats empty optional keys as undefined", () => {
    expect(parseEnv({ ...valid, GEMINI_API_KEY: "" }).GEMINI_API_KEY).toBeUndefined();
  });

  it("reports every problem with a clear message", () => {
    try {
      parseEnv({ JWT_ACCESS_SECRET: "short", PORT: "abc" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      const msg = (err as Error).message;
      expect(msg).toContain("DATABASE_URL");
      expect(msg).toContain("JWT_ACCESS_SECRET must be at least 32 characters");
      expect(msg).toContain("JWT_REFRESH_SECRET");
      expect(msg).toContain("PORT");
    }
  });

  it("rejects a non-postgres DATABASE_URL", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: "mysql://x" })).toThrow(/postgresql/);
  });
});

describe("deployment env", () => {
  it("parses CORS_ORIGINS and SEED_ON_START", () => {
    const env = parseEnv({ ...valid, CORS_ORIGINS: "https://a.example/, https://b.example", SEED_ON_START: "true" });
    expect(env.CORS_ORIGINS).toEqual(["https://a.example", "https://b.example"]);
    expect(env.SEED_ON_START).toBe(true);
    const def = parseEnv(valid);
    expect(def.CORS_ORIGINS).toEqual([]);
    expect(def.SEED_ON_START).toBe(false);
  });
});

describe("secret validation", () => {
  it("requires different access and refresh secrets", () => {
    expect(() => parseEnv({ ...valid, JWT_REFRESH_SECRET: valid.JWT_ACCESS_SECRET })).toThrow(/must differ/);
  });

  it("rejects the .env.example placeholders in production only", () => {
    const placeholder = { ...valid, JWT_ACCESS_SECRET: "change-me-access-secret-at-least-32-chars", JWT_REFRESH_SECRET: "change-me-refresh-secret-at-least-32-chars" };
    expect(() => parseEnv({ ...placeholder, NODE_ENV: "production" })).toThrow(/placeholder/);
    expect(parseEnv({ ...placeholder, NODE_ENV: "development" }).NODE_ENV).toBe("development");
  });
});
