import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Autentifikatsiya talab qilinadi") => new AppError(401, "UNAUTHORIZED", message);
export const forbidden = (message = "Ruxsat yo'q") => new AppError(403, "FORBIDDEN", message);
export const notFound = (message = "Topilmadi") => new AppError(404, "NOT_FOUND", message);
export const conflict = (message: string) => new AppError(409, "CONFLICT", message);

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(notFound("Yo'nalish topilmadi"));

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Kiritilgan ma'lumotlar noto'g'ri",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
    });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err && typeof err === "object" && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "BAD_REQUEST", message: "JSON noto'g'ri" } });
    return;
  }
  if (err && typeof err === "object" && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Yuborilgan ma'lumot hajmi juda katta" } });
    return;
  }
  // Never leak internals to clients.
  console.error("Unhandled error:", err);
  res.status(500).json({ error: { code: "INTERNAL", message: "Ichki server xatosi" } });
};

// Wraps async handlers so rejections reach the error handler (Express 4).
export const asyncHandler =
  (fn: (...args: Parameters<RequestHandler>) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };
