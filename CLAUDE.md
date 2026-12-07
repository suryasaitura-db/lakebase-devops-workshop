# Action Tracker — rules for coding agents (and humans)

This repository is the hands-on example for the Lakebase DevOps workshop: a Databricks App
(FastAPI + React) on a Lakebase Postgres project, delivered with a Databricks Asset Bundle.
**The database follows the code**: every git branch you work on has its own Lakebase branch.

## The loop (use the slash commands; they call `scripts/devloop.py`)

| Step | Command | What happens |
| :-- | :-- | :-- |
| 1. Start | `/feature-start <slug>` | `git checkout -b feature/<slug>` + a paired Lakebase branch `feat-<slug>` forked from production (copy-on-write, ~1 s) + `.env` with a 1-hour credential |
| 2. Build | (you) | Test first on the paired branch: write the failing test, watch it fail on real data, write the migration and code, watch it pass. Never mock the database |
| 3. Preview | `/feature-preview` | `devloop.py preview-up`: fork `pr-<n>`, migrate, schema diff, `bundle deploy -t preview`, grant, start, smoke. Gives a URL backed by a real data branch |
| 4. Ship | `/feature-ship` | Commit, merge to main, `devloop.py promote` (rollback point → replay migrations on production → `bundle deploy -t prod` → smoke), then remove the preview and the paired branch |

`python scripts/devloop.py status` shows every branch and app of the project.

## Rules you must follow

1. **Never run SQL, migrations or seeds against `production` directly.** Production changes only
   through `devloop.py promote` (the release path). A hook in `.claude/settings.json` blocks it.
2. **Migrations are append-only.** Add `db/migrations/V<next>__<snake_case>.sql`; never edit or
   rename an applied file (the runner fails on a checksum change).
3. **Expand, then contract.** Add nullable columns or columns with a DEFAULT; never rename, drop or
   change a column type in the same release that stops using it. `CREATE INDEX` on an existing
   table goes in its own file that starts with `-- migrate:no-transaction` and uses `CONCURRENTLY`.
   `python db/migrate.py lint` and Squawk (`squawk --config .squawk.toml <files>`) must be clean.
4. **New code must tolerate the old schema.** A feature that needs new columns declares a
   capability in `app/store.py::capabilities()`; the frontend hides the tab when it is false.
   That is what lets the migration and the deploy happen in either order.
5. **Green means green on the branch.** A test counts only when it passes against the paired
   Lakebase branch (`pytest -m live tests/live` with `.env` loaded). Do not weaken or delete a test
   to make it pass; do not add mocks for the database.
6. **Every branch you create has a TTL** (devloop sets 4–8 h). Never delete or modify branches you
   did not create; never delete `production`.
7. **Reads never fail, writes fail loudly.** Read endpoints go through `app.read()` (labeled
   synthetic fallback); writes go through `app.write()` (400/404/409/503).

## Adding a tab (the workshop exercise)
Backend: a store function + a `GET /api/<name>` endpoint in `app/app.py` + a capability if it needs
new schema. Frontend: one page in `frontend/src/pages/` and one entry in `frontend/src/nav.tsx`
(see `frontend/README.md`), then `cd frontend && npm test && npm run build` (writes `app/static`).

## Layout
`app/` FastAPI + built frontend · `frontend/` React source · `db/` bootstrap, migrations, runner, seed ·
`scripts/devloop.py` the delivery loop · `databricks.yml` + `resources/` the bundle ·
`.github/workflows/` CI (also replayable locally: `tools/ci_local.sh`) · `tests/unit` offline ·
`tests/live` real-branch tests · `docs/` workshop lab, CI modes, test log.
