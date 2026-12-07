import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { enqueueJob, processDueDatabaseJobs } from "../../jobs/queueService.js";
import { authenticateToken, requireRoles } from "../../middleware/auth.js";
import { badRequest, conflict, forbidden, notFound } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";
import { analyticsClient, McqQuestion } from "../integrations/analyticsClient.js";

const questionSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["single_choice", "multi_choice"]).default("single_choice"),
  prompt: z.string().min(3),
  options: z.array(z.string().min(1)).min(2),
  correct_answers: z.array(z.string().min(1)).min(1),
  points: z.number().positive(),
});

const createAssessmentSchema = z.object({
  topicId: z.string().uuid().optional().nullable(),
  title: z.string().min(3).max(160),
  description: z.string().max(1500).optional().default(""),
  passingScorePct: z.number().int().min(1).max(100).default(70),
  attemptLimit: z.number().int().min(1).max(20).default(3),
  timeLimitMinutes: z.number().int().min(1).max(240).default(30),
  dueAt: z.string().datetime().optional().nullable(),
  isRequired: z.boolean().default(true),
  questions: z.array(questionSchema).min(1),
});

export const assessmentRouter = Router();

assessmentRouter.post(
  "/courses/:id/assessments",
  authenticateToken,
  requireRoles("course_author", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const parsed = createAssessmentSchema.parse(req.body);
      const db = getDb();
      const courseId = req.params.id;

      const courseRes = await db.query<{ id: string; author_id: string; instructor_id: string }>(
        "SELECT id, author_id, instructor_id FROM courses WHERE id = $1",
        [courseId]
      );
      if (courseRes.rows.length === 0) return next(notFound("Course not found"));

      const c = courseRes.rows[0];
      if (req.user!.role !== "admin" && c.author_id !== req.user!.id && c.instructor_id !== req.user!.id) {
        return next(forbidden("Not authorized to create assessments for this course"));
      }

      const totalPoints = parsed.questions.reduce((acc, q) => acc + q.points, 0);

      const created = await db.transaction(async (tx) => {
        const assRes = await tx.query<{ id: string }>(
          `INSERT INTO assessments (
             course_id, topic_id, title, description, passing_score_pct,
             attempt_limit, time_limit_minutes, due_at, is_required
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            courseId,
            parsed.topicId ?? null,
            parsed.title,
            parsed.description,
            parsed.passingScorePct,
            parsed.attemptLimit,
            parsed.timeLimitMinutes,
            parsed.dueAt ?? null,
            parsed.isRequired,
          ]
        );
        const assessmentId = assRes.rows[0].id;

        const verRes = await tx.query<{ id: string }>(
          `INSERT INTO assessment_versions (assessment_id, version_number, questions_json, total_points, created_by)
           VALUES ($1, 1, $2::jsonb, $3, $4)
           RETURNING id`,
          [assessmentId, JSON.stringify(parsed.questions), Math.round(totalPoints), req.user!.id]
        );

        await tx.query("UPDATE assessments SET active_version_id = $1 WHERE id = $2", [
          verRes.rows[0].id,
          assessmentId,
        ]);

        return { assessmentId, versionId: verRes.rows[0].id };
      });

      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

assessmentRouter.post(
  "/assessments/:id/versions",
  authenticateToken,
  requireRoles("course_author", "admin"),
  async (req, res, next) => {
    try {
      const body = z.object({ questions: z.array(questionSchema).min(1) }).parse(req.body);
      const db = getDb();
      const assessmentId = req.params.id;
      const totalPoints = Math.round(body.questions.reduce((sum, q) => sum + q.points, 0));

      const ver = await db.transaction(async (tx) => {
        const maxVer = await tx.query<{ v: number | null }>(
          "SELECT MAX(version_number) AS v FROM assessment_versions WHERE assessment_id = $1",
          [assessmentId]
        );
        const nextNum = Number(maxVer.rows[0]?.v || 0) + 1;
        const inserted = await tx.query<{ id: string; version_number: number }>(
          `INSERT INTO assessment_versions (assessment_id, version_number, questions_json, total_points, created_by)
           VALUES ($1, $2, $3::jsonb, $4, $5)
           RETURNING id, version_number`,
          [assessmentId, nextNum, JSON.stringify(body.questions), totalPoints, req.user!.id]
        );
        await tx.query("UPDATE assessments SET active_version_id = $1 WHERE id = $2", [
          inserted.rows[0].id,
          assessmentId,
        ]);
        return inserted.rows[0];
      });

      res.status(201).json({ version: ver });
    } catch (err) {
      next(err);
    }
  }
);

assessmentRouter.post(
  "/assessments/import-csv",
  authenticateToken,
  requireRoles("course_author", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const body = z.object({ csvContent: z.string().min(10) }).parse(req.body);
      const result = await analyticsClient.importQuestionsCsv(body.csvContent, req.requestId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

assessmentRouter.get("/assessments/:id", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const assRes = await db.query<{
      id: string;
      course_id: string;
      title: string;
      description: string;
      passing_score_pct: number;
      attempt_limit: number;
      time_limit_minutes: number;
      due_at: string | null;
      is_required: boolean;
      active_version_id: string | null;
      questions_json: McqQuestion[] | null;
    }>(
      `SELECT a.*, av.questions_json
       FROM assessments a
       LEFT JOIN assessment_versions av ON av.id = a.active_version_id
       WHERE a.id = $1`,
      [req.params.id]
    );
    if (assRes.rows.length === 0) return next(notFound("Assessment not found"));
    const a = assRes.rows[0];

    const isStaff = ["admin", "course_author", "instructor", "assessor"].includes(req.user!.role);

    const attemptsRes = await db.query<{
      id: string;
      attempt_number: number;
      status: string;
      score_points: string;
      max_points: string;
      score_pct: string;
      passed: boolean;
      started_at: string;
      submitted_at: string | null;
      grading_breakdown_json: unknown;
    }>(
      `SELECT id, attempt_number, status, score_points::text, max_points::text,
              score_pct::text, passed, started_at, submitted_at, grading_breakdown_json
       FROM assessment_attempts
       WHERE assessment_id = $1 AND user_id = $2
       ORDER BY attempt_number DESC`,
      [a.id, req.user!.id]
    );

    // Strip correct_answers for learners so answers cannot be read from network payload
    const sanitizedQuestions = (a.questions_json || []).map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      options: q.options,
      points: q.points,
      ...(isStaff ? { correct_answers: q.correct_answers } : {}),
    }));

    res.json({
      assessment: {
        id: a.id,
        courseId: a.course_id,
        title: a.title,
        description: a.description,
        passingScorePct: a.passing_score_pct,
        attemptLimit: a.attempt_limit,
        timeLimitMinutes: a.time_limit_minutes,
        dueAt: a.due_at,
        isRequired: a.is_required,
        activeVersionId: a.active_version_id,
        questions: sanitizedQuestions,
      },
      attempts: attemptsRes.rows.map((att) => ({
        id: att.id,
        attemptNumber: att.attempt_number,
        status: att.status,
        scorePoints: Number(att.score_points),
        maxPoints: Number(att.max_points),
        scorePct: Number(att.score_pct),
        passed: att.passed,
        startedAt: att.started_at,
        submittedAt: att.submitted_at,
        breakdown: att.grading_breakdown_json,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Start an assessment attempt (Assessment 04, 07, 12, 15):
 * Uses a transaction + FOR UPDATE lock on the enrollment row to guarantee that
 * concurrent requests CANNOT exceed attempt_limit.
 */
assessmentRouter.post("/assessments/:id/attempts", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const assessmentId = req.params.id;
    const idempotencyKey =
      (req.headers["idempotency-key"] as string | undefined) || null;

    if (idempotencyKey) {
      const existing = await db.query<{
        id: string;
        attempt_number: number;
        status: string;
        assessment_version_id: string;
      }>(
        "SELECT id, attempt_number, status, assessment_version_id FROM assessment_attempts WHERE idempotency_key = $1",
        [idempotencyKey]
      );
      if (existing.rows.length > 0) {
        return res.json({ attempt: existing.rows[0], deduplicated: true });
      }
    }

    const created = await db.transaction(async (tx) => {
      const assRes = await tx.query<{
        id: string;
        course_id: string;
        attempt_limit: number;
        due_at: string | null;
        active_version_id: string | null;
      }>(
        "SELECT id, course_id, attempt_limit, due_at, active_version_id FROM assessments WHERE id = $1",
        [assessmentId]
      );
      if (assRes.rows.length === 0) throw notFound("Assessment not found");
      const ass = assRes.rows[0];
      if (!ass.active_version_id) {
        throw badRequest("Assessment does not have an active published version yet");
      }
      if (ass.due_at && new Date(ass.due_at).getTime() < Date.now()) {
        throw forbidden("Assessment deadline has passed");
      }

      const enrRes = await tx.query<{ id: string; status: string }>(
        "SELECT id, status FROM enrollments WHERE user_id = $1 AND course_id = $2 FOR UPDATE",
        [req.user!.id, ass.course_id]
      );
      if (enrRes.rows.length === 0 || !["active", "completed"].includes(enrRes.rows[0].status)) {
        throw forbidden("Active course enrollment required to start an assessment");
      }
      const enrollment = enrRes.rows[0];

      // Check sequential prerequisite: all required lessons in the course must be completed before taking required assessments
      const pendingLessons = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM lessons l
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = $2
         WHERE l.course_id = $1 AND l.is_required = TRUE AND COALESCE(lp.status, 'not_started') <> 'completed'`,
        [ass.course_id, enrollment.id]
      );
      if (Number(pendingLessons.rows[0]?.cnt || 0) > 0) {
        throw forbidden("Complete all required lessons in this course before starting the assessment");
      }

      // Check existing in_progress attempt or enforce attempt_limit atomically
      const existingAttempts = await tx.query<{
        id: string;
        attempt_number: number;
        status: string;
      }>(
        `SELECT id, attempt_number, status
         FROM assessment_attempts
         WHERE assessment_id = $1 AND user_id = $2
         ORDER BY attempt_number DESC`,
        [assessmentId, req.user!.id]
      );

      const inProgress = existingAttempts.rows.find((a) => a.status === "in_progress");
      if (inProgress) {
        return { attempt: inProgress, resumed: true };
      }

      if (existingAttempts.rows.length >= ass.attempt_limit) {
        throw conflict(`Maximum attempt limit (${ass.attempt_limit}) reached for this assessment`);
      }

      const nextNumber = existingAttempts.rows.length + 1;
      const inserted = await tx.query<{
        id: string;
        attempt_number: number;
        status: string;
        assessment_version_id: string;
        started_at: string;
      }>(
        `INSERT INTO assessment_attempts (
           assessment_id, assessment_version_id, enrollment_id, user_id,
           attempt_number, status, idempotency_key
         )
         VALUES ($1, $2, $3, $4, $5, 'in_progress', $6)
         RETURNING id, attempt_number, status, assessment_version_id, started_at`,
        [assessmentId, ass.active_version_id, enrollment.id, req.user!.id, nextNumber, idempotencyKey]
      );

      return { attempt: inserted.rows[0], resumed: false };
    });

    res.status(created.resumed ? 200 : 201).json(created);
  } catch (err) {
    next(err);
  }
});

