import supertest from "supertest";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { createApp } from "../src/app.js";
import { createDb } from "../src/modules/common/db.js";
import { parseEnv, type Env } from "../src/modules/common/env.js";

export function testEnv(overrides: Record<string, string> = {}): Env {
  return parseEnv({
    NODE_ENV: "test",
    DATABASE_URL: process.env.TEST_DATABASE_URL!,
    JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdef0123",
    JWT_REFRESH_SECRET: "test-refresh-secret-0123456789abcdef012",
    GEMINI_FALLBACK_MODELS: "",
    GEMINI_TTS_FALLBACK_MODELS: "",
    RATE_LIMIT_MAX: "10000",
    RATE_LIMIT_AUTH_MAX: "10000",
    ...overrides,
  });
}

export function setup(overrides: Record<string, string> = {}) {
  const env = testEnv(overrides);
  const db = createDb(env.DATABASE_URL);
  const app = createApp({ env, db });
  return { env, db, app, request: supertest(app) };
}

export async function resetDb(db: ReturnType<typeof createDb>) {
  await db.$executeRawUnsafe(
    `TRUNCATE "AuditLog","Notification","HumanReview","InterviewReport","Evaluation","Answer","InterviewQuestion","InterviewSection","Interview","Question","InterviewTemplate","Vacancy","CandidateProfile","CompanyMembership","Company","User" CASCADE`,
  );
}

export async function makeUser(db: ReturnType<typeof createDb>, opts: { email: string; role: Role; companyId?: string; password?: string }) {
  const user = await db.user.create({
    data: {
      email: opts.email,
      fullName: opts.email.split("@")[0]!,
      role: opts.role,
      passwordHash: await bcrypt.hash(opts.password ?? "Password123", 4),
      ...(opts.companyId ? { memberships: { create: { companyId: opts.companyId, role: opts.role } } } : {}),
    },
  });
  return user;
}

export async function loginAs(request: ReturnType<typeof supertest>, email: string, password = "Password123") {
  const res = await request.post("/api/v1/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { accessToken: string; refreshToken: string; user: { id: string; role: Role; companyId: string | null } };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Accepts the current consent text for an interview as the candidate. */
export async function consentAs(request: ReturnType<typeof supertest>, interviewId: string, token: string) {
  const cfg = await request.get("/api/v1/recordings/config").set(bearer(token)).expect(200);
  await request.post(`/api/v1/interviews/${interviewId}/consent`).set(bearer(token)).send({ accepted: true, consentVersion: cfg.body.consentVersion }).expect((r) => {
    if (r.status !== 200 && r.status !== 201) throw new Error(`consent failed: ${r.status}`);
  });
}
