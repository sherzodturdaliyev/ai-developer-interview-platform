import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bearer, loginAs, makeUser, resetDb, setup } from "./helpers.js";

const { db, request } = setup();

let companyA: string;
let companyB: string;

beforeEach(async () => {
  await resetDb(db);
  companyA = (await db.company.create({ data: { name: "A", slug: "a" } })).id;
  companyB = (await db.company.create({ data: { name: "B", slug: "b" } })).id;
  await makeUser(db, { email: "admin-a@x.com", role: "ADMIN", companyId: companyA });
  await makeUser(db, { email: "hr-a@x.com", role: "HR_MANAGER", companyId: companyA });
  await makeUser(db, { email: "tech-a@x.com", role: "TECH_LEAD", companyId: companyA });
  await makeUser(db, { email: "cand-a@x.com", role: "CANDIDATE", companyId: companyA });
  await makeUser(db, { email: "cand-a2@x.com", role: "CANDIDATE", companyId: companyA });
  await makeUser(db, { email: "admin-b@x.com", role: "ADMIN", companyId: companyB });
  await makeUser(db, { email: "cand-b@x.com", role: "CANDIDATE", companyId: companyB });
});
afterAll(() => db.$disconnect());

const token = async (email: string) => (await loginAs(request, email)).accessToken;

describe("RBAC", () => {
  it("candidates cannot list users, audit logs or memberships", async () => {
    const t = await token("cand-a@x.com");
    await request.get("/api/v1/users").set(bearer(t)).expect(403);
    await request.get("/api/v1/audit-logs").set(bearer(t)).expect(403);
    await request.get("/api/v1/memberships").set(bearer(t)).expect(403);
  });

  it("HR and tech lead can list users, tech lead cannot see audit logs", async () => {
    await request.get("/api/v1/users").set(bearer(await token("hr-a@x.com"))).expect(200);
    const tech = await token("tech-a@x.com");
    await request.get("/api/v1/users").set(bearer(tech)).expect(200);
    await request.get("/api/v1/audit-logs").set(bearer(tech)).expect(403);
    await request.get("/api/v1/audit-logs").set(bearer(await token("hr-a@x.com"))).expect(200);
  });

  it("only ADMIN can create users and change roles", async () => {
    const body = { email: "new@x.com", password: "Password123", fullName: "New Hire", role: "TECH_LEAD" };
    await request.post("/api/v1/users").set(bearer(await token("hr-a@x.com"))).send(body).expect(403);
    await request.post("/api/v1/users").send(body).expect(401);
    const res = await request.post("/api/v1/users").set(bearer(await token("admin-a@x.com"))).send(body);
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("TECH_LEAD");
    const membership = await db.companyMembership.findFirst({ where: { user: { email: "new@x.com" } } });
    expect(membership?.companyId).toBe(companyA);

    const admin = await token("admin-a@x.com");
    const cand = await db.user.findUniqueOrThrow({ where: { email: "cand-a@x.com" } });
    await request.patch(`/api/v1/users/${cand.id}/role`).set(bearer(await token("hr-a@x.com"))).send({ role: "ADMIN" }).expect(403);
    const changed = await request.patch(`/api/v1/users/${cand.id}/role`).set(bearer(admin)).send({ role: "HR_MANAGER" });
    expect(changed.status).toBe(200);
    expect(changed.body.user.role).toBe("HR_MANAGER");
    expect((await db.auditLog.findMany({ where: { action: "user.role_change" } })).length).toBe(1);
  });

  it("admin cannot change their own role", async () => {
    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin-a@x.com" } });
    await request.patch(`/api/v1/users/${admin.id}/role`).set(bearer(await token("admin-a@x.com"))).send({ role: "CANDIDATE" }).expect(400);
  });

  it("rejects invalid role values and ids", async () => {
    const admin = await token("admin-a@x.com");
    const cand = await db.user.findUniqueOrThrow({ where: { email: "cand-a@x.com" } });
    await request.patch(`/api/v1/users/${cand.id}/role`).set(bearer(admin)).send({ role: "ROOT" }).expect(400);
    await request.patch(`/api/v1/users/not-a-uuid/role`).set(bearer(admin)).send({ role: "ADMIN" }).expect(400);
  });

  it("deactivated users lose access with an existing token", async () => {
    const t = await token("hr-a@x.com");
    await db.user.update({ where: { email: "hr-a@x.com" }, data: { isActive: false } });
    await request.get("/api/v1/users").set(bearer(t)).expect(401);
  });
});

