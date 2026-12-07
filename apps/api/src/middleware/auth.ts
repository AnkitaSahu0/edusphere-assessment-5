import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config/env.js";
import { getDb } from "../db/client.js";
import { forbidden, unauthorized } from "../utils/httpErrors.js";

export type UserRole = "learner" | "instructor" | "course_author" | "assessor" | "admin";

interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  fullName: string;
  type: "access";
}

export async function authenticateToken(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) {
      return next(unauthorized("Missing Bearer authorization token"));
    }

    const decoded = jwt.verify(token, config.jwtAccessSecret) as AccessTokenPayload;
    if (decoded.type !== "access" || !decoded.sub) {
      return next(unauthorized("Invalid token type"));
    }

    const db = getDb();
    const userRes = await db.query<{
      id: string;
      email: string;
      role: UserRole;
      full_name: string;
      is_active: boolean;
    }>("SELECT id, email, role, full_name, is_active FROM users WHERE id = $1", [decoded.sub]);

    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      return next(unauthorized("Account is inactive or no longer exists"));
    }

    const u = userRes.rows[0];
    req.user = {
      id: u.id,
      email: u.email,
      role: u.role,
      fullName: u.full_name,
    };
    next();
  } catch {
    next(unauthorized("Invalid or expired access token"));
  }
}

export async function optionalAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.headers.authorization) {
    return next();
  }
  return authenticateToken(req, res, next);
}

export function requireRoles(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(unauthorized());
    }
    if (!roles.includes(req.user.role)) {
      return next(forbidden(`Requires one of roles: ${roles.join(", ")}`));
    }
    next();
  };
}