assessmentRouter.post("/attempts/:attemptId/submit", authenticateToken, async (req, res, next) => {
  try {
    const body = z
      .object({
        answers: z.record(z.union([z.string(), z.array(z.string())])),
      })
      .parse(req.body);

    const db = getDb();
    const attemptId = req.params.attemptId;

    const attRes = await db.query<{
      id: string;
      assessment_id: string;
      assessment_version_id: string;
      user_id: string;
      status: string;
      started_at: string;
      passing_score_pct: number;
      time_limit_minutes: number;
      title: string;
      questions_json: McqQuestion[];
    }>(
      `SELECT aa.*, a.passing_score_pct, a.time_limit_minutes, a.title, av.questions_json
       FROM assessment_attempts aa
       JOIN assessments a ON a.id = aa.assessment_id
       JOIN assessment_versions av ON av.id = aa.assessment_version_id
       WHERE aa.id = $1`,
      [attemptId]
    );

    if (attRes.rows.length === 0) return next(notFound("Attempt not found"));
    const att = attRes.rows[0];
    if (att.user_id !== req.user!.id) {
      return next(forbidden("You can only submit your own assessment attempt"));
    }
    if (att.status !== "in_progress") {
      return next(conflict("This assessment attempt has already been submitted"));
    }

    const elapsedMinutes = (Date.now() - new Date(att.started_at).getTime()) / 60_000;
    if (elapsedMinutes > att.time_limit_minutes + 1) {
      return next(forbidden("Assessment time limit exceeded"));
    }

    const { result, engine } = await analyticsClient.gradeMcq(
      att.questions_json,
      body.answers,
      att.passing_score_pct,
      req.requestId
    );

    const updated = await db.transaction(async (tx) => {
      const row = await tx.query(
        `UPDATE assessment_attempts
         SET status = 'auto_graded',
             answers_json = $1::jsonb,
             score_points = $2,
             max_points = $3,
             score_pct = $4,
             passed = $5,
             grading_breakdown_json = $6::jsonb,
             submitted_at = NOW(),
             graded_at = NOW()
         WHERE id = $7 AND status = 'in_progress'
         RETURNING id, attempt_number, status, score_points::text, max_points::text, score_pct::text, passed, graded_at`,
        [
          JSON.stringify(body.answers),
          result.score_points,
          result.max_points,
          result.score_pct,
          result.passed,
          JSON.stringify(result.breakdown),
          attemptId,
        ]
      );
      if (row.rows.length === 0) {
        throw conflict("Attempt was concurrently submitted");
      }
      await recordAuditLog(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: "ASSESSMENT_AUTO_GRADED",
          resourceType: "assessment_attempt",
          resourceId: attemptId,
          requestId: req.requestId,
          details: { scorePct: result.score_pct, passed: result.passed, engine },
        },
        tx
      );
      return row.rows[0];
    });

    await enqueueJob({
      jobType: "send_notification",
      idempotencyKey: `graded:${attemptId}`,
      payload: {
        userId: req.user!.id,
        channel: "in_app",
        eventType: "assessment_graded",
        title: `${att.title} Graded (${result.score_pct}%)`,
        body: result.passed
          ? `You passed ${att.title} with ${result.score_pct}%.`
          : `You scored ${result.score_pct}% on ${att.title} (passing threshold: ${att.passing_score_pct}%).`,
      },
    });
    await processDueDatabaseJobs(5);

    res.json({
      attempt: {
        ...updated,
        scorePoints: Number(updated.score_points),
        maxPoints: Number(updated.max_points),
        scorePct: Number(updated.score_pct),
        breakdown: result.breakdown,
        gradingEngine: engine,
      },
    });
  } catch (err) {
    next(err);
  }
});

