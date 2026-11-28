import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { createDb, type Db } from "./modules/common/db.js";
import { BCRYPT_COST } from "./modules/auth/auth.service.js";
import { FALLBACK_QUESTIONS } from "./seed-data.js";

export const DEMO_COMPANY = { name: "Demo IT Kompaniya", slug: "demo-company" };

// Demo-only defaults. Override via DEMO_*_PASSWORD env vars. Never use these in a real deployment.
const DEMO_USERS: { role: Role; email: string; fullName: string; envVar: string; fallback: string }[] = [
  { role: "ADMIN", email: "admin@demo.example", fullName: "Demo Administrator", envVar: "DEMO_ADMIN_PASSWORD", fallback: "DemoAdmin123" },
  { role: "HR_MANAGER", email: "hr@demo.example", fullName: "Demo HR Manager", envVar: "DEMO_HR_PASSWORD", fallback: "DemoHr12345" },
  { role: "TECH_LEAD", email: "techlead@demo.example", fullName: "Demo Tech Lead", envVar: "DEMO_TECH_PASSWORD", fallback: "DemoTech123" },
  { role: "CANDIDATE", email: "candidate@demo.example", fullName: "Demo Candidate", envVar: "DEMO_CANDIDATE_PASSWORD", fallback: "DemoCand123" },
];

export interface SeedOptions {
  env?: Record<string, string | undefined>;
  log?: (msg: string) => void;
}

export async function runSeed(db: Db, { env = process.env, log = console.log }: SeedOptions = {}): Promise<void> {
  const company = await db.company.upsert({ where: { slug: DEMO_COMPANY.slug }, update: {}, create: DEMO_COMPANY });

  // Default demo passwords are public, so they are not used in production unless explicitly provided.
  const production = env.NODE_ENV === "production";
  for (const u of DEMO_USERS) {
    const fromEnv = env[u.envVar];
    if (production && !fromEnv) {
      log(`Skipping ${u.email}: set ${u.envVar} to seed this demo user in production`);
      continue;
    }
    const existing = await db.user.findUnique({ where: { email: u.email } });
    const user =
      existing ??
      (await db.user.create({
        data: { email: u.email, fullName: u.fullName, role: u.role, passwordHash: await bcrypt.hash(fromEnv ?? u.fallback, BCRYPT_COST) },
      }));
    await db.companyMembership.upsert({
      where: { userId_companyId: { userId: user.id, companyId: company.id } },
      update: {},
      create: { userId: user.id, companyId: company.id, role: u.role },
    });
    if (u.role === "CANDIDATE") {
      await db.candidateProfile.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, companyId: company.id } });
    }
  }

  let created = 0;
  for (const q of FALLBACK_QUESTIONS) {
    const exists = await db.question.findFirst({ where: { companyId: null, prompt: q.prompt }, select: { id: true } });
    if (exists) continue;
    await db.question.create({ data: { ...q, companyId: null, source: "BANK" } });
    created++;
  }
  log(`Seed done: company "${company.slug}", ${created} new bank questions`);
}

// Run as a script (tsx src/seed.ts), not when imported by tests.
if (process.argv[1] && /seed\.(ts|js)$/.test(process.argv[1])) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const db = createDb(url);
  runSeed(db)
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
