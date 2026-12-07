import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { authenticateToken, optionalAuth, requireRoles } from "../../middleware/auth.js";
import { badRequest, conflict, forbidden, notFound } from "../../utils/httpErrors.js";
import { recordAuditLog } from "../audit/auditService.js";
import { signVideoPlaybackUrl } from "../integrations/storageService.js";

const createCourseSchema = z.object({
  slug: z.string().min(3).max(90).regex(/^[a-z0-9-]+$/),
  title: z.string().min(3).max(160),
  subtitle: z.string().max(240).optional().default(""),
  description: z.string().min(10).max(4000),
  category: z.string().min(2).max(80),
  level: z.enum(["Beginner", "Intermediate", "Advanced"]),
  estimatedHours: z.number().positive().max(500).optional().default(8),
  priceCents: z.number().int().min(0).max(500_000).optional().default(0),
  sequentialUnlock: z.boolean().optional().default(true),
  passingGradePct: z.number().int().min(1).max(100).optional().default(70),
  instructorId: z.string().uuid().optional(),
});

const updateCourseSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  subtitle: z.string().max(240).optional(),
  description: z.string().min(10).max(4000).optional(),
  category: z.string().min(2).max(80).optional(),
  level: z.enum(["Beginner", "Intermediate", "Advanced"]).optional(),
  priceCents: z.number().int().min(0).max(500_000).optional(),
  status: z.enum(["draft", "in_review", "published", "archived"]).optional(),
  sequentialUnlock: z.boolean().optional(),
  passingGradePct: z.number().int().min(1).max(100).optional(),
  branchName: z.string().min(1).max(80).optional().default("main"),
  changeSummary: z.string().min(3).max(300).optional().default("Course content updated"),
});

const topicSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().max(1000).optional().default(""),
  sortOrder: z.number().int().min(1).optional(),
});

const lessonSchema = z.object({
  title: z.string().min(2).max(160),
  lessonType: z.enum(["video", "reading", "resource", "assessment_gate"]),
  contentMarkdown: z.string().max(20_000).optional().default(""),
  videoAssetKey: z.string().max(200).optional().nullable(),
  durationMinutes: z.number().int().min(1).max(600).optional().default(12),
  attachmentKey: z.string().max(200).optional().nullable(),
  attachmentName: z.string().max(200).optional().nullable(),
  sortOrder: z.number().int().min(1).optional(),
  isRequired: z.boolean().optional().default(true),
});

export const courseRouter = Router();

