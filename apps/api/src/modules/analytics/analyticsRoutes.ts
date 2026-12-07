import { Router } from "express";
import { getDb } from "../../db/client.js";
import { authenticateToken, requireRoles } from "../../middleware/auth.js";
import { analyticsClient } from "../integrations/analyticsClient.js";

export const analyticsRouter = Router();

analyticsRouter.get(
  "/analytics/overview",
  authenticateToken,
  requireRoles("instructor", "course_author", "assessor", "admin"),
  async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.query<{
        user_id: string;
        full_name: string;
        email: string;
        course_id: string;
        course_title: string;
        progress_pct: string;
        enrollment_status: string;
        enrolled_at: string;
        avg_assessment_pct: string | null;
        failed_attempts: string;
        overdue_assignments: string;
        last_activity_at: string | null;
      }>(
        `SELECT e.user_id, u.full_name, u.email, e.course_id, c.title AS course_title,
                e.progress_pct::text, e.status AS enrollment_status, e.enrolled_at,
                (
                  SELECT ROUND(AVG(aa.score_pct), 2)::text
                  FROM assessment_attempts aa
                  JOIN assessments a ON a.id = aa.assessment_id
                  WHERE aa.user_id = e.user_id AND a.course_id = e.course_id
                    AND aa.status IN ('auto_graded', 're_evaluated')
                ) AS avg_assessment_pct,
                (
                  SELECT COUNT(*)::text
                  FROM assessment_attempts aa
                  JOIN assessments a ON a.id = aa.assessment_id
                  WHERE aa.user_id = e.user_id AND a.course_id = e.course_id
                    AND aa.status IN ('auto_graded', 're_evaluated') AND aa.passed = FALSE
                ) AS failed_attempts,
                (
                  SELECT COUNT(*)::text
                  FROM assignments asg
                  LEFT JOIN assignment_submissions sub
                    ON sub.assignment_id = asg.id AND sub.user_id = e.user_id
                  WHERE asg.course_id = e.course_id AND asg.due_at IS NOT NULL
                    AND asg.due_at < NOW() AND sub.id IS NULL
                ) AS overdue_assignments,
                GREATEST(
                  e.enrolled_at,
                  COALESCE((SELECT MAX(lp.updated_at) FROM lesson_progress lp WHERE lp.enrollment_id = e.id), e.enrolled_at)
                ) AS last_activity_at
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         JOIN courses c ON c.id = e.course_id
         WHERE e.status <> 'cancelled'`
      );

      const snapshots = rows.rows.map((r) => {
        const lastTs = r.last_activity_at ? new Date(r.last_activity_at).getTime() : Date.now();
        const daysInactive = Math.max(0, Math.floor((Date.now() - lastTs) / (1000 * 60 * 60 * 24)));
        return {
          user_id: r.user_id,
          full_name: r.full_name,
          email: r.email,
          course_id: r.course_id,
          course_title: r.course_title,
          progress_pct: Number(r.progress_pct),
          avg_assessment_pct: r.avg_assessment_pct !== null ? Number(r.avg_assessment_pct) : null,
          failed_attempts: Number(r.failed_attempts),
          overdue_assignments: Number(r.overdue_assignments),
          days_since_last_activity: daysInactive,
          enrollment_status: r.enrollment_status,
        };
      });

      const pythonAnalytics = await analyticsClient.computeCohortAnalytics(snapshots, req.requestId);
      if (pythonAnalytics) {
        return res.json({ source: "fastapi", ...pythonAnalytics });
      }

      // Lightweight fallback summary if FastAPI service isn't started separately
      const total = snapshots.length;
      const completed = snapshots.filter((s) => s.enrollment_status === "completed").length;
      const avgProg = total
        ? Number((snapshots.reduce((a, b) => a + b.progress_pct, 0) / total).toFixed(2))
        : 0;

      const atRisk = snapshots
        .filter((s) => s.overdue_assignments > 0 || s.failed_attempts >= 2 || s.days_since_last_activity >= 14)
        .map((s) => ({
          user_id: s.user_id,
          full_name: s.full_name,
          email: s.email,
          course_id: s.course_id,
          course_title: s.course_title,
          risk_level: s.overdue_assignments > 0 || s.failed_attempts >= 2 ? "high" : "medium",
          risk_score: 60,
          risk_reasons: [
            ...(s.overdue_assignments > 0 ? [`${s.overdue_assignments} overdue assignment(s)`] : []),
            ...(s.failed_attempts >= 2 ? [`${s.failed_attempts} failed attempts`] : []),
          ],
          progress_pct: s.progress_pct,
          avg_assessment_pct: s.avg_assessment_pct,
        }));

      res.json({
        source: "express-fallback",
        total_enrollments: total,
        overall_completion_rate_pct: total ? Number(((completed / total) * 100).toFixed(2)) : 0,
        average_progress_pct: avgProg,
        average_assessment_pct: null,
        at_risk_count: atRisk.length,
        high_risk_count: atRisk.filter((r) => r.risk_level === "high").length,
        courses: [],
        score_distribution: [],
        at_risk_learners: atRisk,
      });
    } catch (err) {
      next(err);
    }
  }
);
