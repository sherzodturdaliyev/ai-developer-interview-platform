import type { Prisma } from "@prisma/client";
import type { Db } from "../common/db.js";

export interface AuditEntry {
  action: string;
  actorId?: string | null;
  companyId?: string | null;
  entityType?: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string;
}

// Audit failures must not break the business action, but are logged.
export async function recordAudit(db: Db, entry: AuditEntry): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        action: entry.action,
        actorId: entry.actorId ?? null,
        companyId: entry.companyId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId,
        metadata: entry.metadata,
        ip: entry.ip,
      },
    });
  } catch (err) {
    console.error("Audit log write failed:", err);
  }
}
