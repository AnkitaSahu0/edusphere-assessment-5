# EduSphere — Mandatory Assessments 01–15 Implementation Map

| # | Assessment | Implemented Location & Verification |
|---|---|---|
| 01 | LMS learner and author frontend | `apps/web/src/app/` (Home, Catalog, Course Player, Assessment Runner, Assignment Upload, Dashboard, Verify) + RTL tests & Playwright spec |
| 02 | LMS backend APIs | `apps/api/src/modules/` (Auth, Courses, Enrollments, Assessments, Assignments, Certificates, Notifications, Analytics, Admin) |
| 03 | Learning data model | `apps/api/src/db/migrations/001_initial_schema.sql` (18 relational tables, constraints, FKs, composite indexes) |
| 04 | Learning authorization | `apps/api/src/middleware/auth.ts` + server-side gates in `courseRoutes.ts`, `assessmentRoutes.ts`, `certificateRoutes.ts` |
| 05 | Python grading & content utilities | `services/analytics/app/grading.py` + `benchmark.py` + `pytest` |
| 06 | FastAPI learning analytics | `services/analytics/app/analytics.py` + `apps/api/src/modules/analytics/analyticsRoutes.ts` |
| 07 | Progress & assessment engine | `enrollmentRoutes.ts` (sequential unlock + progress tx) + `assessmentRoutes.ts` (`FOR UPDATE` attempt lock, deadlines, re-evaluation) |
| 08 | EdTech integrations | `storageService.ts` (HMAC signed video stream + local/S3-ready storage), `paymentSandbox.ts` (HMAC webhooks), `queueService.ts` (Email/Calendar `.ics`) |
| 09 | Docker LMS environment | `docker-compose.yml` + `apps/api/Dockerfile` + `apps/web/Dockerfile` + `services/analytics/Dockerfile` |
| 10 | Git & course-content governance | `docs/governance.md` + `course_revisions` + `assessment_versions` |
| 11 | LMS CI/CD | `.github/workflows/ci.yml` |
| 12 | Learning workflow testing | `apps/api/src/tests/lms.workflow.test.ts` + `services/analytics/tests/test_analytics_service.py` + `apps/web/src/tests/home-and-login.test.tsx` |
| 13 | LMS API documentation | `docs/openapi.yaml` + Swagger UI at `/api-docs` + `docs/edusphere.postman_collection.json` |
| 14 | LMS deployment | `docs/deployment.md` + `infra/nginx/edusphere.conf` + `infra/scripts/backup-restore.sh` |
| 15 | LMS incident simulation | `docs/incident-rca.md` + `/api/v1/admin/incidents/reconcile-progress/:enrollmentId` + DLQ retry + regression tests |
