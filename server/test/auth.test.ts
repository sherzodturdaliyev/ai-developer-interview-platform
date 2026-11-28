import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bearer, loginAs, makeUser, resetDb, setup } from "./helpers.js";

const { db, request } = setup();

beforeEach(() => resetDb(db));
afterAll(() => db.$disconnect());

const reg = { email: "Cand@Example.com", password: "Secret123", fullName: "Test Candidate" };

describe("health", () => {
  it("reports db ok", async () => {
    const res = await request.get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "ok" });
  });
});

describe("auth", () => {
  it("registers a candidate, hashing the password with bcrypt", async () => {
    const res = await request.post("/api/v1/auth/register").send(reg);
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: "cand@example.com", role: "CANDIDATE" });
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.passwordHash).toBeUndefined();
    const stored = await db.user.findUniqueOrThrow({ where: { email: "cand@example.com" } });
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored.passwordHash).not.toContain("Secret123");
    expect(await db.candidateProfile.count({ where: { userId: stored.id } })).toBe(1);
  });

  it("cannot self-register with a privileged role", async () => {
    const res = await request.post("/api/v1/auth/register").send({ ...reg, role: "ADMIN" });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("CANDIDATE");
  });

  it("rejects duplicate email and weak passwords", async () => {
    await request.post("/api/v1/auth/register").send(reg).expect(201);
    await request.post("/api/v1/auth/register").send(reg).expect(409);
    const weak = await request.post("/api/v1/auth/register").send({ ...reg, email: "x@example.com", password: "short" });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("logs in, rejects bad credentials with a generic message", async () => {
    await request.post("/api/v1/auth/register").send(reg).expect(201);
    await request.post("/api/v1/auth/login").send({ email: "cand@example.com", password: "Secret123" }).expect(200);
    const bad = await request.post("/api/v1/auth/login").send({ email: "cand@example.com", password: "Wrong1234" });
    const unknown = await request.post("/api/v1/auth/login").send({ email: "nobody@example.com", password: "Wrong1234" });
    expect(bad.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(bad.body.error.message).toBe(unknown.body.error.message);
  });

  it("rejects inactive users", async () => {
    await makeUser(db, { email: "off@example.com", role: "CANDIDATE" });
    await db.user.update({ where: { email: "off@example.com" }, data: { isActive: false } });
    await request.post("/api/v1/auth/login").send({ email: "off@example.com", password: "Password123" }).expect(401);
  });

  it("returns the current user on /me and requires a valid token", async () => {
    const r = await request.post("/api/v1/auth/register").send(reg);
    const me = await request.get("/api/v1/auth/me").set(bearer(r.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("cand@example.com");
    await request.get("/api/v1/auth/me").expect(401);
    await request.get("/api/v1/auth/me").set(bearer("garbage")).expect(401);
    // A refresh token must not work as an access token.
    await request.get("/api/v1/auth/me").set(bearer(r.body.refreshToken)).expect(401);
  });

  it("refreshes tokens and invalidates refresh tokens on logout", async () => {
    const r = await request.post("/api/v1/auth/register").send(reg);
    const refreshed = await request.post("/api/v1/auth/refresh").send({ refreshToken: r.body.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toBeTruthy();
    // access token cannot be used as refresh token
    await request.post("/api/v1/auth/refresh").send({ refreshToken: r.body.accessToken }).expect(401);

    await request.post("/api/v1/auth/logout").send({ refreshToken: refreshed.body.refreshToken }).expect(204);
    await request.post("/api/v1/auth/refresh").send({ refreshToken: refreshed.body.refreshToken }).expect(401);
    await request.post("/api/v1/auth/refresh").send({ refreshToken: r.body.refreshToken }).expect(401);
  });

  it("writes audit entries for register, login and failed login", async () => {
    await request.post("/api/v1/auth/register").send(reg);
    await request.post("/api/v1/auth/login").send({ email: "cand@example.com", password: "Secret123" });
    await request.post("/api/v1/auth/login").send({ email: "cand@example.com", password: "Nope12345" });
    const actions = (await db.auditLog.findMany()).map((a) => a.action).sort();
    expect(actions).toEqual(["auth.login", "auth.login_failed", "auth.register"]);
  });

  it("returns a JSON error for malformed JSON bodies", async () => {
    const res = await request.post("/api/v1/auth/login").set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
  });
});

describe("rate limiting and headers", () => {
  it("limits repeated auth attempts", async () => {
    const limited = setup({ RATE_LIMIT_AUTH_MAX: "3" });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await limited.request.post("/api/v1/auth/login").send({ email: "a@example.com", password: "x" })).status);
    }
    expect(codes.slice(0, 3)).toEqual([401, 401, 401]);
    expect(codes.slice(3)).toEqual([429, 429]);
    await limited.db.$disconnect();
  });

  it("sets security headers", async () => {
    const res = await request.get("/api/v1/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("login helper sanity", () => {
  it("loginAs works for seeded users", async () => {
    await makeUser(db, { email: "u@example.com", role: "HR_MANAGER" });
    const l = await loginAs(request, "u@example.com");
    expect(l.user.role).toBe("HR_MANAGER");
  });
});
