import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { enqueueJob, processDueDatabaseJobs } from "../../jobs/queueService.js";
import { authenticateToken, requireRoles } from "../../middleware/auth.js";
import { badRequest, conflict, forbidden, notFound } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";
import { analyticsClient } from "../integrations/analyticsClient.js";
import { saveUploadedObject } from "../integrations/storageService.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const createAssignmentSchema = z.object({
  topicId: z.string().uuid().optional().nullable(),
  title: z.string().min(3).max(160),
  instructions: z.string().min(10).max(5000),
  passingScorePct: z.number().int().min(1).max(100).default(70),
  dueAt: z.string().datetime().optional().nullable(),
  latePenaltyPct: z.number().int().min(0).max(100).default(10),
  allowLate: z.boolean().default(true),
  isRequired: z.boolean().default(true),
  rubric: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(2),
        max_points: z.number().positive(),
      })
    )
    .min(1),
});

const gradeSubmissionSchema = z.object({
  scores: z
    .array(
      z.object({
        criterion_id: z.string().min(1),
        awarded_points: z.number().min(0),
        comment: z.string().max(1000).default(""),
      })
    )
    .min(1),
  feedback: z.string().min(3).max(4000),
  reEvaluationReason: z.string().max(500).optional(),
});

export const assignmentRouter = Router();

