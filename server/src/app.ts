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
import { vacanciesRoutes } from "./modules/vacancies/vacancies.routes.js";
import { templatesRoutes } from "./modules/vacancies/templates.routes.js";
import { interviewsRoutes } from "./modules/interviews/interviews.routes.js";
import { evaluationsRoutes } from "./modules/evaluations/evaluations.routes.js";
import { reportsRoutes } from "./modules/reports/reports.routes.js";
import { reviewsRoutes } from "./modules/reviews/reviews.routes.js";
import { notificationsRoutes } from "./modules/notifications/notifications.routes.js";
import { analyticsRoutes } from "./modules/analytics/analytics.routes.js";
import { recordingsRoutes } from "./modules/recordings/recordings.routes.js";
import { createChunkStorage, type ChunkStorage } from "./modules/recordings/storage.js";
import { proctoringRoutes } from "./modules/proctoring/proctoring.routes.js";
import { ProctoringService } from "./modules/proctoring/proctoring.service.js";
import { voiceRoutes } from "./modules/voice/voice.routes.js";
import { AIProviderManager } from "./modules/ai/providers.js";
import type { FetchLike } from "./modules/ai/http.js";

export interface AppOptions {
  env: Env;
  db: Db;
  /** Directory with the built frontend. Served when it exists. */
  webDist?: string;
  /** Overrides the HTTP client used for AI providers (tests use a mock). */
  fetchImpl?: FetchLike;
  /** Overrides the video chunk storage (tests inject a fake S3). Defaults to S3 or Postgres from env. */
  chunkStorage?: ChunkStorage;
}

/** Allows cross-origin calls only from listed origins. The UI is served from the same origin, so the list is normally empty. */
export function corsAllowlist(allowed: string[]): express.RequestHandler {
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowed.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
      if (req.method === "OPTIONS") {
        res.sendStatus(204);
        return;
      }
    }
    next();
  };
}

const limiterMessage = { error: { code: "RATE_LIMITED", message: "Juda ko'p so'rov. Keyinroq urinib ko'ring." } };

export function createApp({ env, db, webDist, fetchImpl, chunkStorage }: AppOptions): Express {
  const app = express();
  // Render terminates TLS in front of the service.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use("/api/v1", corsAllowlist(env.CORS_ORIGINS));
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
  const ai = new AIProviderManager(env, fetchImpl);
  api.use("/vacancies", vacanciesRoutes(db, mw));
  api.use("/interview-templates", templatesRoutes(db, mw));
  api.use("/interviews", interviewsRoutes(db, mw, ai));
  const storage = chunkStorage ?? createChunkStorage(env);
  api.use("/", recordingsRoutes(db, mw, env, storage));
  api.use("/", proctoringRoutes(db, mw, new ProctoringService(db, env, ai)));
  api.use("/", voiceRoutes(db, mw, ai));
  api.use("/", evaluationsRoutes(db, mw, ai));
  api.use("/reports", reviewsRoutes(db, mw));
  api.use("/reports", reportsRoutes(db, mw));
  api.use("/notifications", notificationsRoutes(db, mw));
  api.use("/analytics", analyticsRoutes(db, mw));
  api.use(notFoundHandler);
  app.use("/api/v1", api);

  if (webDist && existsSync(path.join(webDist, "index.html"))) {
    app.use(express.static(webDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.resolve(webDist, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
