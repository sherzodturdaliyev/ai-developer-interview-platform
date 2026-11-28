import type { Request } from "express";
import type { Interview } from "@prisma/client";
import type { Db } from "./db.js";
import { notFound } from "./errors.js";
import { requireCompanyId } from "./scope.js";

export const REVIEWER_ROLES = ["ADMIN", "HR_MANAGER", "TECH_LEAD"] as const;

/** Interview owned by the calling candidate. Anything else looks like a missing interview. */
export async function loadOwnInterview(db: Db, req: Request, id: string): Promise<Interview> {
  const interview = await db.interview.findFirst({ where: { id, candidateId: req.auth!.userId } });
  if (!interview) throw notFound("Intervyu topilmadi");
  return interview;
}

/** Interview visible to its candidate or to staff of the same company. */
export async function loadVisibleInterview(db: Db, req: Request, id: string): Promise<Interview> {
  const auth = req.auth!;
  const where = auth.role === "CANDIDATE" ? { id, candidateId: auth.userId } : { id, companyId: requireCompanyId(req) };
  const interview = await db.interview.findFirst({ where });
  if (!interview) throw notFound("Intervyu topilmadi");
  return interview;
}
