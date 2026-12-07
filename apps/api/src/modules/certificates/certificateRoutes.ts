import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { enqueueJob, processDueDatabaseJobs } from "../../jobs/queueService.js";
import { authenticateToken, requireRoles } from "../../middleware/auth.js";
import { forbidden, notFound } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";

export const certificateRouter = Router();

/**
 * Server-side Certificate Issuance Gate (Assessment 04, 07, Capstone Security):
 * Computes eligibility strictly from DB state inside a transaction.
 */
certificateRouter.post("/courses/:id/certificate", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const courseId = req.params.id;

    const result = await db.transaction(async (tx) => {
      const enrRes = await tx.query<{
        id: string;
        status: string;
        course_title: string;
        passing_grade_pct: number;
      }>(
        `SELECT e.id, e.status, c.title AS course_title, c.passing_grade_pct
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         WHERE e.user_id = $1 AND e.course_id = $2
         FOR UPDATE`,
        [req.user!.id, courseId]
      );

      if (enrRes.rows.length === 0 || !["active", "completed"].includes(enrRes.rows[0].status)) {
        throw forbidden("Active enrollment is required for certificate issuance");
      }
      const enrollment = enrRes.rows[0];

      // Idempotent return if valid certificate already issued
      const existingCert = await tx.query(
        "SELECT * FROM certificates WHERE enrollment_id = $1 AND revoked_at IS NULL",
        [enrollment.id]
      );
      if (existingCert.rows.length > 0) {
        return { certificate: existingCert.rows[0], alreadyIssued: true };
      }

      // 1. Check all required lessons completed
      const lessonCheck = await tx.query<{ total_req: string; done_req: string }>(
        `SELECT COUNT(*) FILTER (WHERE l.is_required)::text AS total_req,
                COUNT(*) FILTER (WHERE l.is_required AND lp.status = 'completed')::text AS done_req
         FROM lessons l
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = $2
         WHERE l.course_id = $1`,
        [courseId, enrollment.id]
      );
      const totalLessons = Number(lessonCheck.rows[0]?.total_req || 0);
      const doneLessons = Number(lessonCheck.rows[0]?.done_req || 0);
      if (doneLessons < totalLessons) {
        throw forbidden(
          `Complete all required lessons (${doneLessons}/${totalLessons}) before claiming your certificate`
        );
      }

      // 2. Check all required assessments passed
      const reqAssessments = await tx.query<{
        id: string;
        title: string;
        best_score: string | null;
        has_passed: boolean;
      }>(
        `SELECT a.id, a.title,
                MAX(aa.score_pct)::text AS best_score,
                BOOL_OR(aa.passed) AS has_passed
         FROM assessments a
         LEFT JOIN assessment_attempts aa
           ON aa.assessment_id = a.id AND aa.user_id = $2 AND aa.status IN ('auto_graded', 're_evaluated')
         WHERE a.course_id = $1 AND a.is_required = TRUE
         GROUP BY a.id, a.title`,
        [courseId, req.user!.id]
      );

      const unpassedAssessments = reqAssessments.rows.filter((a) => !a.has_passed);
      if (unpassedAssessments.length > 0) {
        throw forbidden(
          `Pass all required assessments first: ${unpassedAssessments.map((a) => a.title).join(", ")}`
        );
      }

      // 3. Check all required assignments passed
      const reqAssignments = await tx.query<{
        id: string;
        title: string;
        best_score: string | null;
        has_passed: boolean;
      }>(
        `SELECT a.id, a.title,
                MAX(rg.score_pct)::text AS best_score,
                BOOL_OR(rg.passed) AS has_passed
         FROM assignments a
         LEFT JOIN assignment_submissions s
           ON s.assignment_id = a.id AND s.user_id = $2 AND s.status IN ('graded', 're_evaluated')
         LEFT JOIN rubric_grades rg ON rg.submission_id = s.id
         WHERE a.course_id = $1 AND a.is_required = TRUE
         GROUP BY a.id, a.title`,
        [courseId, req.user!.id]
      );

      const unpassedAssignments = reqAssignments.rows.filter((a) => !a.has_passed);
      if (unpassedAssignments.length > 0) {
        throw forbidden(
          `Pass all required assignments first: ${unpassedAssignments.map((a) => a.title).join(", ")}`
        );
      }

      // Compute final average score across graded components
      const componentScores = [
        ...reqAssessments.rows.map((a) => Number(a.best_score || 100)),
        ...reqAssignments.rows.map((a) => Number(a.best_score || 100)),
      ];
      const finalScorePct =
        componentScores.length > 0
          ? Number(
              (
                componentScores.reduce((acc, val) => acc + val, 0) / componentScores.length
              ).toFixed(2)
            )
          : 100;

      const year = new Date().getUTCFullYear();
      const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
      const certCode = `EDU-${year}-${suffix}`;

      const digest = crypto
        .createHash("sha256")
        .update(`${certCode}|${req.user!.email}|${enrollment.course_title}|${finalScorePct}`)
        .digest("hex")
        .slice(0, 24)
        .toUpperCase();

      const inserted = await tx.query(
        `INSERT INTO certificates (
           user_id, course_id, enrollment_id, certificate_code,
           recipient_name, course_title, final_score_pct, metadata_json
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         RETURNING *`,
        [
          req.user!.id,
          courseId,
          enrollment.id,
          certCode,
          req.user!.fullName,
          enrollment.course_title,
          finalScorePct,
          JSON.stringify({
            verificationDigest: digest,
            gradeBand: finalScorePct >= 90 ? "Distinction" : finalScorePct >= 80 ? "Merit" : "Pass",
          }),
        ]
      );

      await tx.query(
        "UPDATE enrollments SET status = 'completed', progress_pct = 100, completed_at = COALESCE(completed_at, NOW()) WHERE id = $1",
        [enrollment.id]
      );

      await recordAuditLog(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: "CERTIFICATE_ISSUED",
          resourceType: "certificate",
          resourceId: inserted.rows[0].id as string,
          requestId: req.requestId,
          details: { certificateCode: certCode, finalScorePct },
        },
        tx
      );

      return { certificate: inserted.rows[0], alreadyIssued: false };
    });

    if (!result.alreadyIssued) {
      await enqueueJob({
        jobType: "send_notification",
        idempotencyKey: `cert:${result.certificate.id}`,
        payload: {
          userId: req.user!.id,
          channel: "email",
          eventType: "certificate_issued",
          title: `Certificate Earned: ${result.certificate.course_title}`,
          body: `Verification code: ${result.certificate.certificate_code}. Share or verify publicly anytime.`,
        },
      });
      await processDueDatabaseJobs(5);
    }

    res.status(result.alreadyIssued ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

certificateRouter.get("/certificates/my", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query(
      `SELECT id, course_id, certificate_code, recipient_name, course_title,
              final_score_pct::text, issued_at, revoked_at, metadata_json
       FROM certificates
       WHERE user_id = $1
       ORDER BY issued_at DESC`,
      [req.user!.id]
    );
    res.json({
      certificates: rows.rows.map((r) => ({
        ...r,
        final_score_pct: Number(r.final_score_pct),
      })),
    });
  } catch (err) {
    next(err);
  }
});