assessmentRouter.post(
  "/attempts/:attemptId/re-evaluate",
  authenticateToken,
  requireRoles("assessor", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const attRes = await db.query<{
        id: string;
        answers_json: Record<string, string | string[]>;
        passing_score_pct: number;
        questions_json: McqQuestion[];
      }>(
        `SELECT aa.id, aa.answers_json, a.passing_score_pct, av.questions_json
         FROM assessment_attempts aa
         JOIN assessments a ON a.id = aa.assessment_id
         JOIN assessment_versions av ON av.id = aa.assessment_version_id
         WHERE aa.id = $1`,
        [req.params.attemptId]
      );
      if (attRes.rows.length === 0) return next(notFound("Attempt not found"));
      const att = attRes.rows[0];

      const { result } = await analyticsClient.gradeMcq(
        att.questions_json,
        att.answers_json || {},
        att.passing_score_pct,
        req.requestId
      );

      await db.transaction(async (tx) => {
        await tx.query(
          `UPDATE assessment_attempts
           SET status = 're_evaluated',
               score_points = $1,
               max_points = $2,
               score_pct = $3,
               passed = $4,
               grading_breakdown_json = $5::jsonb,
               graded_at = NOW()
           WHERE id = $6`,
          [
            result.score_points,
            result.max_points,
            result.score_pct,
            result.passed,
            JSON.stringify(result.breakdown),
            att.id,
          ]
        );
        await recordAuditLog(
          {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: "ATTEMPT_RE_EVALUATED",
            resourceType: "assessment_attempt",
            resourceId: att.id,
            requestId: req.requestId,
            details: { scorePct: result.score_pct, passed: result.passed },
          },
          tx
        );
      });

      res.json({ ok: true, result });
    } catch (err) {
      next(err);
    }
  }
);
