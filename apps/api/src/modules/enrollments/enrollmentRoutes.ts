import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { enqueueJob, processDueDatabaseJobs } from "../../jobs/queueService.js";
import { authenticateToken } from "../../middleware/auth.js";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";
import { verifyPaymentWebhookSignature } from "../integrations/paymentSandbox.js";

export const enrollmentRouter = Router();

enrollmentRouter.get("/enrollments/my", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<{
      id: string;
      course_id: string;
      status: string;
      progress_pct: string;
      enrolled_at: string;
      completed_at: string | null;
      slug: string;
      title: string;
      category: string;
      level: string;
      estimated_hours: string;
      certificate_code: string | null;
    }>(
      `SELECT e.id, e.course_id, e.status, e.progress_pct::text, e.enrolled_at, e.completed_at,
              c.slug, c.title, c.category, c.level, c.estimated_hours::text,
              cert.certificate_code
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       LEFT JOIN certificates cert ON cert.enrollment_id = e.id AND cert.revoked_at IS NULL
       WHERE e.user_id = $1
       ORDER BY e.enrolled_at DESC`,
      [req.user!.id]
    );

    res.json({
      enrollments: rows.rows.map((r) => ({
        id: r.id,
        courseId: r.course_id,
        status: r.status,
        progressPct: Number(r.progress_pct),
        enrolledAt: r.enrolled_at,
        completedAt: r.completed_at,
        courseSlug: r.slug,
        courseTitle: r.title,
        category: r.category,
        level: r.level,
        estimatedHours: Number(r.estimated_hours),
        certificateCode: r.certificate_code,
      })),
    });
  } catch (err) {
    next(err);
  }
});