certificateRouter.get("/certificates/verify/:code", async (req, res, next) => {
  try {
    const db = getDb();
    const code = req.params.code.trim().toUpperCase();
    const rows = await db.query<{
      certificate_code: string;
      recipient_name: string;
      course_title: string;
      final_score_pct: string;
      issued_at: string;
      revoked_at: string | null;
      revocation_reason: string | null;
      metadata_json: Record<string, unknown>;
    }>(
      `SELECT certificate_code, recipient_name, course_title, final_score_pct::text,
              issued_at, revoked_at, revocation_reason, metadata_json
       FROM certificates
       WHERE UPPER(certificate_code) = $1`,
      [code]
    );

    if (rows.rows.length === 0) {
      return next(notFound("No certificate found with that verification code"));
    }

    const c = rows.rows[0];
    res.json({
      valid: c.revoked_at === null,
      certificate: {
        certificateCode: c.certificate_code,
        recipientName: c.recipient_name,
        courseTitle: c.course_title,
        finalScorePct: Number(c.final_score_pct),
        issuedAt: c.issued_at,
        revokedAt: c.revoked_at,
        revocationReason: c.revocation_reason,
        metadata: c.metadata_json,
      },
    });
  } catch (err) {
    next(err);
  }
});

certificateRouter.post(
  "/certificates/:id/revoke",
  authenticateToken,
  requireRoles("admin"),
  async (req, res, next) => {
    try {
      const body = z.object({ reason: z.string().min(5).max(300) }).parse(req.body);
      const db = getDb();
      const updated = await db.query(
        `UPDATE certificates
         SET revoked_at = NOW(), revocation_reason = $1
         WHERE id = $2 AND revoked_at IS NULL
         RETURNING id, certificate_code, revoked_at`,
        [body.reason, req.params.id]
      );
      if (updated.rows.length === 0) {
        return next(notFound("Active certificate not found"));
      }
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: "CERTIFICATE_REVOKED",
        resourceType: "certificate",
        resourceId: req.params.id,
        requestId: req.requestId,
        details: { reason: body.reason },
      });
      res.json({ certificate: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);
