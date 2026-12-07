import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { processDueDatabaseJobs } from "../../jobs/queueService.js";
import { authenticateToken, requireRoles } from "../../middleware/auth.js";
import { notFound } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";

export const adminRouter = Router();

adminRouter.use("/admin", authenticateToken, requireRoles("admin"));

adminRouter.get("/admin/overview", async (req, res, next) => {
  try {
    const db = getDb();
    const [countsRes, usersRes, jobsRes, auditsRes, certsRes] = await Promise.all([
      db.query<{
        users_count: string;
        courses_count: string;
        enrollments_count: string;
        certificates_count: string;
        dead_letter_count: string;
      }>(`
        SELECT
          (SELECT COUNT(*)::text FROM users) AS users_count,
          (SELECT COUNT(*)::text FROM courses) AS courses_count,
          (SELECT COUNT(*)::text FROM enrollments WHERE status IN ('active', 'completed')) AS enrollments_count,
          (SELECT COUNT(*)::text FROM certificates WHERE revoked_at IS NULL) AS certificates_count,
          (SELECT COUNT(*)::text FROM background_jobs WHERE status = 'dead_letter') AS dead_letter_count
      `),
      db.query<{
        id: string;
        email: string;
        full_name: string;
        role: string;
        department: string;
        is_active: boolean;
        created_at: string;
      }>(
        `SELECT id, email, full_name, role, department, is_active, created_at
         FROM users ORDER BY created_at DESC LIMIT 50`
      ),
      db.query(
        `SELECT id, job_type, idempotency_key, status, attempts, max_attempts, last_error, created_at, completed_at
         FROM background_jobs ORDER BY created_at DESC LIMIT 30`
      ),
      db.query(
        `SELECT a.id, a.actor_role, a.action, a.resource_type, a.resource_id, a.request_id, a.details_json, a.created_at,
                u.email AS actor_email
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.created_at DESC LIMIT 35`
      ),
      db.query(
        `SELECT id, certificate_code, recipient_name, course_title, final_score_pct::text, issued_at, revoked_at
         FROM certificates ORDER BY issued_at DESC LIMIT 30`
      ),
    ]);

    const c = countsRes.rows[0];
    res.json({
      kpis: {
        users: Number(c.users_count),
        courses: Number(c.courses_count),
        enrollments: Number(c.enrollments_count),
        certificates: Number(c.certificates_count),
        deadLetterJobs: Number(c.dead_letter_count),
      },
      users: usersRes.rows,
      jobs: jobsRes.rows,
      auditLogs: auditsRes.rows,
      certificates: certsRes.rows.map((x) => ({ ...x, final_score_pct: Number(x.final_score_pct) })),
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/admin/users/:id", async (req, res, next) => {
  try {
    const body = z
      .object({
        role: z.enum(["learner", "instructor", "course_author", "assessor", "admin"]).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);

    const db = getDb();
    const existing = await db.query<{ id: string; role: string; is_active: boolean }>(
      "SELECT id, role, is_active FROM users WHERE id = $1",
      [req.params.id]
    );
    if (existing.rows.length === 0) return next(notFound("User not found"));

    const updated = await db.query(
      `UPDATE users SET role = $1, is_active = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, email, full_name, role, is_active`,
      [body.role ?? existing.rows[0].role, body.isActive ?? existing.rows[0].is_active, req.params.id]
    );

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: "USER_ROLE_OR_STATUS_UPDATED",
      resourceType: "user",
      resourceId: req.params.id,
      requestId: req.requestId,
      details: body,
    });

    res.json({ user: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/admin/jobs/:id/retry", async (req, res, next) => {
  try {
    const db = getDb();
    const updated = await db.query<{ id: string; payload_json: Record<string, unknown> }>(
      "SELECT id, payload_json FROM background_jobs WHERE id = $1",
      [req.params.id]
    );
    if (updated.rows.length === 0) return next(notFound("Background job not found"));

    // Clear simulated transient failure flag if recovering an incident test job
    const cleanedPayload = { ...(updated.rows[0].payload_json || {}) };
    delete cleanedPayload.simulateTransientFailure;

    await db.query(
      `UPDATE background_jobs
       SET status = 'queued', attempts = 0, last_error = NULL, next_run_at = NOW(), payload_json = $1::jsonb
       WHERE id = $2`,
      [JSON.stringify(cleanedPayload), req.params.id]
    );

    const run = await processDueDatabaseJobs(10);
    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: "DEAD_LETTER_JOB_RECOVERED",
      resourceType: "background_job",
      resourceId: req.params.id,
      requestId: req.requestId,
    });
    res.json({ ok: true, processed: run });
  } catch (err) {
    next(err);
  }
});

/**
 * Assessment 15 Incident Remediation Endpoint:
 * Reconciles desynchronized enrollment progress_pct directly from lesson_progress rows.
 */
adminRouter.post("/admin/incidents/reconcile-progress/:enrollmentId", async (req, res, next) => {
  try {
    const db = getDb();
    const enrollmentId = req.params.enrollmentId;

    const result = await db.transaction(async (tx) => {
      const enr = await tx.query<{ id: string; course_id: string; progress_pct: string }>(
        "SELECT id, course_id, progress_pct::text FROM enrollments WHERE id = $1 FOR UPDATE",
        [enrollmentId]
      );
      if (enr.rows.length === 0) throw notFound("Enrollment not found");

      const counts = await tx.query<{ total_req: string; done_req: string }>(
        `SELECT COUNT(*) FILTER (WHERE l.is_required)::text AS total_req,
                COUNT(*) FILTER (WHERE l.is_required AND lp.status = 'completed')::text AS done_req
         FROM lessons l
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = $2
         WHERE l.course_id = $1`,
        [enr.rows[0].course_id, enrollmentId]
      );
      const total = Number(counts.rows[0]?.total_req || 0);
      const done = Number(counts.rows[0]?.done_req || 0);
      const recomputed = total > 0 ? Number(((done / total) * 100).toFixed(2)) : 100;

      await tx.query("UPDATE enrollments SET progress_pct = $1 WHERE id = $2", [
        recomputed,
        enrollmentId,
      ]);

      await recordAuditLog(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: "PROGRESS_RECONCILED",
          resourceType: "enrollment",
          resourceId: enrollmentId,
          requestId: req.requestId,
          details: { previousPct: Number(enr.rows[0].progress_pct), recomputedPct: recomputed },
        },
        tx
      );
      return { previousPct: Number(enr.rows[0].progress_pct), recomputedPct: recomputed };
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});
