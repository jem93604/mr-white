#!/usr/bin/env bash
set -euo pipefail

# Helper script for the local PostgreSQL dev database (via rootless podman).
# Usage:
#   ./scripts/dev-db.sh up       # start container + apply migrations
#   ./scripts/dev-db.sh migrate  # apply bootstrap + migrations
#   ./scripts/dev-db.sh psql     # open interactive psql shell
#   ./scripts/dev-db.sh down     # stop container (keeps volume)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTAINER_NAME="mrwhite-postgres"
DB_URL="postgresql://mrwhite:mrwhite_dev@127.0.0.1:5432/mrwhite"

cmd="${1:-up}"

ensure_up() {
  if ! podman container exists "$CONTAINER_NAME"; then
    podman run -d --name "$CONTAINER_NAME" --restart unless-stopped \
      -e POSTGRES_USER=mrwhite \
      -e POSTGRES_PASSWORD=mrwhite_dev \
      -e POSTGRES_DB=mrwhite \
      -p 127.0.0.1:5432:5432 \
      -v mrwhite-pgdata:/var/lib/postgresql/data \
      docker.io/library/postgres:16-alpine
  else
    podman start "$CONTAINER_NAME" >/dev/null 2>&1 || true
  fi

  echo "Waiting for PostgreSQL on 127.0.0.1:5432..."
  for _ in $(seq 1 30); do
    if pg_isready -h 127.0.0.1 -p 5432 -U mrwhite -d mrwhite >/dev/null 2>&1; then
      echo "PostgreSQL is ready."
      return 0
    fi
    sleep 1
  done
  echo "Timed out waiting for PostgreSQL." >&2
  exit 1
}

run_migrations() {
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT_DIR/supabase/local_dev_bootstrap.sql"
  for file in "$ROOT_DIR"/supabase/migrations/*.sql; do
    echo "Applying $(basename "$file")..."
    psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$file"
  done
  echo "All migrations applied."
}

case "$cmd" in
  up)
    ensure_up
    run_migrations
    ;;
  migrate)
    run_migrations
    ;;
  psql)
    exec psql "$DB_URL"
    ;;
  down)
    podman stop "$CONTAINER_NAME"
    ;;
  *)
    echo "Usage: $0 {up|migrate|psql|down}" >&2
    exit 1
    ;;
esac