courseRouter.get("/", optionalAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const level = typeof req.query.level === "string" ? req.query.level.trim() : "";
    const requestedStatus = typeof req.query.status === "string" ? req.query.status.trim() : "";

    const isPrivileged =
      req.user && ["admin", "course_author", "instructor", "assessor"].includes(req.user.role);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!isPrivileged) {
      conditions.push("c.status = 'published'");
    } else if (requestedStatus) {
      params.push(requestedStatus);
      conditions.push(`c.status = $${params.length}`);
    }

    if (category) {
      params.push(category);
      conditions.push(`c.category = $${params.length}`);
    }

    if (level) {
      params.push(level);
      conditions.push(`c.level = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(LOWER(c.title) LIKE $${params.length} OR LOWER(c.subtitle) LIKE $${params.length} OR LOWER(c.description) LIKE $${params.length})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRes = await db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM courses c ${whereClause}`,
      params
    );

    const listParams = [...params, limit, offset];
    const rowsRes = await db.query<{
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      category: string;
      level: string;
      estimated_hours: string;
      price_cents: number;
      currency: string;
      status: string;
      sequential_unlock: boolean;
      passing_grade_pct: number;
      version: number;
      instructor_id: string;
      instructor_name: string;
      author_id: string;
      author_name: string;
      lesson_count: string;
      enrolled_count: string;
      created_at: string;
    }>(
      `SELECT c.id, c.slug, c.title, c.subtitle, c.category, c.level,
              c.estimated_hours::text, c.price_cents, c.currency, c.status,
              c.sequential_unlock, c.passing_grade_pct, c.version,
              c.instructor_id, inst.full_name AS instructor_name,
              c.author_id, auth.full_name AS author_name,
              (SELECT COUNT(*)::text FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
              (SELECT COUNT(*)::text FROM enrollments e WHERE e.course_id = c.id AND e.status IN ('active', 'completed')) AS enrolled_count,
              c.created_at
       FROM courses c
       JOIN users inst ON inst.id = c.instructor_id
       JOIN users auth ON auth.id = c.author_id
       ${whereClause}
       ORDER BY c.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        subtitle: r.subtitle,
        category: r.category,
        level: r.level,
        estimatedHours: Number(r.estimated_hours),
        priceCents: r.price_cents,
        currency: r.currency,
        status: r.status,
        sequentialUnlock: r.sequential_unlock,
        passingGradePct: r.passing_grade_pct,
        version: r.version,
        instructorId: r.instructor_id,
        instructorName: r.instructor_name,
        authorId: r.author_id,
        authorName: r.author_name,
        lessonCount: Number(r.lesson_count),
        enrolledCount: Number(r.enrolled_count),
        createdAt: r.created_at,
      })),
      pagination: {
        page,
        limit,
        total: Number(countRes.rows[0]?.total || 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

courseRouter.get("/:slugOrId", optionalAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const key = req.params.slugOrId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);

    const courseRes = await db.query<{
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      description: string;
      category: string;
      level: string;
      estimated_hours: string;
      price_cents: number;
      currency: string;
      status: string;
      sequential_unlock: boolean;
      passing_grade_pct: number;
      version: number;
      instructor_id: string;
      instructor_name: string;
      author_id: string;
      author_name: string;
    }>(
      `SELECT c.*, inst.full_name AS instructor_name, auth.full_name AS author_name
       FROM courses c
       JOIN users inst ON inst.id = c.instructor_id
       JOIN users auth ON auth.id = c.author_id
       WHERE ${isUuid ? "c.id = $1" : "c.slug = $1"}`,
      [key]
    );

    if (courseRes.rows.length === 0) {
      return next(notFound("Course not found"));
    }

    const course = courseRes.rows[0];
    const isPrivileged =
      req.user &&
      (req.user.role === "admin" ||
        req.user.id === course.author_id ||
        req.user.id === course.instructor_id);

    if (course.status !== "published" && !isPrivileged) {
      return next(notFound("Course not found"));
    }

    const [topicsRes, lessonsRes, prereqsRes, assessmentsRes, assignmentsRes, revisionsRes] =
      await Promise.all([
        db.query<{ id: string; title: string; description: string; sort_order: number }>(
          "SELECT id, title, description, sort_order FROM topics WHERE course_id = $1 ORDER BY sort_order ASC",
          [course.id]
        ),
        db.query<{
          id: string;
          topic_id: string;
          title: string;
          lesson_type: string;
          duration_minutes: number;
          sort_order: number;
          is_required: boolean;
          attachment_name: string | null;
        }>(
          `SELECT id, topic_id, title, lesson_type, duration_minutes, sort_order, is_required, attachment_name
           FROM lessons WHERE course_id = $1 ORDER BY sort_order ASC`,
          [course.id]
        ),
        db.query<{ id: string; slug: string; title: string }>(
          `SELECT p.id, p.slug, p.title
           FROM course_prerequisites cp
           JOIN courses p ON p.id = cp.prerequisite_course_id
           WHERE cp.course_id = $1`,
          [course.id]
        ),
        db.query<{
          id: string;
          topic_id: string | null;
          title: string;
          description: string;
          passing_score_pct: number;
          attempt_limit: number;
          time_limit_minutes: number;
          due_at: string | null;
          is_required: boolean;
          active_version_id: string | null;
        }>(
          `SELECT id, topic_id, title, description, passing_score_pct, attempt_limit,
                  time_limit_minutes, due_at, is_required, active_version_id
           FROM assessments WHERE course_id = $1 ORDER BY created_at ASC`,
          [course.id]
        ),
        db.query<{
          id: string;
          topic_id: string | null;
          title: string;
          instructions: string;
          max_points: number;
          passing_score_pct: number;
          due_at: string | null;
          allow_late: boolean;
          late_penalty_pct: number;
          rubric_json: unknown;
          is_required: boolean;
        }>(
          `SELECT id, topic_id, title, instructions, max_points, passing_score_pct, due_at,
                  allow_late, late_penalty_pct, rubric_json, is_required
           FROM assignments WHERE course_id = $1 ORDER BY created_at ASC`,
          [course.id]
        ),
        db.query<{
          id: string;
          version: number;
          branch_name: string;
          change_summary: string;
          review_status: string;
          created_at: string;
          changed_by_name: string;
        }>(
          `SELECT cr.id, cr.version, cr.branch_name, cr.change_summary, cr.review_status, cr.created_at,
                  u.full_name AS changed_by_name
           FROM course_revisions cr
           JOIN users u ON u.id = cr.changed_by
           WHERE cr.course_id = $1
           ORDER BY cr.version DESC
           LIMIT 10`,
          [course.id]
        ),
      ]);

    let enrollment: {
      id: string;
      status: string;
      progressPct: number;
      enrolledAt: string;
      completedAt: string | null;
    } | null = null;
    const completedLessonIds = new Set<string>();

    if (req.user) {
      const enrRes = await db.query<{
        id: string;
        status: string;
        progress_pct: string;
        enrolled_at: string;
        completed_at: string | null;
      }>(
        "SELECT id, status, progress_pct::text, enrolled_at, completed_at FROM enrollments WHERE user_id = $1 AND course_id = $2",
        [req.user.id, course.id]
      );
      if (enrRes.rows.length > 0) {
        const e = enrRes.rows[0];
        enrollment = {
          id: e.id,
          status: e.status,
          progressPct: Number(e.progress_pct),
          enrolledAt: e.enrolled_at,
          completedAt: e.completed_at,
        };
        const progRes = await db.query<{ lesson_id: string }>(
          "SELECT lesson_id FROM lesson_progress WHERE enrollment_id = $1 AND status = 'completed'",
          [e.id]
        );
        for (const p of progRes.rows) {
          completedLessonIds.add(p.lesson_id);
        }
      }
    }

    // Build ordered lesson sequence across topics to compute server-side unlock status
    const orderedLessons: Array<(typeof lessonsRes.rows)[number] & { topicSortOrder: number }> = [];
    for (const topic of topicsRes.rows) {
      const topicLessons = lessonsRes.rows
        .filter((l) => l.topic_id === topic.id)
        .sort((a, b) => a.sort_order - b.sort_order);
      for (const l of topicLessons) {
        orderedLessons.push({ ...l, topicSortOrder: topic.sort_order });
      }
    }

    let previousRequiredCompleted = true;
    const lessonUnlockMap = new Map<string, boolean>();
    for (const l of orderedLessons) {
      const unlocked =
        isPrivileged ||
        !enrollment ||
        !course.sequential_unlock ||
        previousRequiredCompleted ||
        completedLessonIds.has(l.id);
      lessonUnlockMap.set(l.id, unlocked);
      if (l.is_required && !completedLessonIds.has(l.id)) {
        previousRequiredCompleted = false;
      }
    }

    res.json({
      course: {
        id: course.id,
        slug: course.slug,
        title: course.title,
        subtitle: course.subtitle,
        description: course.description,
        category: course.category,
        level: course.level,
        estimatedHours: Number(course.estimated_hours),
        priceCents: course.price_cents,
        currency: course.currency,
        status: course.status,
        sequentialUnlock: course.sequential_unlock,
        passingGradePct: course.passing_grade_pct,
        version: course.version,
        instructorId: course.instructor_id,
        instructorName: course.instructor_name,
        authorId: course.author_id,
        authorName: course.author_name,
      },
      prerequisites: prereqsRes.rows,
      enrollment,
      topics: topicsRes.rows.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        sortOrder: t.sort_order,
        lessons: lessonsRes.rows
          .filter((l) => l.topic_id === t.id)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((l) => ({
            id: l.id,
            title: l.title,
            lessonType: l.lesson_type,
            durationMinutes: l.duration_minutes,
            sortOrder: l.sort_order,
            isRequired: l.is_required,
            attachmentName: l.attachment_name,
            completed: completedLessonIds.has(l.id),
            unlocked: enrollment ? Boolean(lessonUnlockMap.get(l.id)) : false,
          })),
      })),
      assessments: assessmentsRes.rows.map((a) => ({
        id: a.id,
        topicId: a.topic_id,
        title: a.title,
        description: a.description,
        passingScorePct: a.passing_score_pct,
        attemptLimit: a.attempt_limit,
        timeLimitMinutes: a.time_limit_minutes,
        dueAt: a.due_at,
        isRequired: a.is_required,
        hasActiveVersion: Boolean(a.active_version_id),
      })),
      assignments: assignmentsRes.rows.map((a) => ({
        id: a.id,
        topicId: a.topic_id,
        title: a.title,
        instructions: a.instructions,
        maxPoints: a.max_points,
        passingScorePct: a.passing_score_pct,
        dueAt: a.due_at,
        allowLate: a.allow_late,
        latePenaltyPct: a.late_penalty_pct,
        rubric: a.rubric_json,
        isRequired: a.is_required,
      })),
      revisions: revisionsRes.rows.map((r) => ({
        id: r.id,
        version: r.version,
        branchName: r.branch_name,
        changeSummary: r.change_summary,
        reviewStatus: r.review_status,
        changedByName: r.changed_by_name,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

courseRouter.post(
  "/",
  authenticateToken,
  requireRoles("course_author", "admin"),
  async (req, res, next) => {
    try {
      const parsed = createCourseSchema.parse(req.body);
      const db = getDb();

      const slugCheck = await db.query<{ id: string }>(
        "SELECT id FROM courses WHERE slug = $1",
        [parsed.slug]
      );
      if (slugCheck.rows.length > 0) {
        return next(conflict("A course with this slug already exists"));
      }

      const instructorId = parsed.instructorId || req.user!.id;
      const created = await db.transaction(async (tx) => {
        const resCourse = await tx.query<{ id: string; slug: string; title: string; status: string }>(
          `INSERT INTO courses (
             slug, title, subtitle, description, category, level, estimated_hours,
             instructor_id, author_id, price_cents, sequential_unlock, passing_grade_pct, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'draft')
           RETURNING id, slug, title, status`,
          [
            parsed.slug,
            parsed.title,
            parsed.subtitle,
            parsed.description,
            parsed.category,
            parsed.level,
            parsed.estimatedHours,
            instructorId,
            req.user!.id,
            parsed.priceCents,
            parsed.sequentialUnlock,
            parsed.passingGradePct,
          ]
        );
        const c = resCourse.rows[0];
        await tx.query(
          `INSERT INTO course_revisions (course_id, version, changed_by, branch_name, change_summary, review_status, snapshot_json)
           VALUES ($1, 1, $2, 'main', 'Initial course draft created', 'approved', $3::jsonb)`,
          [c.id, req.user!.id, JSON.stringify(parsed)]
        );
        await recordAuditLog(
          {
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: "COURSE_CREATED",
            resourceType: "course",
            resourceId: c.id,
            requestId: req.requestId,
          },
          tx
        );
        return c;
      });

      res.status(201).json({ course: created });
    } catch (err) {
      next(err);
    }
  }
);

courseRouter.patch(
  "/:id",
  authenticateToken,
  requireRoles("course_author", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const parsed = updateCourseSchema.parse(req.body);
      const db = getDb();
      const courseId = req.params.id;

      const existing = await db.query<{
        id: string;
        author_id: string;
        instructor_id: string;
        version: number;
        title: string;
        subtitle: string;
        description: string;
        category: string;
        level: string;
        price_cents: number;
        status: string;
        sequential_unlock: boolean;
        passing_grade_pct: number;
      }>("SELECT * FROM courses WHERE id = $1", [courseId]);

      if (existing.rows.length === 0) {
        return next(notFound("Course not found"));
      }
      const c = existing.rows[0];
      if (
        req.user!.role !== "admin" &&
        c.author_id !== req.user!.id &&
        c.instructor_id !== req.user!.id
      ) {
        return next(forbidden("You can only modify courses you own or instruct"));
      }

      const nextVersion = c.version + 1;
      const updated = await db.transaction(async (tx) => {
        const row = await tx.query(
          `UPDATE courses
           SET title = $1,
               subtitle = $2,
               description = $3,
               category = $4,
               level = $5,
               price_cents = $6,
               status = $7,
               sequential_unlock = $8,
               passing_grade_pct = $9,
               version = $10,
               updated_at = NOW()
           WHERE id = $11
           RETURNING id, slug, title, status, version`,
          [
            parsed.title ?? c.title,
            parsed.subtitle ?? c.subtitle,
            parsed.description ?? c.description,
            parsed.category ?? c.category,
            parsed.level ?? c.level,
            parsed.priceCents ?? c.price_cents,
            parsed.status ?? c.status,
            parsed.sequentialUnlock ?? c.sequential_unlock,
            parsed.passingGradePct ?? c.passing_grade_pct,
            nextVersion,
            courseId,
          ]
        );

        await tx.query(
          `INSERT INTO course_revisions (course_id, version, changed_by, branch_name, change_summary, review_status, snapshot_json)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [
            courseId,
            nextVersion,
            req.user!.id,
            parsed.branchName,
            parsed.changeSummary,
            req.user!.role === "admin" ? "approved" : "pending",
            JSON.stringify(parsed),
          ]
        );
        return row.rows[0];
      });

      res.json({ course: updated });
    } catch (err) {
      next(err);
    }
  }
);

