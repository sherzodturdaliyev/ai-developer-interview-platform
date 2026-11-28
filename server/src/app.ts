import express, { type Express } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Db } from "./modules/common/db.js";
import type { Env } from "./modules/common/env.js";
import { errorHandler, notFoundHandler } from "./modules/common/errors.js";
import "./modules/common/types.js";
import { createTokenService } from "./modules/auth/tokens.js";
import { createAuthMiddleware } from "./modules/auth/auth.middleware.js";
import { createAuthService } from "./modules/auth/auth.service.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { usersRoutes } from "./modules/users/users.routes.js";
import { companiesRoutes, membershipsRoutes } from "./modules/companies/companies.routes.js";
import { auditRoutes } from "./modules/audit/audit.routes.js";

export interface AppOptions {
  env: Env;
  db: Db;
  /** Directory with the built frontend. Served when it exists. */
  webDist?: string;
}

const limiterMessage = { error: { code: "RATE_LIMITED", message: "Juda ko'p so'rov. Keyinroq urinib ko'ring." } };

export function createApp({ env, db, webDist }: AppOptions): Express {
  const app = express();
  // Render terminates TLS in front of the service.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "256kb" }));

  const api = express.Router();
  api.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: env.RATE_LIMIT_MAX, standardHeaders: true, legacyHeaders: false, message: limiterMessage }));
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: env.RATE_LIMIT_AUTH_MAX, standardHeaders: true, legacyHeaders: false, message: limiterMessage });

  const tokens = createTokenService(env);
  const mw = createAuthMiddleware(db, tokens);

  api.get("/health", async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ status: "ok", db: "ok" });
    } catch {
      res.status(503).json({ status: "error", db: "error" });
    }
  });
  api.use("/auth", authRoutes(createAuthService(db, tokens), mw, authLimiter));
  api.use("/users", usersRoutes(db, mw));
  api.use("/companies", companiesRoutes(db, mw));
  api.use("/memberships", membershipsRoutes(db, mw));
  api.use("/audit-logs", auditRoutes(db, mw));
  api.use(notFoundHandler);
  app.use("/api/v1", api);

  if (webDist && existsSync(path.join(webDist, "index.html"))) {
    app.use(express.static(webDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.resolve(webDist, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
