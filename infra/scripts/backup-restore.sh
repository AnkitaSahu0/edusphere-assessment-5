#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/edusphere_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
echo "Creating PostgreSQL backup at ${BACKUP_FILE}..."
docker compose exec -T postgres pg_dump -U edusphere -d edusphere | gzip > "${BACKUP_FILE}"

echo "Verifying backup integrity by restoring into temporary verification DB..."
docker compose exec -T postgres psql -U edusphere -d postgres -c "DROP DATABASE IF EXISTS edusphere_verify;"
docker compose exec -T postgres psql -U edusphere -d postgres -c "CREATE DATABASE edusphere_verify;"
gunzip -c "${BACKUP_FILE}" | docker compose exec -T postgres psql -U edusphere -d edusphere_verify > /dev/null
docker compose exec -T postgres psql -U edusphere -d edusphere_verify -c "SELECT COUNT(*) AS users_restored FROM users;"
docker compose exec -T postgres psql -U edusphere -d postgres -c "DROP DATABASE edusphere_verify;"
echo "Backup & restore verification succeeded."
