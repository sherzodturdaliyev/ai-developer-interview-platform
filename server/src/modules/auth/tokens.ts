import jwt, { type SignOptions } from "jsonwebtoken";
import { z } from "zod";
import type { Env } from "../common/env.js";

const accessPayload = z.object({ sub: z.string(), typ: z.literal("access") });
const refreshPayload = z.object({ sub: z.string(), typ: z.literal("refresh"), tv: z.number().int() });

export interface TokenService {
  signAccess(userId: string): string;
  signRefresh(userId: string, tokenVersion: number): string;
  verifyAccess(token: string): { userId: string } | null;
  verifyRefresh(token: string): { userId: string; tokenVersion: number } | null;
}

export function createTokenService(env: Pick<Env, "JWT_ACCESS_SECRET" | "JWT_REFRESH_SECRET" | "JWT_ACCESS_TTL" | "JWT_REFRESH_TTL">): TokenService {
  const opts = (ttl: string): SignOptions => ({ expiresIn: ttl as SignOptions["expiresIn"], algorithm: "HS256" });
  return {
    signAccess: (userId) => jwt.sign({ typ: "access" }, env.JWT_ACCESS_SECRET, { ...opts(env.JWT_ACCESS_TTL), subject: userId }),
    signRefresh: (userId, tv) => jwt.sign({ typ: "refresh", tv }, env.JWT_REFRESH_SECRET, { ...opts(env.JWT_REFRESH_TTL), subject: userId }),
    verifyAccess(token) {
      try {
        const p = accessPayload.parse(jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"] }));
        return { userId: p.sub };
      } catch {
        return null;
      }
    },
    verifyRefresh(token) {
      try {
        const p = refreshPayload.parse(jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ["HS256"] }));
        return { userId: p.sub, tokenVersion: p.tv };
      } catch {
        return null;
      }
    },
  };
}
