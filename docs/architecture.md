# EduSphere Architecture, ER & Data-Flow Diagrams

## 1. Service Architecture & Ownership Boundaries

- **Next.js App Router (`apps/web`)**: User interface, role-aware workspace, responsive lesson player, TanStack Query caching, and Zod client validation. Owns **no** authoritative business data.
- **Express Core Business API & Worker (`apps/api`)**: System-of-record business logic, JWT authentication/RBAC, course hierarchy, enrollment transactions, sequential unlock gating, attempt locking, certificate eligibility, signed media URLs, payment sandbox webhooks, and retry-safe background jobs.
- **FastAPI Grading & Analytics Service (`services/analytics`)**: Stateless domain-specific computation service for deterministic MCQ grading, rubric score aggregation, CSV question validation, assignment metadata validation, certificate digest preparation, and transparent rule-based cohort/at-risk analytics.
- **PostgreSQL**: Authoritative relational store (18 tables covering auth, curriculum, progression, assessments, grading, certificates, payments, notifications, jobs, and audit logs). Supports external PostgreSQL 16 in Docker/production and embedded PGlite locally.
- **Redis + BullMQ**: Asynchronous job transport in Docker/production with PostgreSQL dead-letter persistence and recovery.

```mermaid
flowchart LR
  Browser["Next.js App Router (Port 3000)"] -->|"REST JSON + Bearer JWT"| API["Express Core API (Port 4000)"]
  API -->|"Parameterized SQL + Transactions"| PG[("PostgreSQL / PGlite")]
  API -->|"Timeout + X-Service-Key"| FastAPI["Python FastAPI Analytics & Grading (Port 8000)"]
  API -->|"Enqueue Idempotent Jobs"| Queue["Redis / BullMQ + Postgres Jobs"]
  Worker["Background Worker"] -->|"Consume + Retry + DLQ"| Queue
  Worker -->|"Persist Dispatched Notices"| PG
```

## 2. Database Entity-Relationship (ER) Diagram

```mermaid
erDiagram
  users ||--o{ refresh_tokens : owns
  users ||--o{ courses : authors_or_instructs
  users ||--o{ enrollments : enrolls
  courses ||--o{ course_revisions : tracks
  courses ||--o{ course_prerequisites : requires
  courses ||--o{ topics : contains
  topics ||--o{ lessons : organizes
  enrollments ||--o{ lesson_progress : records
  courses ||--o{ assessments : includes
  assessments ||--o{ assessment_versions : snapshots
  assessments ||--o{ assessment_attempts : tracks
  courses ||--o{ assignments : includes
  assignments ||--o{ assignment_submissions : receives
  assignment_submissions ||--o| rubric_grades : evaluated_by
  enrollments ||--o| certificates : earns
  users ||--o{ notifications : receives
  users ||--o{ audit_logs : performs
```

## 3. Critical Data Flow: Assessment Attempt & Certificate Issuance

```mermaid
sequenceDiagram
  actor Learner
  participant Web as Next.js UI
  participant API as Express API
  participant DB as PostgreSQL
  participant Py as FastAPI Grader

  Learner->>Web: Click "Start Assessment"
  Web->>API: POST /assessments/:id/attempts
  API->>DB: BEGIN + SELECT enrollment FOR UPDATE
  DB-->>API: Check required lessons = 100% & count < attempt_limit
  API->>DB: INSERT assessment_attempts (active_version_id) + COMMIT
  API-->>Web: 201 Created (questions without correct_answers)

  Learner->>Web: Submit MCQ answers
  Web->>API: POST /attempts/:id/submit
  API->>Py: POST /api/v1/grade/mcq
  Py-->>API: Deterministic score, passed flag, breakdown
  API->>DB: UPDATE assessment_attempts WHERE status='in_progress' + Audit Log
  API-->>Web: 200 OK (Graded breakdown)

  Learner->>Web: Claim Certificate
  Web->>API: POST /courses/:id/certificate
  API->>DB: Verify lessons=100%, required assessments passed, required assignments passed
  API->>DB: INSERT certificates (EDU-YYYY-XXXXXXXX) + mark enrollment completed
  API-->>Web: 201 Created -> /verify/:code
```

## 4. Documented Trade-offs
1. **Parameterized `pg` + SQL migrations over heavy ORMs**: Explicit SQL gives complete control over `SELECT ... FOR UPDATE`, partial aggregations, `ON CONFLICT` idempotency, and predictable query plans without N+1 hidden lazy loads.
2. **Dual PostgreSQL Driver (`pg` + `@electric-sql/pglite`)**: Allows identical PostgreSQL SQL/migrations/transactions to execute seamlessly in Docker/cloud PostgreSQL and zero-install local Windows review environments.
3. **Stateless FastAPI Computation Boundary**: Express remains the single writer to PostgreSQL, avoiding distributed two-phase commits across Node and Python while isolating deterministic Python grading and analytics.
