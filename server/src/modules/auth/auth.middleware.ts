import type { RequestHandler } from "express";
import type { Role } from "@prisma/client";
import type { Db } from "../common/db.js";
import { asyncHandler, forbidden, unauthorized } from "../common/errors.js";
import type { TokenService } from "./tokens.js";

export interface AuthMiddleware {
  authenticate: RequestHandler;
  requireRole: (...roles: Role[]) => RequestHandler;
}

export function createAuthMiddleware(db: Db, tokens: TokenService): AuthMiddleware {
  const authenticate = asyncHandler(async (req, _res, next) => {
    const header = req.header("authorization");
    const match = header?.match(/^Bearer (.+)$/i);
    if (!match) throw unauthorized();
    const verified = tokens.verifyAccess(match[1]!);
    if (!verified) throw unauthorized("Token yaroqsiz yoki muddati tugagan");
    const user = await db.user.findUnique({
      where: { id: verified.userId },
      select: { id: true, role: true, isActive: true, memberships: { select: { companyId: true }, orderBy: { createdAt: "asc" }, take: 1 } },
    });
    if (!user || !user.isActive) throw unauthorized();
    req.auth = { userId: user.id, role: user.role, companyId: user.memberships[0]?.companyId ?? null };
    next();
  });

  const requireRole =
    (...roles: Role[]): RequestHandler =>
    (req, _res, next) => {
      if (!req.auth) return next(unauthorized());
      if (!roles.includes(req.auth.role)) return next(forbidden());
      next();
    };

  return { authenticate, requireRole };
}