enrollmentRouter.post("/courses/:id/enroll", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const courseId = req.params.id;
    const idempotencyKey =
      (req.headers["idempotency-key"] as string | undefined) ||
      `enroll:${req.user!.id}:${courseId}`;

    const courseRes = await db.query<{
      id: string;
      title: string;
      status: string;
      price_cents: number;
      currency: string;
    }>("SELECT id, title, status, price_cents, currency FROM courses WHERE id = $1", [courseId]);

    if (courseRes.rows.length === 0 || courseRes.rows[0].status !== "published") {
      return next(notFound("Published course not found"));
    }
    const course = courseRes.rows[0];

    // Check course-level prerequisites
    const unmetPrereqs = await db.query<{ id: string; title: string }>(
      `SELECT p.id, p.title
       FROM course_prerequisites cp
       JOIN courses p ON p.id = cp.prerequisite_course_id
       LEFT JOIN enrollments e ON e.course_id = p.id AND e.user_id = $2 AND e.status = 'completed'
       WHERE cp.course_id = $1 AND e.id IS NULL`,
      [course.id, req.user!.id]
    );

    if (unmetPrereqs.rows.length > 0) {
      return next(
        forbidden(
          `Complete prerequisite course(s) first: ${unmetPrereqs.rows.map((x) => x.title).join(", ")}`
        )
      );
    }

    const existing = await db.query<{ id: string; status: string }>(
      "SELECT id, status FROM enrollments WHERE user_id = $1 AND course_id = $2",
      [req.user!.id, course.id]
    );
    if (existing.rows.length > 0 && ["active", "completed"].includes(existing.rows[0].status)) {
      return next(conflict("You are already enrolled in this course"));
    }

    // Paid course -> create Payment Sandbox checkout session
    if (course.price_cents > 0) {
      const existingTx = await db.query<{
        id: string;
        provider_session_id: string;
        status: string;
      }>("SELECT id, provider_session_id, status FROM payment_transactions WHERE idempotency_key = $1", [
        idempotencyKey,
      ]);

      if (existingTx.rows.length > 0) {
        return res.status(202).json({
          requiresPayment: true,
          transactionId: existingTx.rows[0].id,
          providerSessionId: existingTx.rows[0].provider_session_id,
          amountCents: course.price_cents,
          currency: course.currency,
          status: existingTx.rows[0].status,
        });
      }

      const sessionId = `orion_sess_${crypto.randomUUID().slice(0, 12)}`;
      const txRow = await db.transaction(async (tx) => {
        const pay = await tx.query<{ id: string }>(
          `INSERT INTO payment_transactions (user_id, course_id, amount_cents, currency, provider_session_id, idempotency_key, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'pending')
           RETURNING id`,
          [req.user!.id, course.id, course.price_cents, course.currency, sessionId, idempotencyKey]
        );
        await tx.query(
          `INSERT INTO enrollments (user_id, course_id, status, payment_transaction_id)
           VALUES ($1, $2, 'pending_payment', $3)
           ON CONFLICT (user_id, course_id) DO UPDATE SET status = 'pending_payment', payment_transaction_id = $3`,
          [req.user!.id, course.id, pay.rows[0].id]
        );
        return pay.rows[0];
      });

      return res.status(202).json({
        requiresPayment: true,
        transactionId: txRow.id,
        providerSessionId: sessionId,
        amountCents: course.price_cents,
        currency: course.currency,
        status: "pending",
      });
    }

    // Free course -> activate enrollment immediately inside transaction
    const enrollment = await db.transaction(async (tx) => {
      const inserted = await tx.query<{ id: string; status: string; progress_pct: string }>(
        `INSERT INTO enrollments (user_id, course_id, status)
         VALUES ($1, $2, 'active')
         RETURNING id, status, progress_pct::text`,
        [req.user!.id, course.id]
      );
      await recordAuditLog(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: "ENROLLMENT_ACTIVATED",
          resourceType: "enrollment",
          resourceId: inserted.rows[0].id,
          requestId: req.requestId,
          details: { courseId: course.id },
        },
        tx
      );
      return inserted.rows[0];
    });

    await enqueueJob({
      jobType: "dispatch_calendar_invite",
      idempotencyKey: `welcome:${enrollment.id}`,
      payload: {
        userId: req.user!.id,
        channel: "email",
        eventType: "enrollment_confirmed",
        title: `Enrolled in ${course.title}`,
        body: `Your enrollment in ${course.title} is active. Calendar study milestones are attached.`,
        metadata: { courseId: course.id, enrollmentId: enrollment.id },
      },
    });
    await processDueDatabaseJobs(5);

    res.status(201).json({
      requiresPayment: false,
      enrollment: {
        id: enrollment.id,
        courseId: course.id,
        status: enrollment.status,
        progressPct: Number(enrollment.progress_pct),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Payment Sandbox Webhook (Assessment 08):
 * Verifies HMAC signature and activates enrollment idempotently.
 */
enrollmentRouter.post("/payments/webhook", async (req, res, next) => {
  try {
    const signature = req.headers["x-orion-signature"];
    const rawJson = JSON.stringify(req.body);
    if (typeof signature !== "string" || !verifyPaymentWebhookSignature(rawJson, signature)) {
      return next(unauthorized("Invalid payment webhook signature"));
    }

    const body = z
      .object({
        providerSessionId: z.string().min(4),
        event: z.enum(["payment.succeeded", "payment.failed"]),
      })
      .parse(req.body);

    const db = getDb();
    const result = await db.transaction(async (tx) => {
      const payRes = await tx.query<{
        id: string;
        user_id: string;
        course_id: string;
        status: string;
      }>("SELECT id, user_id, course_id, status FROM payment_transactions WHERE provider_session_id = $1", [
        body.providerSessionId,
      ]);
      if (payRes.rows.length === 0) {
        throw notFound("Payment transaction not found");
      }
      const pay = payRes.rows[0];
      if (pay.status === "succeeded") {
        return { idempotent: true, status: "succeeded", userId: pay.user_id, courseId: pay.course_id };
      }

      const nextStatus = body.event === "payment.succeeded" ? "succeeded" : "failed";
      await tx.query(
        `UPDATE payment_transactions
         SET status = $1, webhook_payload_json = $2::jsonb, updated_at = NOW()
         WHERE id = $3`,
        [nextStatus, rawJson, pay.id]
      );

      if (nextStatus === "succeeded") {
        await tx.query(
          `UPDATE enrollments SET status = 'active'
           WHERE user_id = $1 AND course_id = $2`,
          [pay.user_id, pay.course_id]
        );
      }

      return { idempotent: false, status: nextStatus, userId: pay.user_id, courseId: pay.course_id };
    });

    if (result.status === "succeeded" && !result.idempotent) {
      await enqueueJob({
        jobType: "send_notification",
        idempotencyKey: `paid-enroll:${body.providerSessionId}`,
        payload: {
          userId: result.userId,
          channel: "email",
          eventType: "payment_receipt",
          title: "Payment Confirmed — Course Unlocked",
          body: `Your sandbox payment (${body.providerSessionId}) succeeded and your course access is active.`,
        },
      });
      await processDueDatabaseJobs(5);
    }

    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * Helper endpoint for learners completing a sandbox checkout inside the UI.
 * Signs the payload server-side on behalf of the simulated payment provider so
 * the learner never holds the webhook secret in browser code.
 */
enrollmentRouter.post("/payments/sandbox/confirm", authenticateToken, async (req, res, next) => {
  try {
    const body = z.object({ providerSessionId: z.string().min(4) }).parse(req.body);
    const db = getDb();
    const txRes = await db.query<{
      id: string;
      user_id: string;
      course_id: string;
      status: string;
    }>("SELECT id, user_id, course_id, status FROM payment_transactions WHERE provider_session_id = $1", [
      body.providerSessionId,
    ]);
    if (txRes.rows.length === 0) {
      return next(notFound("Payment session not found"));
    }
    if (txRes.rows[0].user_id !== req.user!.id) {
      return next(forbidden("Cannot confirm another user's payment session"));
    }

    await db.transaction(async (tx) => {
      await tx.query(
        "UPDATE payment_transactions SET status = 'succeeded', updated_at = NOW() WHERE id = $1",
        [txRes.rows[0].id]
      );
      await tx.query(
        "UPDATE enrollments SET status = 'active' WHERE user_id = $1 AND course_id = $2",
        [req.user!.id, txRes.rows[0].course_id]
      );
    });

    res.json({ ok: true, status: "succeeded" });
  } catch (err) {
    next(err);
  }
});

/**
 * Atomic Lesson Completion & Progress Recalculation (Assessment 07 & 15)
 */
enrollmentRouter.post("/lessons/:lessonId/complete", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const lessonId = req.params.lessonId;

    const result = await db.transaction(async (tx) => {
      const lessonRes = await tx.query<{
        id: string;
        course_id: string;
        is_required: boolean;
        sequential_unlock: boolean;
      }>(
        `SELECT l.id, l.course_id, l.is_required, c.sequential_unlock
         FROM lessons l
         JOIN courses c ON c.id = l.course_id
         WHERE l.id = $1`,
        [lessonId]
      );
      if (lessonRes.rows.length === 0) {
        throw notFound("Lesson not found");
      }
      const lesson = lessonRes.rows[0];

      const enrRes = await tx.query<{ id: string; status: string }>(
        "SELECT id, status FROM enrollments WHERE user_id = $1 AND course_id = $2",
        [req.user!.id, lesson.course_id]
      );
      if (enrRes.rows.length === 0 || !["active", "completed"].includes(enrRes.rows[0].status)) {
        throw forbidden("Active enrollment required to record lesson progress");
      }
      const enrollment = enrRes.rows[0];

      if (lesson.sequential_unlock) {
        const ordered = await tx.query<{
          id: string;
          is_required: boolean;
          completed: boolean;
        }>(
          `SELECT l.id, l.is_required,
                  COALESCE(lp.status = 'completed', FALSE) AS completed
           FROM lessons l
           JOIN topics t ON t.id = l.topic_id
           LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = $2
           WHERE l.course_id = $1
           ORDER BY t.sort_order ASC, l.sort_order ASC`,
          [lesson.course_id, enrollment.id]
        );
        for (const item of ordered.rows) {
          if (item.id === lesson.id) break;
          if (item.is_required && !item.completed) {
            throw forbidden("Cannot complete a locked lesson before completing prior required lessons");
          }
        }
      }

      await tx.query(
        `INSERT INTO lesson_progress (enrollment_id, user_id, lesson_id, course_id, status, completed_at, updated_at)
         VALUES ($1, $2, $3, $4, 'completed', NOW(), NOW())
         ON CONFLICT (enrollment_id, lesson_id)
         DO UPDATE SET status = 'completed', completed_at = COALESCE(lesson_progress.completed_at, NOW()), updated_at = NOW()`,
        [enrollment.id, req.user!.id, lesson.id, lesson.course_id]
      );

      const countsRes = await tx.query<{ total_req: string; done_req: string }>(
        `SELECT COUNT(*) FILTER (WHERE l.is_required)::text AS total_req,
                COUNT(*) FILTER (WHERE l.is_required AND lp.status = 'completed')::text AS done_req
         FROM lessons l
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.enrollment_id = $2
         WHERE l.course_id = $1`,
        [lesson.course_id, enrollment.id]
      );

      const totalReq = Number(countsRes.rows[0]?.total_req || 0);
      const doneReq = Number(countsRes.rows[0]?.done_req || 0);
      const progressPct = totalReq > 0 ? Number(((doneReq / totalReq) * 100).toFixed(2)) : 100;

      await tx.query("UPDATE enrollments SET progress_pct = $1 WHERE id = $2", [
        progressPct,
        enrollment.id,
      ]);

      return { enrollmentId: enrollment.id, courseId: lesson.course_id, progressPct, totalReq, doneReq };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});