assignmentRouter.post(
  "/courses/:id/assignments",
  authenticateToken,
  requireRoles("course_author", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const parsed = createAssignmentSchema.parse(req.body);
      const db = getDb();
      const maxPoints = Math.round(parsed.rubric.reduce((s, c) => s + c.max_points, 0));

      const inserted = await db.query(
        `INSERT INTO assignments (
           course_id, topic_id, title, instructions, max_points,
           passing_score_pct, due_at, late_penalty_pct, allow_late, rubric_json, is_required
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
         RETURNING *`,
        [
          req.params.id,
          parsed.topicId ?? null,
          parsed.title,
          parsed.instructions,
          maxPoints,
          parsed.passingScorePct,
          parsed.dueAt ?? null,
          parsed.latePenaltyPct,
          parsed.allowLate,
          JSON.stringify(parsed.rubric),
          parsed.isRequired,
        ]
      );
      res.status(201).json({ assignment: inserted.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

assignmentRouter.get("/assignments/my", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<{
      submission_id: string;
      assignment_id: string;
      assignment_title: string;
      course_id: string;
      course_title: string;
      status: string;
      is_late: boolean;
      submitted_at: string;
      attachment_name: string | null;
      score_pct: string | null;
      passed: boolean | null;
      feedback: string | null;
    }>(
      `SELECT s.id AS submission_id, a.id AS assignment_id, a.title AS assignment_title,
              c.id AS course_id, c.title AS course_title, s.status, s.is_late,
              s.submitted_at, s.attachment_name,
              rg.score_pct::text, rg.passed, rg.feedback
       FROM assignment_submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN courses c ON c.id = a.course_id
       LEFT JOIN rubric_grades rg ON rg.submission_id = s.id
       WHERE s.user_id = $1
       ORDER BY s.submitted_at DESC`,
      [req.user!.id]
    );
    res.json({
      submissions: rows.rows.map((r) => ({
        ...r,
        scorePct: r.score_pct ? Number(r.score_pct) : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.get(
  "/assignments/submissions",
  authenticateToken,
  requireRoles("assessor", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const statusFilter = typeof req.query.status === "string" ? req.query.status : "";
      const params: unknown[] = [];
      let where = "";
      if (statusFilter) {
        params.push(statusFilter);
        where = "WHERE s.status = $1";
      }

      const rows = await db.query<{
        id: string;
        assignment_id: string;
        assignment_title: string;
        course_id: string;
        course_title: string;
        learner_id: string;
        learner_name: string;
        learner_email: string;
        submission_text: string;
        attachment_key: string | null;
        attachment_name: string | null;
        status: string;
        is_late: boolean;
        submitted_at: string;
        rubric_json: unknown;
        passing_score_pct: number;
        late_penalty_pct: number;
        total_score: string | null;
        max_score: string | null;
        score_pct: string | null;
        passed: boolean | null;
        feedback: string | null;
      }>(
        `SELECT s.id, s.assignment_id, a.title AS assignment_title,
                c.id AS course_id, c.title AS course_title,
                u.id AS learner_id, u.full_name AS learner_name, u.email AS learner_email,
                s.submission_text, s.attachment_key, s.attachment_name,
                s.status, s.is_late, s.submitted_at,
                a.rubric_json, a.passing_score_pct, a.late_penalty_pct,
                rg.total_score::text, rg.max_score::text, rg.score_pct::text, rg.passed, rg.feedback
         FROM assignment_submissions s
         JOIN assignments a ON a.id = s.assignment_id
         JOIN courses c ON c.id = a.course_id
         JOIN users u ON u.id = s.user_id
         LEFT JOIN rubric_grades rg ON rg.submission_id = s.id
         ${where}
         ORDER BY CASE WHEN s.status = 'submitted' THEN 0 ELSE 1 END, s.submitted_at DESC
         LIMIT 100`,
        params
      );

      res.json({
        submissions: rows.rows.map((r) => ({
          id: r.id,
          assignmentId: r.assignment_id,
          assignmentTitle: r.assignment_title,
          courseId: r.course_id,
          courseTitle: r.course_title,
          learnerId: r.learner_id,
          learnerName: r.learner_name,
          learnerEmail: r.learner_email,
          submissionText: r.submission_text,
          attachmentKey: r.attachment_key,
          attachmentName: r.attachment_name,
          status: r.status,
          isLate: r.is_late,
          submittedAt: r.submitted_at,
          rubric: r.rubric_json,
          passingScorePct: r.passing_score_pct,
          latePenaltyPct: r.late_penalty_pct,
          grade: r.score_pct
            ? {
                totalScore: Number(r.total_score),
                maxScore: Number(r.max_score),
                scorePct: Number(r.score_pct),
                passed: Boolean(r.passed),
                feedback: r.feedback,
              }
            : null,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

assignmentRouter.post(
  "/assignments/:id/submit",
  authenticateToken,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const assignmentId = req.params.id;
      const submissionText =
        typeof req.body?.submissionText === "string" ? req.body.submissionText.trim() : "";
      const idempotencyKey =
        (req.headers["idempotency-key"] as string | undefined) ||
        (typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey : null);

      if (!submissionText && !req.file) {
        return next(badRequest("Provide either submissionText or an uploaded file"));
      }

      if (idempotencyKey) {
        const dup = await db.query(
          "SELECT id, status, submitted_at FROM assignment_submissions WHERE idempotency_key = $1",
          [idempotencyKey]
        );
        if (dup.rows.length > 0) {
          return res.json({ submission: dup.rows[0], deduplicated: true });
        }
      }

      const assRes = await db.query<{
        id: string;
        course_id: string;
        title: string;
        due_at: string | null;
        allow_late: boolean;
      }>("SELECT id, course_id, title, due_at, allow_late FROM assignments WHERE id = $1", [
        assignmentId,
      ]);
      if (assRes.rows.length === 0) return next(notFound("Assignment not found"));
      const assignment = assRes.rows[0];

      const enrRes = await db.query<{ id: string; status: string }>(
        "SELECT id, status FROM enrollments WHERE user_id = $1 AND course_id = $2",
        [req.user!.id, assignment.course_id]
      );
      if (enrRes.rows.length === 0 || !["active", "completed"].includes(enrRes.rows[0].status)) {
        return next(forbidden("Active enrollment required to submit this assignment"));
      }

      const isLate = Boolean(
        assignment.due_at && Date.now() > new Date(assignment.due_at).getTime()
      );
      if (isLate && !assignment.allow_late) {
        return next(forbidden("Late submissions are closed for this assignment"));
      }

      let attachmentKey: string | null = null;
      let attachmentName: string | null = null;
      if (req.file) {
        const stored = saveUploadedObject("assignments", req.file.originalname, req.file.buffer);
        attachmentKey = stored.key;
        attachmentName = req.file.originalname;
      }

      const submission = await db.transaction(async (tx) => {
        const row = await tx.query(
          `INSERT INTO assignment_submissions (
             assignment_id, enrollment_id, user_id, submission_text,
             attachment_key, attachment_name, status, is_late, idempotency_key
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'submitted', $7, $8)
           RETURNING *`,
          [
            assignment.id,
            enrRes.rows[0].id,
            req.user!.id,
            submissionText,
            attachmentKey,
            attachmentName,
            isLate,
            idempotencyKey,
          ]
        );
        return row.rows[0];
      });

      res.status(201).json({ submission });
    } catch (err) {
      next(err);
    }
  }
);

assignmentRouter.post(
  "/submissions/:submissionId/grade",
  authenticateToken,
  requireRoles("assessor", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const parsed = gradeSubmissionSchema.parse(req.body);
      const db = getDb();
      const submissionId = req.params.submissionId;

      const subRes = await db.query<{
        id: string;
        user_id: string;
        status: string;
        is_late: boolean;
        assignment_id: string;
        title: string;
        passing_score_pct: number;
        late_penalty_pct: number;
        rubric_json: Array<{ id: string; title: string; max_points: number }>;
      }>(
        `SELECT s.id, s.user_id, s.status, s.is_late, s.assignment_id,
                a.title, a.passing_score_pct, a.late_penalty_pct, a.rubric_json
         FROM assignment_submissions s
         JOIN assignments a ON a.id = s.assignment_id
         WHERE s.id = $1`,
        [submissionId]
      );
      if (subRes.rows.length === 0) return next(notFound("Submission not found"));
      const sub = subRes.rows[0];

      let aggregated;
      try {
        aggregated = await analyticsClient.aggregateRubric(
          {
            criteria: sub.rubric_json,
            scores: parsed.scores,
            passing_score_pct: sub.passing_score_pct,
            is_late: sub.is_late,
            late_penalty_pct: sub.late_penalty_pct,
          },
          req.requestId
        );
      } catch (err) {
        return next(badRequest(err instanceof Error ? err.message : "Invalid rubric scores"));
      }

      const isReEval = sub.status === "graded" || sub.status === "re_evaluated";
      const nextStatus = isReEval ? "re_evaluated" : "graded";

      const gradeRecord = await db.transaction(async (tx) => {
        await tx.query("UPDATE assignment_submissions SET status = $1 WHERE id = $2", [
          nextStatus,
          submissionId,
        ]);

        const saved = await tx.query(
          `INSERT INTO rubric_grades (
             submission_id, assessor_id, criterion_scores_json, total_score,
             max_score, score_pct, passed, feedback, re_evaluated_at, re_evaluation_reason
           )
           VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (submission_id) DO UPDATE SET
             assessor_id = EXCLUDED.assessor_id,
             criterion_scores_json = EXCLUDED.criterion_scores_json,
             total_score = EXCLUDED.total_score,
             max_score = EXCLUDED.max_score,
             score_pct = EXCLUDED.score_pct,
             passed = EXCLUDED.passed,
             feedback = EXCLUDED.feedback,
             re_evaluated_at = NOW(),
             re_evaluation_reason = EXCLUDED.re_evaluation_reason
           RETURNING *`,
          [
            submissionId,
            req.user!.id,
            JSON.stringify(parsed.scores),
            aggregated.total_score,
            aggregated.max_score,
            aggregated.score_pct,
            aggregated.passed,
            parsed.feedback,
            isReEval ? new Date().toISOString() : null,
            parsed.reEvaluationReason ?? null,
          ]
        );

        await recordAuditLog(
          {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: isReEval ? "ASSIGNMENT_RE_EVALUATED" : "ASSIGNMENT_GRADED",
            resourceType: "assignment_submission",
            resourceId: submissionId,
            requestId: req.requestId,
            details: { scorePct: aggregated.score_pct, passed: aggregated.passed },
          },
          tx
        );

        return saved.rows[0];
      });

      await enqueueJob({
        jobType: "send_notification",
        idempotencyKey: `sub-graded:${submissionId}:${nextStatus}:${Date.now()}`,
        payload: {
          userId: sub.user_id,
          channel: "email",
          eventType: "assignment_graded",
          title: `Feedback Posted: ${sub.title}`,
          body: `Your submission was graded (${aggregated.score_pct}%). ${parsed.feedback}`,
        },
      });
      await processDueDatabaseJobs(5);

      res.json({ grade: gradeRecord, summary: aggregated });
    } catch (err) {
      next(err);
    }
  }
);
