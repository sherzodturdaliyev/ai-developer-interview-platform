import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Role, User } from "@prisma/client";
import type { Db } from "../common/db.js";
import { badRequest, conflict, unauthorized } from "../common/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { TokenService } from "./tokens.js";

export const BCRYPT_COST = 12;

export const passwordSchema = z
  .string()
  .min(8, "Parol kamida 8 belgi bo'lishi kerak")
  .max(128, "Parol juda uzun")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Parol harf va raqamdan iborat bo'lishi kerak");

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(120),
  companySlug: z.string().trim().toLowerCase().min(1).max(80).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(128),
});

export const refreshSchema = z.object({ refreshToken: z.string().min(1) });

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  companyId: string | null;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

const toPublic = (u: User, companyId: string | null): PublicUser => ({
  id: u.id,
  email: u.email,
  fullName: u.fullName,
  role: u.role,
  companyId,
});

// Compared against when the user is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_COST);

export function createAuthService(db: Db, tokens: TokenService) {
  const issue = (u: User, companyId: string | null): AuthResult => ({
    user: toPublic(u, companyId),
    accessToken: tokens.signAccess(u.id),
    refreshToken: tokens.signRefresh(u.id, u.tokenVersion),
  });

  const companyOf = async (userId: string) =>
    (await db.companyMembership.findFirst({ where: { userId }, orderBy: { createdAt: "asc" }, select: { companyId: true } }))?.companyId ?? null;

  return {
    // Public registration only ever creates CANDIDATE accounts. Staff are created by an ADMIN.
    async register(input: z.infer<typeof registerSchema>, ip?: string): Promise<AuthResult> {
      let companyId: string | null = null;
      if (input.companySlug) {
        const company = await db.company.findUnique({ where: { slug: input.companySlug } });
        if (!company) throw badRequest("Kompaniya topilmadi");
        companyId = company.id;
      }
      if (await db.user.findUnique({ where: { email: input.email } })) throw conflict("Bu email allaqachon ro'yxatdan o'tgan");
      const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
      const user = await db.user.create({
        data: {
          email: input.email,
          fullName: input.fullName,
          passwordHash,
          role: "CANDIDATE",
          candidateProfile: { create: { companyId } },
          ...(companyId ? { memberships: { create: { companyId, role: "CANDIDATE" } } } : {}),
        },
      });
      await recordAudit(db, { action: "auth.register", actorId: user.id, companyId, entityType: "User", entityId: user.id, ip });
      return issue(user, companyId);
    },

    async login(input: z.infer<typeof loginSchema>, ip?: string): Promise<AuthResult> {
      const user = await db.user.findUnique({ where: { email: input.email } });
      const ok = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok || !user.isActive) {
        await recordAudit(db, { action: "auth.login_failed", ip });
        throw unauthorized("Email yoki parol noto'g'ri");
      }
      const companyId = await companyOf(user.id);
      await recordAudit(db, { action: "auth.login", actorId: user.id, companyId, entityType: "User", entityId: user.id, ip });
      return issue(user, companyId);
    },

    async refresh(refreshToken: string): Promise<AuthResult> {
      const v = tokens.verifyRefresh(refreshToken);
      if (!v) throw unauthorized("Refresh token yaroqsiz");
      const user = await db.user.findUnique({ where: { id: v.userId } });
      if (!user || !user.isActive || user.tokenVersion !== v.tokenVersion) throw unauthorized("Refresh token yaroqsiz");
      return issue(user, await companyOf(user.id));
    },

    // Bumps tokenVersion, which invalidates every refresh token issued before.
    async logout(refreshToken: string, ip?: string): Promise<void> {
      const v = tokens.verifyRefresh(refreshToken);
      if (!v) return;
      const res = await db.user.updateMany({ where: { id: v.userId, tokenVersion: v.tokenVersion }, data: { tokenVersion: { increment: 1 } } });
      if (res.count > 0) await recordAudit(db, { action: "auth.logout", actorId: v.userId, entityType: "User", entityId: v.userId, ip });
    },

    async me(userId: string): Promise<PublicUser> {
      const user = await db.user.findUnique({ where: { id: userId } });
      if (!user) throw unauthorized();
      return toPublic(user, await companyOf(user.id));
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