courseRouter.post(
  "/:id/topics",
  authenticateToken,
  requireRoles("course_author", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const parsed = topicSchema.parse(req.body);
      const db = getDb();
      const courseRes = await db.query<{ id: string; author_id: string; instructor_id: string }>(
        "SELECT id, author_id, instructor_id FROM courses WHERE id = $1",
        [req.params.id]
      );
      if (courseRes.rows.length === 0) {
        return next(notFound("Course not found"));
      }
      const c = courseRes.rows[0];
      if (req.user!.role !== "admin" && c.author_id !== req.user!.id && c.instructor_id !== req.user!.id) {
        return next(forbidden("Not authorized to add topics to this course"));
      }

      const maxOrderRes = await db.query<{ max_order: number | null }>(
        "SELECT MAX(sort_order) AS max_order FROM topics WHERE course_id = $1",
        [c.id]
      );
      const sortOrder = parsed.sortOrder ?? (Number(maxOrderRes.rows[0]?.max_order || 0) + 1);

      const topic = await db.query(
        `INSERT INTO topics (course_id, title, description, sort_order)
         VALUES ($1, $2, $3, $4)
         RETURNING id, course_id, title, description, sort_order`,
        [c.id, parsed.title, parsed.description, sortOrder]
      );
      res.status(201).json({ topic: topic.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

courseRouter.post(
  "/topics/:topicId/lessons",
  authenticateToken,
  requireRoles("course_author", "instructor", "admin"),
  async (req, res, next) => {
    try {
      const parsed = lessonSchema.parse(req.body);
      const db = getDb();
      const topicRes = await db.query<{
        id: string;
        course_id: string;
        author_id: string;
        instructor_id: string;
      }>(
        `SELECT t.id, t.course_id, c.author_id, c.instructor_id
         FROM topics t
         JOIN courses c ON c.id = t.course_id
         WHERE t.id = $1`,
        [req.params.topicId]
      );
      if (topicRes.rows.length === 0) {
        return next(notFound("Topic not found"));
      }
      const t = topicRes.rows[0];
      if (req.user!.role !== "admin" && t.author_id !== req.user!.id && t.instructor_id !== req.user!.id) {
        return next(forbidden("Not authorized to add lessons to this course"));
      }

      const maxOrderRes = await db.query<{ max_order: number | null }>(
        "SELECT MAX(sort_order) AS max_order FROM lessons WHERE topic_id = $1",
        [t.id]
      );
      const sortOrder = parsed.sortOrder ?? (Number(maxOrderRes.rows[0]?.max_order || 0) + 1);

      const lesson = await db.query(
        `INSERT INTO lessons (
           topic_id, course_id, title, lesson_type, content_markdown,
           video_asset_key, duration_minutes, attachment_key, attachment_name, sort_order, is_required
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          t.id,
          t.course_id,
          parsed.title,
          parsed.lessonType,
          parsed.contentMarkdown,
          parsed.videoAssetKey ?? null,
          parsed.durationMinutes,
          parsed.attachmentKey ?? null,
          parsed.attachmentName ?? null,
          sortOrder,
          parsed.isRequired,
        ]
      );
      res.status(201).json({ lesson: lesson.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Server-side Sequential Lesson Player Gate (Capstone Security Requirement):
 * A learner CANNOT unlock restricted lessons by manipulating browser state or calling this directly.
 */
courseRouter.get("/lessons/:lessonId/play", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const lessonRes = await db.query<{
      id: string;
      topic_id: string;
      course_id: string;
      title: string;
      lesson_type: string;
      content_markdown: string;
      video_asset_key: string | null;
      duration_minutes: number;
      attachment_key: string | null;
      attachment_name: string | null;
      sort_order: number;
      is_required: boolean;
      sequential_unlock: boolean;
      author_id: string;
      instructor_id: string;
    }>(
      `SELECT l.*, c.sequential_unlock, c.author_id, c.instructor_id
       FROM lessons l
       JOIN courses c ON c.id = l.course_id
       WHERE l.id = $1`,
      [req.params.lessonId]
    );

    if (lessonRes.rows.length === 0) {
      return next(notFound("Lesson not found"));
    }

    const lesson = lessonRes.rows[0];
    const isStaff =
      req.user!.role === "admin" ||
      req.user!.id === lesson.author_id ||
      req.user!.id === lesson.instructor_id;

    let enrollmentId: string | null = null;
    if (!isStaff) {
      const enr = await db.query<{ id: string; status: string }>(
        "SELECT id, status FROM enrollments WHERE user_id = $1 AND course_id = $2",
        [req.user!.id, lesson.course_id]
      );
      if (enr.rows.length === 0 || !["active", "completed"].includes(enr.rows[0].status)) {
        return next(forbidden("You must have an active enrollment to access this lesson"));
      }
      enrollmentId = enr.rows[0].id;

      if (lesson.sequential_unlock) {
        const ordered = await db.query<{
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
          [lesson.course_id, enrollmentId]
        );

        for (const item of ordered.rows) {
          if (item.id === lesson.id) break;
          if (item.is_required && !item.completed) {
            return next(
              forbidden("Complete previous required lessons before unlocking this lesson")
            );
          }
        }
      }
    }

    let videoPlayback: { playbackPath: string; expiresAt: number } | null = null;
    if (lesson.video_asset_key) {
      const signed = signVideoPlaybackUrl({
        assetKey: lesson.video_asset_key,
        userId: req.user!.id,
        lessonId: lesson.id,
      });
      videoPlayback = {
        playbackPath: signed.playbackPath,
        expiresAt: signed.expiresAt,
      };
    }

    if (enrollmentId) {
      await db.query(
        `INSERT INTO lesson_progress (enrollment_id, user_id, lesson_id, course_id, status)
         VALUES ($1, $2, $3, $4, 'in_progress')
         ON CONFLICT (enrollment_id, lesson_id) DO NOTHING`,
        [enrollmentId, req.user!.id, lesson.id, lesson.course_id]
      );
    }

    res.json({
      lesson: {
        id: lesson.id,
        courseId: lesson.course_id,
        topicId: lesson.topic_id,
        title: lesson.title,
        lessonType: lesson.lesson_type,
        contentMarkdown: lesson.content_markdown,
        durationMinutes: lesson.duration_minutes,
        attachmentKey: lesson.attachment_key,
        attachmentName: lesson.attachment_name,
        videoPlayback,
      },
    });
  } catch (err) {
    next(err);
  }
});

courseRouter.post(
  "/:id/prerequisites",
  authenticateToken,
  requireRoles("course_author", "admin"),
  async (req, res, next) => {
    try {
      const body = z.object({ prerequisiteCourseIds: z.array(z.string().uuid()) }).parse(req.body);
      const db = getDb();
      const courseId = req.params.id;
      if (body.prerequisiteCourseIds.includes(courseId)) {
        return next(badRequest("A course cannot list itself as a prerequisite"));
      }
      await db.transaction(async (tx) => {
        await tx.query("DELETE FROM course_prerequisites WHERE course_id = $1", [courseId]);
        for (const pid of body.prerequisiteCourseIds) {
          await tx.query(
            "INSERT INTO course_prerequisites (course_id, prerequisite_course_id) VALUES ($1, $2)",
            [courseId, pid]
          );
        }
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
