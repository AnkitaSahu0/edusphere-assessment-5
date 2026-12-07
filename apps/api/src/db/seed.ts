import bcrypt from "bcryptjs";
import { DatabaseClient, getDb } from "./client.js";
import { runMigrations } from "./migrate.js";
import { logger } from "../utils/logger.js";

export const SEEDED_ACCOUNTS = [
  {
    email: "admin@orionlms.org",
    password: "OrionAdmin#2026!",
    fullName: "Siddharth Rao",
    role: "admin",
    initials: "SR",
    department: "Platform Operations",
  },
  {
    email: "ananya.desai@orionlms.org",
    password: "AuthorCourse#2026!",
    fullName: "Ananya Desai",
    role: "course_author",
    initials: "AD",
    department: "Curriculum Architecture",
  },
  {
    email: "dr.kabir.sharma@orionlms.org",
    password: "InstructorEdu#2026!",
    fullName: "Dr. Kabir Sharma",
    role: "instructor",
    initials: "KS",
    department: "Distributed Systems Faculty",
  },
  {
    email: "vikram.menon@orionlms.org",
    password: "AssessorGrade#2026!",
    fullName: "Vikram Menon",
    role: "assessor",
    initials: "VM",
    department: "Academic Evaluation Board",
  },
  {
    email: "meera.nair@orionlms.org",
    password: "LearnerStudy#2026!",
    fullName: "Meera Nair",
    role: "learner",
    initials: "MN",
    department: "Systems Engineering Cohort",
  },
] as const;

