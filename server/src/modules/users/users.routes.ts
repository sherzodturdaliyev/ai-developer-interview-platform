import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Db } from "../common/db.js";
import { asyncHandler, badRequest, conflict, forbidden, notFound } from "../common/errors.js";
import { BCRYPT_COST, passwordSchema } from "../auth/auth.service.js";
import type { AuthMiddleware } from "../auth/auth.middleware.js";
import { recordAudit } from "../audit/audit.service.js";

const roleSchema = z.enum(["CANDIDATE", "HR_MANAGER", "TECH_LEAD", "ADMIN"]);

const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(120),
  role: roleSchema,
});

const idParam = z.object({ id: z.string().uuid() });

const publicSelect = { id: true, email: true, fullName: true, role: true, isActive: true, createdAt: true } as const;

export function usersRoutes(db: Db, mw: AuthMiddleware): Router {
  const router = Router();
  router.use(mw.authenticate);

  // Every query is limited to users that belong to the caller's company.
  router.get(
    "/",
    mw.requireRole("ADMIN", "HR_MANAGER", "TECH_LEAD"),
    asyncHandler(async (req, res) => {
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      const role = req.query.role ? roleSchema.parse(req.query.role) : undefined;
      const items = await db.user.findMany({
        where: { memberships: { some: { companyId } }, ...(role ? { role } : {}) },
        select: publicSelect,
        orderBy: { createdAt: "asc" },
      });
      res.json({ items });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const auth = req.auth!;
      if (auth.role === "CANDIDATE" && auth.userId !== id) throw forbidden();
      const where = auth.userId === id ? { id } : { id, memberships: { some: { companyId: auth.companyId ?? "none" } } };
      const user = await db.user.findFirst({ where, select: publicSelect });
      if (!user) throw notFound("Foydalanuvchi topilmadi");
      res.json({ user });
    }),
  );

  // Staff accounts are created by an administrator inside their own company.
  router.post(
    "/",
    mw.requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      const input = createUserSchema.parse(req.body);
      if (await db.user.findUnique({ where: { email: input.email } })) throw conflict("Bu email allaqachon ro'yxatdan o'tgan");
      const user = await db.user.create({
        data: {
          email: input.email,
          fullName: input.fullName,
          role: input.role,
          passwordHash: await bcrypt.hash(input.password, BCRYPT_COST),
          memberships: { create: { companyId, role: input.role } },
          ...(input.role === "CANDIDATE" ? { candidateProfile: { create: { companyId } } } : {}),
        },
        select: publicSelect,
      });
      await recordAudit(db, { action: "user.create", actorId: req.auth!.userId, companyId, entityType: "User", entityId: user.id, metadata: { role: input.role }, ip: req.ip });
      res.status(201).json({ user });
    }),
  );

  router.patch(
    "/:id/role",
    mw.requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      const { id } = idParam.parse(req.params);
      const { role } = z.object({ role: roleSchema }).parse(req.body);
      const companyId = req.auth!.companyId;
      if (!companyId) throw forbidden("Kompaniya topilmadi");
      if (id === req.auth!.userId) throw badRequest("O'z rolingizni o'zgartirib bo'lmaydi");
      const membership = await db.companyMembership.findUnique({ where: { userId_companyId: { userId: id, companyId } } });
      if (!membership) throw notFound("Foydalanuvchi topilmadi");
      const [user] = await db.$transaction([
        db.user.update({ where: { id }, data: { role }, select: publicSelect }),
        db.companyMembership.update({ where: { id: membership.id }, data: { role } }),
      ]);
      await recordAudit(db, { action: "user.role_change", actorId: req.auth!.userId, companyId, entityType: "User", entityId: id, metadata: { from: membership.role, to: role }, ip: req.ip });
      res.json({ user });
    }),
  );

  return router;
}
