# Lakebase DevOps Workshop — Action Tracker

A Databricks App (FastAPI + React) on a Lakebase Postgres project, delivered with a Databricks Asset
Bundle. It is the hands-on example for the Lakebase DevOps workshop: **every git branch gets a Lakebase
branch, every pull request gets its own preview app on its own copy-on-write fork of production, and an
AI agent ships a feature through the same pipeline a human would.**

- **Attendee guide (step by step, with screenshots):** [docs/WORKSHOP_LAB.md](docs/WORKSHOP_LAB.md), also the
  "Lab 3 · Databricks-native" tab of the workshop Google Doc
- **The three CI modes** (strict / agent-driven / fully automated): [docs/CI_MODES.md](docs/CI_MODES.md)
- **What was run, measured and fixed:** [docs/TEST_LOG.md](docs/TEST_LOG.md)
- **Suggestions for the DevOps cookbook:** [docs/COOKBOOK_SUGGESTIONS.md](docs/COOKBOOK_SUGGESTIONS.md)
- **API contract:** [docs/API_CONTRACT.md](docs/API_CONTRACT.md) · **Agent rules:** [CLAUDE.md](CLAUDE.md)

## Quick start

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt
export DATABRICKS_CONFIG_PROFILE=<profile>          # CLI 1.30+ on PATH, or in .tools/databricks
.venv/bin/python scripts/devloop.py bootstrap       # project + production app + schema + seed + smoke (~3.5 min)
.venv/bin/python scripts/devloop.py status
```

Then follow the lab: `/feature-start` → test-first on the paired branch → `/feature-preview <n>` →
review the preview → `/feature-ship <n>`. To do it by hand:

| Loop | Command |
| :-- | :-- |
| Inner: paired branch + `.env` | `devloop.py branch-up --name feat-<slug>` |
| Migrations on any branch | `db/migrate.py --project <p> --branch <b> status\|apply\|lint` |
| Outer: PR preview | `devloop.py preview-up --id pr-<n> --pr <n> --recreate` (or `tools/ci_local.sh pr <n>`) |
| Release | `devloop.py promote` (or `tools/ci_local.sh merge <n>` on `main`) |
| Teardown | `devloop.py preview-down --id pr-<n>` · `branch-down --name feat-<slug>` · `sweep` |

## Layout

| Path | What |
| :-- | :-- |
| `app/` | FastAPI backend (`app.py`, `db.py` OAuth pool + breaker, `store.py` SQL, `synthetic.py` labeled fallback) and the built frontend in `static/` |
| `frontend/` | React 19 + Vite + Tailwind v4 source: How It Works, Actions, Meetings, Risk (gated on schema), Data Branch |
| `db/` | `bootstrap.sql` (roles, schema, ledger), `migrations/V###__*.sql`, `migrate.py` (runner + lint), `seed.py` |
| `databricks.yml`, `resources/` | the bundle: `prod` target (project, protected production branch, app, migrate job) and `preview` target |
| `scripts/` | `devloop.py` (the delivery loop), `lakebase_branch.py` (branch helper), `agent_feature.sh` (headless agent) |
| `.github/workflows/` | `pr.yml`, `merge.yml`, `cleanup.yml`; `tools/ci_local.sh` replays them locally |
| `.claude/` | slash commands, allow list, production guard hook |
| `labs/break-it/` | one migration, two databases, two answers (container vs branch) |
| `tests/` | `unit/` offline (51), `live/` against a real branch (12); `frontend` vitest (50) |

Checkpoints: tag `lab-start` (production v1, no Risk tab, final tooling) and `lab-done`.
Never run migrations or SQL against `production` directly; production changes only through `promote`.
