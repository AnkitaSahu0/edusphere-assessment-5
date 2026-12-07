# EduSphere — Learning Management, Course Authoring & Assessment Platform (Orion LMS)

EduSphere is a full-stack Learning Management System engineered with **Next.js App Router (TypeScript, Tailwind CSS, TanStack Query)**, **Express.js (TypeScript, modular REST API, PostgreSQL/PGlite, BullMQ/Redis)**, and **Python FastAPI (Pydantic v2, deterministic grading & cohort analytics)**.

---

## Architecture Overview

- **`apps/web`** (`http://localhost:3000`): Responsive editorial UI (Light & Midnight Slate themes), Home page, Catalog, Sequential Lesson Player, Assessment Runner, Assignment Submission, Role-aware Workspace, and Public Certificate Verification Portal.
- **`apps/api`** (`http://localhost:4000`): Primary system-of-record REST API (`/api/v1`), JWT access + rotating/revocable refresh tokens, 5-role RBAC (`learner`, `instructor`, `course_author`, `assessor`, `admin`), transactional progress & attempt locks, HMAC-signed video & payment webhooks, background worker, `/health`, `/ready`, `/metrics`, and `/api-docs`.
- **`services/analytics`** (`http://localhost:8000`): FastAPI service for deterministic MCQ grading, rubric aggregation, CSV question-bank validation, assignment metadata verification, certificate digest preparation, and transparent rule-based at-risk learner analytics.

See [docs/architecture.md](docs/architecture.md) for architecture, ER, and sequence diagrams, and [docs/assessments.md](docs/assessments.md) for the complete Assessment 01–15 matrix.

---

## Prerequisites

- **Node.js** 20+ (tested on v24.15.0) and **npm** 10+
- **Python** 3.12+ with `fastapi`, `uvicorn`, `pydantic`, `httpx`, `pytest`
- *(Optional for containerized production mode)* Docker & Docker Compose, PostgreSQL 16, Redis 7

---

## Quick Local Setup & Run

1. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   By default, `.env.example` uses `DATABASE_URL=pglite://./data/edusphere` (embedded PostgreSQL engine persisted locally) so you can run the entire PostgreSQL schema and migrations without installing an external Postgres daemon. In Docker/production, switch `DATABASE_URL` to `postgresql://...` and `REDIS_URL=redis://...`.

2. **Install dependencies**:
   ```bash
   npm install --prefix apps/api
   npm install --prefix apps/web
   pip install -r services/analytics/requirements.txt
   ```

3. **Run database migrations & seed realistic Orion LMS accounts and courses**:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

4. **Start all 3 services** (in separate terminals):
   ```bash
   npm run dev:analytics   # FastAPI on http://127.0.0.1:8000
   npm run dev:api         # Express API on http://localhost:4000
   npm run dev:web         # Next.js UI on http://localhost:3000
   ```

---

## Docker Compose Environment (Assessment 09)

```bash
docker compose up --build
```
Launches `postgres`, `redis`, `analytics`, `api`, `worker`, and `web` with private `internal` networking for database/cache/analytics containers.

---

## Running Automated Tests & Benchmarks

```bash
# Run Express API integration, security & incident tests (Vitest + Supertest)
npm run test:api

# Run Next.js frontend unit & component tests (Vitest + React Testing Library)
npm run test:web

# Run Python FastAPI grading & analytics tests (pytest + httpx)
npm run test:analytics

# Run Python grading & cohort analytics performance benchmark
python services/analytics/benchmark.py
```

---

## Seeded Organizational Accounts (No UI Demo Bypass)

All accounts use `bcryptjs`-hashed passwords and authenticate through `POST /api/v1/auth/login`. Public registration (`POST /api/v1/auth/register`) always enforces the `learner` role.

| Role | Name | Email | Password |
|---|---|---|---|
| `admin` | Siddharth Rao | `admin@orionlms.org` | `OrionAdmin#2026!` |
| `course_author` | Ananya Desai | `ananya.desai@orionlms.org` | `AuthorCourse#2026!` |
| `instructor` | Dr. Kabir Sharma | `dr.kabir.sharma@orionlms.org` | `InstructorEdu#2026!` |
| `assessor` | Vikram Menon | `vikram.menon@orionlms.org` | `AssessorGrade#2026!` |
| `learner` | Meera Nair | `meera.nair@orionlms.org` | `LearnerStudy#2026!` |

Publicly verifiable seeded certificate code: `EDU-2026-ORION01` (`/verify/EDU-2026-ORION01`).

---

## API Documentation

- Interactive Swagger UI: `http://localhost:4000/api-docs`
- OpenAPI 3.0 Spec: [docs/openapi.yaml](docs/openapi.yaml)
- Postman Collection: [docs/edusphere.postman_collection.json](docs/edusphere.postman_collection.json)

---

## Known Limitations & Sandbox Integrations (Section 11 Disclosure)

- **Video Streaming Provider**: Simulated via `/api/v1/media/stream/:assetKey` using real HMAC-SHA256 expiring signatures and enrollment/unlock checks instead of external Mux/Cloudflare Stream video transcoding.
- **Object Storage**: Uses local filesystem storage (`STORAGE_LOCAL_DIR`) behind a clean storage service abstraction suitable for swapping to Amazon S3 / GCS.
- **Email & Calendar Delivery**: Persists notifications and generates valid `.ics` calendar invites (`GET /api/v1/notifications/:id/ics`) in sandbox mode rather than sending external SMTP emails.
- **Payment Checkout**: Uses `orion_pay_sandbox` with real HMAC-SHA256 webhook verification (`POST /api/v1/payments/webhook`) and idempotent transaction records; no real payment credentials are processed.
