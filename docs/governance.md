# Assessment 10 — Git & Course-Content Governance

## 1. Branch Protection & Review Workflow
- **`main`**: Protected production branch. Direct pushes disabled; requires passing GitHub Actions (`api-checks`, `analytics-checks`, `web-checks`, `docker-build`) and at least 1 reviewer approval.
- **`staging`**: Pre-production integration branch deployed ahead of `main` release gate.
- **Feature branches**: `feat/<module>`, `fix/<issue>`, `curriculum/<course-slug>` with atomic commits and no secrets committed.

## 2. Database Migration Review Policy
1. Migrations live sequentially in `apps/api/src/db/migrations/` (`001_initial_schema.sql`, `002_...`).
2. Applied migrations are tracked in `_migrations` inside a transaction.
3. Backward-incompatible column drops require a two-phase rollout and explicit reviewer sign-off.

## 3. Course & Assessment Versioning Governance
- Every course edit via `PATCH /api/v1/courses/:id` increments `courses.version` and inserts an immutable `course_revisions` record (`branch_name`, `change_summary`, `review_status`, `snapshot_json`).
- Assessment updates create a new `assessment_versions` row (`version_number + 1`) and update `active_version_id` without altering historical `assessment_attempts`.