export async function seedDatabase(db: DatabaseClient = getDb()): Promise<void> {
  const existingUsers = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM users");
  if (Number(existingUsers.rows[0]?.count || 0) > 0) {
    return;
  }

  const userIds: Record<string, string> = {};
  for (const acc of SEEDED_ACCOUNTS) {
    const hash = await bcrypt.hash(acc.password, 10);
    const res = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, avatar_initials, department)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [acc.email, hash, acc.fullName, acc.role, acc.initials, acc.department]
    );
    userIds[acc.role] = res.rows[0].id;
  }

  // Secondary completed learner for analytics & certificate verification showcase
  const secondLearnerHash = await bcrypt.hash("LearnerCohort#2026!", 10);
  const rohanRes = await db.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role, avatar_initials, department)
     VALUES ('rohan.iyer@orionlms.org', $1, 'Rohan Iyer', 'learner', 'RI', 'Systems Engineering Cohort')
     RETURNING id`,
    [secondLearnerHash]
  );
  const rohanId = rohanRes.rows[0].id;

  // Course 1: Distributed Systems & PostgreSQL Engineering (Free, Sequential)
  const c1 = (
    await db.query<{ id: string }>(
      `INSERT INTO courses (
         slug, title, subtitle, description, category, level, estimated_hours,
         instructor_id, author_id, price_cents, status, sequential_unlock, passing_grade_pct, version
       ) VALUES (
         'distributed-systems-postgresql',
         'Distributed Systems & PostgreSQL Engineering',
         'Transactions, isolation anomalies, indexing strategies, and failure-resilient service boundaries.',
         'Master relational data modeling, row-level locking with FOR UPDATE, idempotent API design, and transactional consistency across multi-service architectures.',
         'Backend & Data',
         'Advanced',
         14.5,
         $1, $2, 0, 'published', TRUE, 70, 2
       ) RETURNING id`,
      [userIds.instructor, userIds.course_author]
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO course_revisions (course_id, version, changed_by, branch_name, change_summary, review_status, reviewed_by, reviewed_at)
     VALUES
     ($1, 1, $2, 'main', 'Initial syllabus and PostgreSQL schema labs', 'approved', $3, NOW()),
     ($1, 2, $2, 'curriculum/isolation-labs', 'Added concurrency control & FOR UPDATE assessment gate', 'approved', $3, NOW())`,
    [c1, userIds.course_author, userIds.admin]
  );

  const c1t1 = (
    await db.query<{ id: string }>(
      `INSERT INTO topics (course_id, title, description, sort_order)
       VALUES ($1, 'Module 1: Relational Modeling & Concurrency', 'Constraints, indexes, and transactional isolation.', 1)
       RETURNING id`,
      [c1]
    )
  ).rows[0].id;

  const c1t2 = (
    await db.query<{ id: string }>(
      `INSERT INTO topics (course_id, title, description, sort_order)
       VALUES ($1, 'Module 2: Idempotency & Service Resilience', 'Safe retries, outbox patterns, and verification.', 2)
       RETURNING id`,
      [c1]
    )
  ).rows[0].id;

  const c1l1 = (
    await db.query<{ id: string }>(
      `INSERT INTO lessons (topic_id, course_id, title, lesson_type, content_markdown, video_asset_key, duration_minutes, sort_order, is_required)
       VALUES ($1, $2, 'ACID Transactions & Row-Level Locking', 'video', $3, 'ds-pg-01-locking.mp4', 18, 1, TRUE) RETURNING id`,
      [
        c1t1,
        c1,
        "### Key Engineering Concepts\n\nWhen multiple requests contend for a bounded resource (such as assessment attempt counters or seat inventory), reading a count outside a transaction creates a **Time-of-Check to Time-of-Use (TOCTOU)** race.\n\n1. Wrap read + validate + insert inside a single `BEGIN ... COMMIT` transaction.\n2. Lock the parent enrollment row with `SELECT ... FOR UPDATE`.\n3. Backstop business limits with database `UNIQUE` constraints.",
      ]
    )
  ).rows[0].id;

  const c1l2 = (
    await db.query<{ id: string }>(
      `INSERT INTO lessons (topic_id, course_id, title, lesson_type, content_markdown, duration_minutes, sort_order, is_required)
       VALUES ($1, $2, 'Indexing Measured Query Patterns', 'reading', $3, 14, 2, TRUE) RETURNING id`,
      [
        c1t1,
        c1,
        "### Composite Index Design\n\nOrder columns in composite B-tree indexes from **equality predicates first** (`user_id`, `status`) to **range or sort predicates last** (`created_at DESC`). Avoid unindexed `LIKE '%term%'` scans on high-cardinality tables.",
      ]
    )
  ).rows[0].id;

  const c1l3 = (
    await db.query<{ id: string }>(
      `INSERT INTO lessons (topic_id, course_id, title, lesson_type, content_markdown, video_asset_key, duration_minutes, sort_order, is_required)
       VALUES ($1, $2, 'Idempotent Webhooks & Safe Retries', 'video', $3, 'ds-pg-02-idempotency.mp4', 22, 1, TRUE) RETURNING id`,
      [
        c1t2,
        c1,
        "### Designing Retry-Safe APIs\n\nNetwork retries must never create duplicate enrollments, duplicate grades, or double charges. Persist an `idempotency_key` with a `UNIQUE` constraint and verify HMAC signatures before mutating state.",
      ]
    )
  ).rows[0].id;

  // Assessment for Course 1
  const c1Ass = (
    await db.query<{ id: string }>(
      `INSERT INTO assessments (course_id, topic_id, title, description, passing_score_pct, attempt_limit, time_limit_minutes, is_required)
       VALUES (
         $1, $2, 'Concurrency & Data Integrity Check',
         'Evaluates mastery of database transactions, attempt-limit locking, and idempotency.',
         70, 3, 25, TRUE
       ) RETURNING id`,
      [c1, c1t2]
    )
  ).rows[0].id;

  const c1Questions = [
    {
      id: "q1",
      type: "single_choice",
      prompt: "Which PostgreSQL clause locks a parent row within a transaction to prevent concurrent attempt-limit races?",
      options: ["SELECT ... FOR UPDATE", "SELECT ... NOLOCK", "EXPLAIN ANALYZE", "GROUP BY"],
      correct_answers: ["SELECT ... FOR UPDATE"],
      points: 10,
    },
    {
      id: "q2",
      type: "multi_choice",
      prompt: "Select all mechanisms that prevent duplicate mutations during network retries.",
      options: [
        "Idempotency-Key with UNIQUE constraint",
        "Client-side button disable only",
        "Atomic state transition WHERE status = 'in_progress'",
        "Increasing HTTP timeout to 10 minutes",
      ],
      correct_answers: [
        "Idempotency-Key with UNIQUE constraint",
        "Atomic state transition WHERE status = 'in_progress'",
      ],
      points: 10,
    },
    {
      id: "q3",
      type: "single_choice",
      prompt: "Where must sequential lesson unlock and certificate eligibility checks be enforced?",
      options: [
        "In Next.js React state",
        "In localStorage",
        "Authoritatively on the backend API and database",
        "In CSS visibility classes",
      ],
      correct_answers: ["Authoritatively on the backend API and database"],
      points: 10,
    },
  ];

  const c1Ver = (
    await db.query<{ id: string }>(
      `INSERT INTO assessment_versions (assessment_id, version_number, questions_json, total_points, created_by)
       VALUES ($1, 1, $2::jsonb, 30, $3) RETURNING id`,
      [c1Ass, JSON.stringify(c1Questions), userIds.course_author]
    )
  ).rows[0].id;
  await db.query("UPDATE assessments SET active_version_id = $1 WHERE id = $2", [c1Ver, c1Ass]);

  // Assignment for Course 1
  const c1Asg = (
    await db.query<{ id: string }>(
      `INSERT INTO assignments (course_id, topic_id, title, instructions, max_points, passing_score_pct, late_penalty_pct, allow_late, rubric_json, is_required)
       VALUES (
         $1, $2, 'Architecture Brief: Transaction Boundaries',
         'Submit a short engineering design brief explaining how you would prevent duplicate assessment submissions and progress desynchronization under concurrent load.',
         100, 70, 10, TRUE, $3::jsonb, TRUE
       ) RETURNING id`,
      [
        c1,
        c1t2,
        JSON.stringify([
          { id: "boundaries", title: "Transaction & Lock Design", max_points: 40 },
          { id: "idempotency", title: "Idempotency & Retry Safety", max_points: 35 },
          { id: "testing", title: "Concurrency Test Strategy", max_points: 25 },
        ]),
      ]
    )
  ).rows[0].id;

  // Course 2: Applied FastAPI & Analytics Pipelines (Paid $79 USD)
  const c2 = (
    await db.query<{ id: string }>(
      `INSERT INTO courses (
         slug, title, subtitle, description, category, level, estimated_hours,
         instructor_id, author_id, price_cents, status, sequential_unlock, passing_grade_pct
       ) VALUES (
         'applied-fastapi-analytics',
         'Applied FastAPI & Analytics Pipelines',
         'Build typed Python grading engines, Pydantic validation boundaries, and cohort risk models.',
         'Design high-throughput FastAPI microservices with Pydantic v2 schemas, deterministic scoring rules, CSV ingestion pipelines, and pytest/HTTPX test suites.',
         'Python & Analytics',
         'Intermediate',
         10.0,
         $1, $2, 7900, 'published', TRUE, 75
       ) RETURNING id`,
      [userIds.instructor, userIds.course_author]
    )
  ).rows[0].id;

  const c2t1 = (
    await db.query<{ id: string }>(
      `INSERT INTO topics (course_id, title, description, sort_order)
       VALUES ($1, 'Module 1: Typed FastAPI Services', 'Pydantic validation, service keys, and latency budgets.', 1)
       RETURNING id`,
      [c2]
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO lessons (topic_id, course_id, title, lesson_type, content_markdown, video_asset_key, duration_minutes, sort_order, is_required)
     VALUES
     ($1, $2, 'Pydantic v2 Schema Boundaries', 'video', '### Strict Input Contracts\n\nReject malformed numeric ranges and empty identifiers at the FastAPI edge before running scoring math.', 'fastapi-01.mp4', 16, 1, TRUE),
     ($1, $2, 'Transparent At-Risk Cohort Rules', 'reading', '### Deterministic Risk Scoring\n\nExplainable rules outperform opaque scores in academic advising: surface overdue assignments, failed attempts, and inactivity windows clearly.', NULL, 12, 2, TRUE)`,
    [c2t1, c2]
  );

  const c2Ass = (
    await db.query<{ id: string }>(
      `INSERT INTO assessments (course_id, topic_id, title, description, passing_score_pct, attempt_limit, time_limit_minutes, is_required)
       VALUES ($1, $2, 'FastAPI Service Validation Quiz', 'Tests Pydantic validation and deterministic scoring concepts.', 75, 3, 20, TRUE)
       RETURNING id`,
      [c2, c2t1]
    )
  ).rows[0].id;

  const c2Ver = (
    await db.query<{ id: string }>(
      `INSERT INTO assessment_versions (assessment_id, version_number, questions_json, total_points, created_by)
       VALUES ($1, 1, $2::jsonb, 20, $3) RETURNING id`,
      [
        c2Ass,
        JSON.stringify([
          {
            id: "f1",
            type: "single_choice",
            prompt: "Which HTTP status code does FastAPI return automatically on Pydantic validation errors?",
            options: ["400", "401", "422", "500"],
            correct_answers: ["422"],
            points: 10,
          },
          {
            id: "f2",
            type: "single_choice",
            prompt: "Why use deterministic rules for at-risk learner indicators?",
            options: [
              "They are transparent, auditable, and reproducible",
              "They require GPU clusters",
              "They hide reasons from instructors",
              "They bypass validation",
            ],
            correct_answers: ["They are transparent, auditable, and reproducible"],
            points: 10,
          },
        ]),
        userIds.course_author,
      ]
    )
  ).rows[0].id;
  await db.query("UPDATE assessments SET active_version_id = $1 WHERE id = $2", [c2Ver, c2Ass]);

  // Course 3: Production Security & Cloud Reliability (Requires Course 1!)
  const c3 = (
    await db.query<{ id: string }>(
      `INSERT INTO courses (
         slug, title, subtitle, description, category, level, estimated_hours,
         instructor_id, author_id, price_cents, status, sequential_unlock, passing_grade_pct
       ) VALUES (
         'production-security-reliability',
         'Production Security & Cloud Reliability',
         'RBAC authorization, HMAC media signing, incident RCA, and CI/CD quality gates.',
         'Harden web platforms against privilege escalation, replay attacks, and operational incidents. Prerequisite: Distributed Systems & PostgreSQL Engineering.',
         'Security & DevOps',
         'Advanced',
         12.0,
         $1, $2, 0, 'published', TRUE, 75
       ) RETURNING id`,
      [userIds.instructor, userIds.course_author]
    )
  ).rows[0].id;

  await db.query(
    "INSERT INTO course_prerequisites (course_id, prerequisite_course_id) VALUES ($1, $2)",
    [c3, c1]
  );

  const c3t1 = (
    await db.query<{ id: string }>(
      `INSERT INTO topics (course_id, title, description, sort_order)
       VALUES ($1, 'Module 1: Server-Side Authorization & Signing', 'Zero-trust endpoints and short-lived URLs.', 1)
       RETURNING id`,
      [c3]
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO lessons (topic_id, course_id, title, lesson_type, content_markdown, duration_minutes, sort_order, is_required)
     VALUES ($1, $2, 'Preventing Client-State Tampering', 'reading', '### Server-Side Enforcement\n\nNever trust client-submitted grades, role claims, or unlock flags. Always derive eligibility from authoritative database state.', 15, 1, TRUE)`,
    [c3t1, c3]
  );

  // Course 4: Modern TypeScript & Accessible UI Systems (Free, Beginner)
  const c4 = (
    await db.query<{ id: string }>(
      `INSERT INTO courses (
         slug, title, subtitle, description, category, level, estimated_hours,
         instructor_id, author_id, price_cents, status, sequential_unlock, passing_grade_pct
       ) VALUES (
         'typescript-accessible-ui',
         'Modern TypeScript & Accessible UI Systems',
         'Responsive App Router layouts, semantic HTML, keyboard navigation, and TanStack Query.',
         'Craft fast, responsive interfaces across mobile, tablet, and desktop breakpoints with typed API contracts and accessible state feedback.',
         'Frontend Engineering',
         'Beginner',
         8.0,
         $1, $2, 0, 'published', FALSE, 70
       ) RETURNING id`,
      [userIds.instructor, userIds.course_author]
    )
  ).rows[0].id;

  const c4t1 = (
    await db.query<{ id: string }>(
      `INSERT INTO topics (course_id, title, description, sort_order)
       VALUES ($1, 'Module 1: Semantic Foundations & Responsive Grids', 'Mobile-first layouts and WCAG keyboard flows.', 1)
       RETURNING id`,
      [c4]
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO lessons (topic_id, course_id, title, lesson_type, content_markdown, duration_minutes, sort_order, is_required)
     VALUES
     ($1, $2, 'Responsive Breakpoints & Fluid Typography', 'reading', '### Designing for Every Viewport\n\nEnsure every table, sidebar drawer, and form adapts gracefully from 320px viewports to wide desktop monitors without horizontal overflow.', 14, 1, TRUE),
     ($1, $2, 'TanStack Query Caching & Optimistic States', 'reading', '### Fast Perceived Performance\n\nDeduplicate API reads, invalidate mutations cleanly, and handle loading, empty, and error states explicitly.', 16, 2, TRUE)`,
    [c4t1, c4]
  );

  // Seed enrollments:
  // 1) Meera Nair enrolled in Course 1 (1 of 3 lessons completed -> 33.33%) + submitted assignment awaiting grading!
  const meeraEnr1 = (
    await db.query<{ id: string }>(
      `INSERT INTO enrollments (user_id, course_id, status, progress_pct)
       VALUES ($1, $2, 'active', 33.33) RETURNING id`,
      [userIds.learner, c1]
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO lesson_progress (enrollment_id, user_id, lesson_id, course_id, status, completed_at)
     VALUES ($1, $2, $3, $4, 'completed', NOW())`,
    [meeraEnr1, userIds.learner, c1l1, c1]
  );

  await db.query(
    `INSERT INTO assignment_submissions (assignment_id, enrollment_id, user_id, submission_text, status, is_late)
     VALUES (
       $1, $2, $3,
       'We enclose attempt-limit verification inside a PostgreSQL transaction using SELECT ... FOR UPDATE on the enrollment record, paired with a UNIQUE(assessment_id, user_id, attempt_number) constraint and Idempotency-Key deduplication.',
       'submitted', FALSE
     )`,
    [c1Asg, meeraEnr1, userIds.learner]
  );

  // 2) Rohan Iyer completed Course 1 & earned verifiable certificate EDU-2026-ORION01
  const rohanEnr1 = (
    await db.query<{ id: string }>(
      `INSERT INTO enrollments (user_id, course_id, status, progress_pct, completed_at)
       VALUES ($1, $2, 'completed', 100, NOW()) RETURNING id`,
      [rohanId, c1]
    )
  ).rows[0].id;

  for (const lid of [c1l1, c1l2, c1l3]) {
    await db.query(
      `INSERT INTO lesson_progress (enrollment_id, user_id, lesson_id, course_id, status, completed_at)
       VALUES ($1, $2, $3, $4, 'completed', NOW())`,
      [rohanEnr1, rohanId, lid, c1]
    );
  }

  await db.query(
    `INSERT INTO certificates (
       user_id, course_id, enrollment_id, certificate_code, recipient_name,
       course_title, final_score_pct, metadata_json
     ) VALUES (
       $1, $2, $3, 'EDU-2026-ORION01', 'Rohan Iyer',
       'Distributed Systems & PostgreSQL Engineering', 93.50,
       '{"gradeBand":"Distinction","verificationDigest":"A8F94C2E11B04D779C3012FE"}'::jsonb
     )`,
    [rohanId, c1, rohanEnr1]
  );

  // Welcome notification for Meera
  await db.query(
    `INSERT INTO notifications (user_id, channel, event_type, title, body, dispatched_at)
     VALUES (
       $1, 'in_app', 'enrollment_confirmed',
       'Welcome to Distributed Systems & PostgreSQL Engineering',
       'Complete Module 1 and Module 2 sequentially to unlock the final assessment and earn your certificate.',
       NOW()
     )`,
    [userIds.learner]
  );

  logger.info("EduSphere database seeded with courses, curriculum, and role accounts");
}

export async function seedIfEmpty(): Promise<void> {
  await seedDatabase(getDb());
}

if (process.argv[1] && process.argv[1].endsWith("seed.ts")) {
  runMigrations()
    .then(() => seedDatabase())
    .then(async () => {
      logger.info("Seed script complete");
      await getDb().close();
    })
    .catch(async (err) => {
      logger.error("Seed script failed", { error: String(err) });
      await getDb().close();
      process.exit(1);
    });
}
