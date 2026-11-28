import type { Role } from "@prisma/client";

export interface AuthContext {
  userId: string;
  role: Role;
  companyId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
