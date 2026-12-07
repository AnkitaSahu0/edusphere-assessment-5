import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { logger, recordRequestMetric } from "../utils/logger.js";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: {
        id: string;
        email: string;
        role: "learner" | "instructor" | "course_author" | "assessor" | "admin";
        fullName: string;
      };
    }
  }
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const requestId = (req.headers["x-request-id"] as string | undefined) || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);

  const startedAt = performance.now();
  res.on("finish", () => {
    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    recordRequestMetric(durationMs, res.statusCode);
    if (req.path !== "/health") {
      logger.info("HTTP request completed", {
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
        userId: req.user?.id,
      });
    }
  });

  next();
}
