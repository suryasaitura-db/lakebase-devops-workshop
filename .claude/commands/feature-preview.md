---
description: Prove the feature on its own preview app + Lakebase branch (the PR loop)
argument-hint: <pr number or preview id, e.g. 2 or feat-risk-board>
---
Open the preview for the current feature branch, as CI would on a pull request.

1. All of these must be green first; stop and report if one is not:
   - `.venv/bin/python -m pytest -q tests/unit`
   - `set -a; . ./.env; set +a; TEST_BRANCH= .venv/bin/python -m pytest -q -m live tests/live` (against the paired branch)
   - `.venv/bin/python db/migrate.py lint` and `.venv/bin/squawk --config .squawk.toml <new migration files>`
   - `npm --prefix frontend test` and `npm --prefix frontend run build` (if the frontend changed)
2. Commit the work on the feature branch (conventional message, explain the why).
3. If `$ARGUMENTS` is a number N, run the PR pipeline exactly as GitHub would:
   `DATABRICKS_CONFIG_PROFILE=${DATABRICKS_CONFIG_PROFILE:-DEFAULT} tools/ci_local.sh pr N`
   Otherwise run `.venv/bin/python scripts/devloop.py preview-up --id $ARGUMENTS --recreate --expect <capability>`.
4. Report: the preview URL, the schema diff table, the smoke result, and the step timings.
   Remind me to open the URL and review the new tab against real (branched) data before shipping.