describe("company scoping", () => {
  it("lists only users of the caller's company", async () => {
    const res = await request.get("/api/v1/users").set(bearer(await token("hr-a@x.com"))).expect(200);
    const emails = res.body.items.map((u: { email: string }) => u.email);
    expect(emails).toContain("cand-a@x.com");
    expect(emails).not.toContain("cand-b@x.com");
    expect(emails).not.toContain("admin-b@x.com");
  });

  it("cannot read a user from another company (IDOR)", async () => {
    const candB = await db.user.findUniqueOrThrow({ where: { email: "cand-b@x.com" } });
    await request.get(`/api/v1/users/${candB.id}`).set(bearer(await token("hr-a@x.com"))).expect(404);
    await request.get(`/api/v1/users/${candB.id}`).set(bearer(await token("admin-a@x.com"))).expect(404);
  });

  it("candidates can read only themselves", async () => {
    const t = await token("cand-a@x.com");
    const me = await db.user.findUniqueOrThrow({ where: { email: "cand-a@x.com" } });
    const other = await db.user.findUniqueOrThrow({ where: { email: "cand-a2@x.com" } });
    await request.get(`/api/v1/users/${me.id}`).set(bearer(t)).expect(200);
    await request.get(`/api/v1/users/${other.id}`).set(bearer(t)).expect(403);
  });

  it("admin cannot change roles of users in another company", async () => {
    const candB = await db.user.findUniqueOrThrow({ where: { email: "cand-b@x.com" } });
    await request.patch(`/api/v1/users/${candB.id}/role`).set(bearer(await token("admin-a@x.com"))).send({ role: "ADMIN" }).expect(404);
    expect((await db.user.findUniqueOrThrow({ where: { id: candB.id } })).role).toBe("CANDIDATE");
  });

  it("audit logs and memberships are scoped to the company", async () => {
    await request.post("/api/v1/users").set(bearer(await token("admin-b@x.com"))).send({ email: "b2@x.com", password: "Password123", fullName: "B Two", role: "CANDIDATE" }).expect(201);
    const logs = await request.get("/api/v1/audit-logs").set(bearer(await token("hr-a@x.com"))).expect(200);
    expect(logs.body.items.every((l: { companyId: string }) => l.companyId === companyA)).toBe(true);
    expect(logs.body.items.some((l: { action: string }) => l.action === "user.create")).toBe(false);
    const members = await request.get("/api/v1/memberships").set(bearer(await token("hr-a@x.com"))).expect(200);
    expect(members.body.items.map((m: { user: { email: string } }) => m.user.email)).not.toContain("b2@x.com");
  });

  it("returns the caller's own company", async () => {
    const res = await request.get("/api/v1/companies/me").set(bearer(await token("hr-a@x.com"))).expect(200);
    expect(res.body.company.slug).toBe("a");
  });

  it("registration with a company slug joins that company only", async () => {
    const res = await request.post("/api/v1/auth/register").send({ email: "join@x.com", password: "Password123", fullName: "Joiner", companySlug: "b" });
    expect(res.status).toBe(201);
    expect(res.body.user.companyId).toBe(companyB);
    await request.post("/api/v1/auth/register").send({ email: "join2@x.com", password: "Password123", fullName: "Joiner", companySlug: "missing" }).expect(400);
  });
});
