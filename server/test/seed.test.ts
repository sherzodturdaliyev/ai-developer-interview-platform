import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { runSeed } from "../src/seed.js";
import { resetDb, setup } from "./helpers.js";

const { db, request } = setup();
const quiet = { log: () => {} };

beforeEach(() => resetDb(db));
afterAll(() => db.$disconnect());

describe("seed", () => {
  it("is idempotent and creates one demo user per role plus a rubric bank", async () => {
    await runSeed(db, { env: {}, ...quiet });
    const first = { users: await db.user.count(), questions: await db.question.count(), companies: await db.company.count() };
    await runSeed(db, { env: {}, ...quiet });
    const second = { users: await db.user.count(), questions: await db.question.count(), companies: await db.company.count() };
    expect(second).toEqual(first);
    expect(first.users).toBe(4);
    expect(first.companies).toBe(1);
    expect(first.questions).toBeGreaterThanOrEqual(9);
    const roles = (await db.user.findMany()).map((u) => u.role).sort();
    expect(roles).toEqual(["ADMIN", "CANDIDATE", "HR_MANAGER", "TECH_LEAD"]);
    const q = await db.question.findFirstOrThrow();
    expect(Array.isArray(q.rubric)).toBe(true);
  });

  it("uses demo passwords from env and lets the demo user log in", async () => {
    await runSeed(db, { env: { DEMO_HR_PASSWORD: "CustomHr12345" }, ...quiet });
    await request.post("/api/v1/auth/login").send({ email: "hr@demo.example", password: "CustomHr12345" }).expect(200);
  });

  it("skips demo users in production without explicit passwords", async () => {
    await runSeed(db, { env: { NODE_ENV: "production", DEMO_ADMIN_PASSWORD: "ProdAdmin12345" }, ...quiet });
    expect((await db.user.findMany()).map((u) => u.role)).toEqual(["ADMIN"]);
  });
});
