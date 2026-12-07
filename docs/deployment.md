# Assessment 14 — Deployment, HTTPS, Backups & Private Networking

## 1. Network Isolation & Reverse Proxy
- `docker-compose.yml` separates services into two networks:
  - `public`: `nginx` / `web` (`3000`) / `api` (`4000`)
  - `internal` (`internal: true`): `postgres` (`5432`), `redis` (`6379`), `analytics` (`8000`), `worker`
- PostgreSQL and Redis ports are **never published** to the host or public internet.
- TLS termination is handled by Nginx (`infra/nginx/edusphere.conf`) or managed cloud load balancer with HTTPS redirect and HSTS headers.

## 2. Staging vs Production Environments
- Copy `.env.example` to `.env` per environment (never commit `.env`).
- Set strong 32+ character secrets for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `VIDEO_SIGNING_SECRET`, `PAYMENT_WEBHOOK_SECRET`, and `ANALYTICS_API_KEY`.
- Set `DATABASE_URL=postgresql://...` and `REDIS_URL=redis://...` in staging and production.

## 3. Backup & Restore Verification
Use `infra/scripts/backup-restore.sh` to create compressed `pg_dump` backups and verify restoration into a scratch database before deploying schema changes.
