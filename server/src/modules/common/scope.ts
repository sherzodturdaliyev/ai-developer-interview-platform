import type { Request } from "express";
import { forbidden } from "./errors.js";

/** Company of the authenticated caller. Every company-owned query must filter by it. */
export function requireCompanyId(req: Request): string {
  const companyId = req.auth?.companyId;
  if (!companyId) throw forbidden("Kompaniya topilmadi");
  return companyId;
}
