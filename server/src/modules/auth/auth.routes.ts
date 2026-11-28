import { Router, type RequestHandler } from "express";
import type { AuthMiddleware } from "./auth.middleware.js";
import { loginSchema, refreshSchema, registerSchema, type AuthService } from "./auth.service.js";
import { asyncHandler } from "../common/errors.js";

export function authRoutes(service: AuthService, mw: AuthMiddleware, authLimiter: RequestHandler): Router {
  const router = Router();

  router.post("/register", authLimiter, asyncHandler(async (req, res) => {
    res.status(201).json(await service.register(registerSchema.parse(req.body), req.ip));
  }));

  router.post("/login", authLimiter, asyncHandler(async (req, res) => {
    res.json(await service.login(loginSchema.parse(req.body), req.ip));
  }));

  router.post("/refresh", authLimiter, asyncHandler(async (req, res) => {
    res.json(await service.refresh(refreshSchema.parse(req.body).refreshToken));
  }));

  router.post("/logout", asyncHandler(async (req, res) => {
    await service.logout(refreshSchema.parse(req.body).refreshToken, req.ip);
    res.status(204).end();
  }));

  router.get("/me", mw.authenticate, asyncHandler(async (req, res) => {
    res.json({ user: await service.me(req.auth!.userId) });
  }));

  return router;
}
