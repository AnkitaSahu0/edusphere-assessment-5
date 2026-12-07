import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import jwt, { SignOptions } from "jsonwebtoken";
import { z } from "zod";
import { config } from "../../config/env.js";
import { getDb } from "../../db/client.js";
import { authenticateToken, UserRole } from "../../middleware/auth.js";
import { badRequest, conflict, unauthorized } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";

const registerSchema = z.object({
  email: z.string().email().max(180),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one digit"),
  fullName: z.string().min(2).max(120),
  department: z.string().min(2).max(80).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function initialsOf(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

async function issueTokenPair(user: {
  id: string;
  email: string;
  role: UserRole;
  full_name: string;
}, userAgent?: string) {
  const accessToken = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      type: "access",
    },
    config.jwtAccessSecret,
    { expiresIn: config.jwtAccessTtl as SignOptions["expiresIn"] }
  );

  const rawRefresh = `${crypto.randomUUID()}.${crypto.randomBytes(32).toString("hex")}`;
  const refreshHash = hashToken(rawRefresh);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await getDb().query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent)
     VALUES ($1, $2, $3, $4)`,
    [user.id, refreshHash, expiresAt.toISOString(), userAgent ?? null]
  );

  return { accessToken, refreshToken: rawRefresh };
}

export const authRouter = Router();

authRouter.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const email = parsed.email.trim().toLowerCase();
    const db = getDb();

    const existing = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE email = $1",
      [email]
    );
    if (existing.rows.length > 0) {
      return next(conflict("An account with this email already exists"));
    }

    const passwordHash = await bcrypt.hash(parsed.password, 10);
    const fullName = parsed.fullName.trim();
    const department = parsed.department?.trim() || "Engineering & Technology";

    // Security rule: public registration ALWAYS assigns 'learner' role.
    const inserted = await db.query<{
      id: string;
      email: string;
      role: UserRole;
      full_name: string;
      department: string;
      avatar_initials: string;
    }>(
      `INSERT INTO users (email, password_hash, full_name, role, avatar_initials, department)
       VALUES ($1, $2, $3, 'learner', $4, $5)
       RETURNING id, email, role, full_name, department, avatar_initials`,
      [email, passwordHash, fullName, initialsOf(fullName), department]
    );

    const user = inserted.rows[0];
    const tokens = await issueTokenPair(user, req.headers["user-agent"]);

    await recordAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: "USER_REGISTERED",
      resourceType: "user",
      resourceId: user.id,
      requestId: req.requestId,
    });

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        department: user.department,
        initials: user.avatar_initials,
      },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const email = parsed.email.trim().toLowerCase();
    const db = getDb();

    const found = await db.query<{
      id: string;
      email: string;
      password_hash: string;
      role: UserRole;
      full_name: string;
      department: string;
      avatar_initials: string;
      is_active: boolean;
    }>(
      `SELECT id, email, password_hash, role, full_name, department, avatar_initials, is_active
       FROM users WHERE email = $1`,
      [email]
    );

    if (found.rows.length === 0) {
      return next(unauthorized("Invalid email or password"));
    }

    const user = found.rows[0];
    if (!user.is_active) {
      return next(unauthorized("This account has been deactivated by an administrator"));
    }

    const valid = await bcrypt.compare(parsed.password, user.password_hash);
    if (!valid) {
      return next(unauthorized("Invalid email or password"));
    }

    const tokens = await issueTokenPair(user, req.headers["user-agent"]);
    await recordAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: "USER_LOGIN",
      resourceType: "user",
      resourceId: user.id,
      requestId: req.requestId,
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        department: user.department,
        initials: user.avatar_initials,
      },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/refresh", async (req, res, next) => {
  try {
    const parsed = refreshSchema.parse(req.body);
    const db = getDb();
    const tokenHash = hashToken(parsed.refreshToken);

    const tokenRow = await db.query<{
      id: string;
      user_id: string;
      expires_at: string;
      revoked_at: string | null;
    }>(
      "SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1",
      [tokenHash]
    );

    if (tokenRow.rows.length === 0) {
      return next(unauthorized("Invalid refresh token"));
    }

    const record = tokenRow.rows[0];
    if (record.revoked_at || new Date(record.expires_at).getTime() <= Date.now()) {
      // Revoke all active refresh tokens for user on suspected replay
      await db.query(
        "UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
        [record.user_id]
      );
      return next(unauthorized("Refresh token expired or revoked"));
    }

    const userRes = await db.query<{
      id: string;
      email: string;
      role: UserRole;
      full_name: string;
      is_active: boolean;
    }>("SELECT id, email, role, full_name, is_active FROM users WHERE id = $1", [record.user_id]);

    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      return next(unauthorized("Account is inactive"));
    }

    await db.query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1", [record.id]);
    const tokens = await issueTokenPair(userRes.rows[0], req.headers["user-agent"]);
    res.json(tokens);
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", async (req, res, next) => {
  try {
    const raw = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : "";
    if (!raw) {
      return next(badRequest("refreshToken is required"));
    }
    await getDb().query(
      "UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL",
      [hashToken(raw)]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/me", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const userRes = await db.query<{
      id: string;
      email: string;
      role: UserRole;
      full_name: string;
      department: string;
      avatar_initials: string;
      created_at: string;
    }>(
      `SELECT id, email, role, full_name, department, avatar_initials, created_at
       FROM users WHERE id = $1`,
      [req.user!.id]
    );
    const u = userRes.rows[0];
    res.json({
      user: {
        id: u.id,
        email: u.email,
        role: u.role,
        fullName: u.full_name,
        department: u.department,
        initials: u.avatar_initials,
        createdAt: u.created_at,
      },
    });
  } catch (err) {
    next(err);
  }
});
