# Assessment 15 — LMS Incident Simulation & Root Cause Analysis (RCA)

This runbook documents the 5 required failure classes, reproduction steps, root causes, remediations implemented in EduSphere, and automated regression tests.

## 1. Duplicated Assessment Attempts / Attempt Limit Bypass
- **Symptom**: Concurrent browser clicks or parallel `curl` requests bypass `attempt_limit` or create duplicate attempts.
- **Root Cause**: Non-transactional `SELECT COUNT(*)` followed by `INSERT` creates a TOCTOU race condition.
- **Fix**:
  - `POST /api/v1/assessments/:id/attempts` wraps the check inside a transaction locking the parent `enrollments` row with `SELECT ... FOR UPDATE`.
  - Database enforces `UNIQUE (assessment_id, user_id, attempt_number)` and `idempotency_key UNIQUE`.
- **Verification**: `apps/api/src/tests/lms.workflow.test.ts` verifies attempt limit enforcement and duplicate submission rejection (`409 Conflict`).

## 2. Progress Desynchronization
- **Symptom**: `enrollments.progress_pct` diverges from actual `lesson_progress` rows (e.g., partial write or manual correction).
- **Root Cause**: Updating cached `progress_pct` outside the `lesson_progress` transaction or after lesson additions/removals.
- **Fix**:
  - `POST /api/v1/lessons/:lessonId/complete` computes `done_req / total_req` inside the same DB transaction.
  - Added admin remediation endpoint `POST /api/v1/admin/incidents/reconcile-progress/:enrollmentId` with audit logging (`PROGRESS_RECONCILED`).
- **Verification**: Covered by automated test in `lms.workflow.test.ts`.

## 3. Broken or Unauthorized Video Access
- **Symptom**: Playback fails with `401`/`403` or un-enrolled users share static video URLs.
- **Root Cause**: Unauthenticated static file links or expired HMAC signatures.
- **Fix**:
  - `GET /api/v1/lessons/:lessonId/play` verifies active enrollment + sequential unlock on the server, then issues an expiring HMAC-SHA256 signed playback URL (`ttl = 900s`).
  - `GET /api/v1/media/stream/:assetKey` validates expiration and constant-time HMAC signature (`crypto.timingSafeEqual`).
- **Verification**: Tested in `lms.workflow.test.ts` (valid token succeeds `200`; tampered `sig` returns `401`).

## 4. Incorrect Grades After Assessment or Rubric Edits
- **Symptom**: Editing an exam answer key or rubric breaks historical attempt scores, or late penalties are misapplied.
- **Root Cause**: Mutating questions in place or trusting client-computed totals.
- **Fix**:
  - `assessment_versions` snapshots questions per version; `assessment_attempts` links to `assessment_version_id`.
  - Grading runs deterministically in Python FastAPI (`/api/v1/grade/mcq` and `/api/v1/grade/rubric`).
  - Staff can trigger audited re-evaluation (`POST /api/v1/attempts/:attemptId/re-evaluate` or re-grade a submission).

## 5. Incorrect Certificate Issuance
- **Symptom**: Learner receives a certificate before completing required lessons, quizzes, or assignments.
- **Root Cause**: Relying on frontend flags or `progress_pct == 100` alone without checking assessments and rubric grades.
- **Fix**:
  - `POST /api/v1/courses/:id/certificate` executes a transactional server-side gate verifying all required lessons, assessments, and assignments passed.
  - `POST /api/v1/certificates/:id/revoke` lets administrators revoke erroneous certificates, immediately reflected on `GET /api/v1/certificates/verify/:code`.
