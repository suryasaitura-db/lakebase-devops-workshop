#!/usr/bin/env bash
# run.sh - the "break it" exercise: one migration, two databases, two answers.
#   1. an empty postgres:17 container (what Testcontainers gives CI)  -> V006 passes
#   2. a copy-on-write branch of production (real data)               -> V006 fails, production untouched
#   3. the fix (V006 dedupe + V007 index) on a fresh branch            -> passes
# Needs Docker and DATABRICKS_CONFIG_PROFILE. Deletes the container and the branches it creates.
set -uo pipefail
cd "$(dirname "$0")/../.."
PY=.venv/bin/python; P=${LAKEBASE_PROJECT:-lbdw-action-tracker}
work=$(mktemp -d); trap 'rm -rf "$work"; docker rm -f -v lab-pg >/dev/null 2>&1' EXIT
cp db/migrations/*.sql "$work/"; cp labs/break-it/V006__uq_action_title_per_meeting.sql "$work/"

echo "== 1. empty container (Testcontainers-style)"
docker run -d --name lab-pg -e POSTGRES_PASSWORD=pw -p 55432:5432 postgres:17 >/dev/null
for _ in $(seq 30); do docker exec lab-pg pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done; sleep 2
PGHOST=localhost PGPORT=55432 PGUSER=postgres PGPASSWORD=pw PGDATABASE=postgres PGSSLMODE=disable \
  LAKEBASE_BRANCH=container $PY db/migrate.py --dir "$work" apply 2>&1 | grep -E "applied V006|FAILED|applying V006"

echo "== 2. branch of production (real data)"
$PY scripts/lakebase_branch.py --project "$P" create --branch lab-break-it --parent production --ttl 1h --recreate >/dev/null 2>&1
$PY db/migrate.py --project "$P" --branch lab-break-it --dir "$work" apply 2>&1 | grep -E "applied V006|FAILED|DETAIL|applying V006"
echo "   production after the failed rehearsal:"
$PY db/migrate.py --project "$P" --branch production status 2>&1 | grep -E "V00[56]" || true

echo "== 3. the fix on a fresh branch"
rm "$work/V006__uq_action_title_per_meeting.sql"; cp labs/break-it/fixed/*.sql "$work/"
$PY scripts/lakebase_branch.py --project "$P" create --branch lab-break-it --parent production --ttl 1h --recreate >/dev/null 2>&1
$PY db/migrate.py --project "$P" --branch lab-break-it --dir "$work" apply 2>&1 | grep -E "applied V00[67]|FAILED"
$PY scripts/lakebase_branch.py --project "$P" delete --branch lab-break-it --missing-ok >/dev/null 2>&1
echo "== done (branch lab-break-it deleted)"
