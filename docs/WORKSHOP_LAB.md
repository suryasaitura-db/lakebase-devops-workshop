# Lab 3 — An agent ships a new tab: Databricks Asset Bundles + Databricks Apps + Lakebase

**Step-by-step guide for workshop attendees.** Every step was run end to end on a live workspace on
December 7, 2026; the screenshots and timings below come from that run.

**What you will do (about 45 minutes):** take an app that is already in production (a meeting action
tracker on Lakebase), add a new **Risk** tab that needs new columns, prove it on a preview app that runs
on its own copy-on-write branch of production data, and ship it. An AI coding agent (Claude Code) does the
work through slash commands; you approve each gate.

**Why this lab exists:** Labs 1 and 2 show the loop with Consort and an external CI. This lab runs the
same loop with only Databricks pieces: the bundle replaces Terraform, a Databricks App per pull request
replaces the Kubernetes preview namespace, and the app's service principal replaces workload identity.

![How It Works page of the app: the three lanes of the loop](img/preview-pr2-how-it-works.png)

## The loop in one picture

| Loop | Who | Where the database is | What runs |
| :-- | :-- | :-- | :-- |
| **Inner loop** | developer or agent | paired branch `feat-<slug>`, forked from production | red → green → refactor on real data; migrations rehearsed as you write them |
| **Outer loop** | the pull request | CI branch `pr-<n>`, forked fresh on every push | lint, unit tests, migrations, schema diff, **a preview app bound to pr-<n>**, smoke + live tests |
| **Release** | merge to main | `production` (protected) | rollback-point branch, replay the same migrations, `bundle deploy -t prod`, smoke, release log |

**What maps to what** (the mainstay stack from Appendix A, Databricks-native):

| Mainstay stack | In this lab |
| :-- | :-- |
| Terraform for the database | the bundle's `postgres_projects` + `postgres_branches` resources (`databricks.yml`) |
| Argo CD ApplicationSet per PR | the bundle's `preview` target: the same app deployed as `lbdw-pr-<n>`, bound to branch `pr-<n>` |
| Kubernetes workload identity + Vault | the app's service principal; the `postgres` app resource creates its OAuth role on the bound branch; 1-hour tokens |
| Flyway / Liquibase job | `db/migrate.py` (plain SQL, one transaction per file); also a bundle job, `bundle run migrate -t prod` |
| Argo rollout | `bundle deploy -t prod` + `bundle run tracker -t prod` |

## Before you start (5 minutes)

Your instance has: the repository checked out, the Databricks CLI 1.30 or later, Python with the project
environment (`.venv`), Node 22, Claude Code, and a CLI profile for your workspace. The production app and its
Lakebase project were created once by `scripts/devloop.py bootstrap` (the facilitator did this).

```bash
cd lakebase-devops-workshop
export DATABRICKS_CONFIG_PROFILE=<your profile>
git describe --tags                          # expect: lab-start (production v1, schema V002, no Risk tab)
.venv/bin/python scripts/devloop.py status   # expect: branch production + app lbdw-action-tracker
```

Open the production app URL that `status` prints. Note the green **PRODUCTION** pill and the
`branch: production` chip: this app is bound to the `production` branch. There is no Risk tab.

![Production v1: no Risk tab](img/prod-v1-actions.png)

## Step 1 — Start the feature (agent: `/feature-start risk-board`)

Start Claude Code in the repository (`claude`) and type:

```text
/feature-start risk-board
```

The agent runs `git checkout -b feature/risk-board`, then
`devloop.py branch-up --name feat-risk-board --ttl 8h`. That forks a **paired Lakebase branch** from
production by copy-on-write (7 s in our run, including waking its compute) and writes `.env`
(mode 600) with a 1-hour credential. It then proposes a test list and waits for your OK.

**Check:** the agent shows the branch, its parent `production`, its expiry 8 hours out, and
`V001` + `V002` applied on production. Doing it by hand is the same command:

```bash
git checkout -b feature/risk-board
.venv/bin/python scripts/devloop.py branch-up --name feat-risk-board --ttl 8h
```

## Step 2 — Test first, on real data

Approve the test list (ours is in `docs/features/risk-board.md`). The agent writes the tests **before** any
code and runs them against the paired branch:

```bash
set -a; . ./.env; set +a
.venv/bin/python -m pytest -q -m live tests/live/test_risk_live.py
```

**Expected: RED**, with the database's own words, e.g.
`psycopg.errors.UndefinedColumn: column a.priority does not exist` and
`relation "tracker.v_owner_risk" does not exist` (5 failed).

The agent then writes the migrations. The lint gate runs in seconds, before anything touches a database:

```bash
.venv/bin/python db/migrate.py lint db/migrations/V003__due_date_and_priority.sql
.venv/bin/squawk --config .squawk.toml db/migrations/V00[345]*.sql
```

**What happened in our run:** Squawk rejected the first version of V003
(`constraint-missing-not-valid`: `NOT VALID` and `VALIDATE CONSTRAINT` in one transaction blocks reads).
The agent split it: V003 adds the columns and a `NOT VALID` check, V004 validates it, and V005 creates the
index `CONCURRENTLY` in a `-- migrate:no-transaction` file. Then:

```bash
.venv/bin/python db/migrate.py --project lbdw-action-tracker --branch feat-risk-board apply
.venv/bin/python -m pytest -q -m live tests/live      # expected: 12 passed (GREEN, on the branch)
.venv/bin/python -m pytest -q tests/unit               # expected: 51 passed
```

Rehearsed on production-shaped data, the three migrations took 1.4 s, 1.3 s and 0.5 s.
**Rule:** a test counts only when it passes on the branch; the agent may not weaken a test or mock the database.

## Step 3 — Add the tab (two files)

The frontend generates its navigation from one array. Adding the tab is one page file
(`frontend/src/pages/Risk.tsx`) and one entry in `frontend/src/nav.tsx`:

```tsx
{ path: "/risk", label: "Risk", icon: ShieldAlert, element: lazy(() => import("./pages/Risk")), capability: "risk_board" },
```

`capability: "risk_board"` hides the tab on any branch whose schema has no `due_date`/`priority` columns,
so the code and the migration can reach production in either order. The agent runs
`npm --prefix frontend test` (50 passed) and `npm --prefix frontend run build`.

**Optional — see it before any deploy.** Run the app on your laptop against the paired branch:

```bash
cd app && LAKEBASE_PROJECT=lbdw-action-tracker LAKEBASE_BRANCH=feat-risk-board ../.venv/bin/python app.py
curl -s localhost:8000/api/risk | head -c 300      # real rows: 118 overdue, 10 owners at risk
```

## Step 4 — Open the pull request (agent: `/feature-preview 2`)

```text
/feature-preview 2
```

The agent checks that everything is green, commits, and runs the **real PR workflow**
(`.github/workflows/pr.yml`): `lint` → `unit` → `preview`. The preview job runs
`devloop.py preview-up --id pr-2`, which:

1. forks `pr-2` from production (7 s);
2. applies the PR's migrations to it (15 s);
3. computes the schema diff against production;
4. `bundle deploy -t preview` creates the app `lbdw-pr-2`, bound to branch `pr-2`;
5. grants the preview app's service principal the read/write role on `pr-2`;
6. stamps the branch with its provenance (commit, PR, preview URL);
7. starts the app and smoke-tests every endpoint;
8. runs the live tests against `pr-2` and posts the PR comment.

**Expected PR comment:**

| change | object |
| :-- | :-- |
| added table/view | `v_owner_risk` |
| added column | `action_item.due_date` |
| added column | `action_item.priority` |
| added index | `idx_action_item_open_due` |

The first preview of a PR took 231 s end to end; most of that is the new app's first start. Every
later push re-forks the branch and redeploys in about 105 s.

## Step 5 — Review the preview (this is your approval gate)

Open the preview URL from the comment. Check three things:

- The amber **PREVIEW · pr-2** pill and `branch: pr-2`. This app reads a disposable copy of production.
- **Risk** is in the sidebar, marked NEW, with real numbers.

![Preview pr-2: the new Risk tab on branched production data](img/preview-pr2-risk.png)

- **Data Branch** shows what the PR changed in the database: V003–V005 marked *new on this branch*,
  the added columns highlighted, the parent, the fork time and the expiry.

![Preview pr-2: Data Branch, the reviewer's view of the database change](img/preview-pr2-data-branch.png)

Production is untouched. Its app still has no Risk route:

![Production while the PR is open: /risk does not exist](img/prod-v1-risk-gated.png)

## Step 6 — Ship it (agent: `/feature-ship 2`)

```text
/feature-ship 2
```

The agent merges with `--no-ff` into `main`, then runs the merge workflow
(`.github/workflows/merge.yml`). Claude Code asks you to approve this command, because `promote` is
deliberately not on the agent's allow list. That prompt is the release gate.

- **release:** rollback-point branch `pre-release-<sha>` (24 h TTL, 7 s) → replay V003–V005 on
  production (14 s) → `bundle deploy -t prod` → start → smoke → a row in the release log;
- **cleanup:** `bundle destroy` the preview app, delete `pr-2` and `feat-risk-board`.

Release plus cleanup ran in about 80 s. Open production: Risk is live, and **Data Branch → Releases** lists every
merge that reached production.

![Production after the merge: the Risk tab is live](img/prod-v2-risk.png)

![Production Data Branch → Releases: every merge that reached production, with its rollback branch](img/prod-v2-releases.png)

A code-only pull request goes through the same loop. PR #3 fixed a label on this page: its PR comment
said *no schema changes*, and the release replayed nothing and took 79 s.

```bash
.venv/bin/python scripts/devloop.py status
# expect: production + pre-release-<sha> (expires in 24 h) and only the production app; no pr- or feat- leftovers
```

## Step 7 — Break it (optional, 10 minutes)

One migration, two databases, two answers:

```bash
labs/break-it/run.sh
```

| Database | Result |
| :-- | :-- |
| Empty `postgres:17` container (what Testcontainers gives CI) | `V006` unique index applied in 0 ms |
| Branch of production | `UniqueViolation … Key (meeting_id, lower(title))=(9, document access review for the finance team) is duplicated` |
| Production | untouched: still V005 |
| The fix (V006 closes duplicates, V007 adds the index) on a fresh branch | passes |

Our first fix failed on the branch too: triplicates collided again after renaming. Production holds 13 duplicate
groups (28 rows), and only real data shows that. Each rehearsal was a 1-hour branch, deleted afterwards.

## Three ways to run the same pipeline

The workflows in `.github/workflows/` are the single definition of the pipeline. All three call
`scripts/devloop.py`, so they behave the same.

| Mode | When | How |
| :-- | :-- | :-- |
| **A. Strict** (no hosted runners) | the org has not approved hosted runners, or you are offline from GitHub | `tools/ci_local.sh pr <n>` / `merge <n>` / `close <n>` replay the workflow steps locally with your CLI profile; PR comments go to `logs/gh/` (or GitHub with `REAL_GH=1`) |
| **B. Agent-driven** | the agent works the feature and runs the pipeline itself | `/feature-start`, `/feature-preview`, `/feature-ship`; unattended: `scripts/agent_feature.sh <slug> <n> "<request>"` stops before the release |
| **C. Fully automated** | GitHub Actions: lint + unit on GitHub-hosted runners; Databricks jobs on `vars.DATABRICKS_RUNNER_LABEL` (a self-hosted runner where the workspace has an IP access list) | push the repo; set `vars.DATABRICKS_HOST`, `vars.DATABRICKS_CLIENT_ID`, `vars.DATABRICKS_AUTH_TYPE=github-oidc` (or `oauth-m2m` + `secrets.DATABRICKS_CLIENT_SECRET`); add required reviewers to the `production` environment |

Setup details for Mode C are in `docs/CI_MODES.md`.

## Measured on December 7, 2026 (AWS us-east-1, Lakebase Postgres 17, CLI 1.30.0)

| Step | Seconds |
| :-- | --: |
| `bundle deploy -t prod` on an empty workspace (project + app) | 22 |
| Paired / PR branch fork, until its compute is ACTIVE | 7–8 |
| V003–V005 on a branch of production | 3.2 (15 with connect + lint + ledger) |
| First preview of a PR (fork → migrate → diff → deploy → start → smoke) | 208 (231 with lint, unit, live tests) |
| Every later push to the PR | 104–106 |
| Release with replay: rollback branch 7 + replay V003–V005 14 + deploy 17 + start 16 + smoke 9 | ≈ 70 |
| Cleanup after the merge (preview app + `pr-2` + `feat-risk-board`) | ≈ 15 |
| Preview teardown (app + branch) | 13 |
| Migrations as an in-workspace bundle job (`bundle run migrate -t prod`) | 35 |

## Facilitator notes

- **Pre-warm.** The first start of a brand-new app takes 2–3 minutes. Run Step 4 once per instance before the
  session, or let attendees start Step 4 and talk through Step 5 while it runs.
- **Limits.** Each active branch compute counts toward the project's concurrent-compute limit (20; the
  default branch is exempt). The bundle sets 0.5–2 CU and 300 s scale-to-zero for every branch, and previews
  expire after 4 hours. App names are workspace-global, 30 characters: on a shared workspace give each attendee
  `LAKEBASE_PROJECT=lbdw-<name> PROD_APP_NAME=lbdw-<name> PREVIEW_APP_PREFIX=lbdw-<name>`.
- **Network.** The laptop and CI path connects to Postgres on port 5432. Where that is blocked, run the
  migrations inside the workspace: `databricks bundle run migrate -t prod`.
- **Preparing an instance.** `git clone <repo> && cd lakebase-devops-workshop && git checkout -B main lab-start`,
  build `.venv` (`uv venv && uv pip install -r requirements-dev.txt`), then `python scripts/devloop.py bootstrap`
  once: it deploys the project and the production app, migrates to V002, seeds 48 meetings / 401 actions and
  smoke-tests the app (213 s in our run). Tag `lab-done` is the finished state.
- **Resetting.** Code: `git checkout -B main lab-start`. Database: `devloop.py preview-down --id pr-<n>` and
  `branch-down --name feat-<slug>` remove what the lab created; `production` is protected and never touched by them.

**Gotchas we hit building this (each one is handled in the repo):**

1. PostgreSQL 16+ gives a role's creator membership with `SET FALSE`, so "is a member" is true while
   `SET ROLE` is refused. The bootstrap checks `pg_has_role(..., 'SET')`.
2. Every app has its own service principal, so a preview app cannot read tables owned by the production app.
   The schema is owned by a `tracker_owner` role and apps get `tracker_rw`. Roles and grants are copied into
   every branch at fork time.
3. When a branch is re-forked under a running app with unchanged config, the app's Postgres role is **not**
   recreated on the new branch. `devloop.py` registers it (`LAKEBASE_OAUTH_V1`) when it is missing.
4. A brand-new app's first deployment infers its start command from the files. With an `app/__init__.py`
   present it ran `python __init__.py` and crashed, and only the second deployment used the bundle's command.
5. A Databricks Python job task reports even `sys.exit(0)` as a failure. Exit only on errors.
6. Squawk flags `NOT VALID` + `VALIDATE` in one transaction. Validate in its own migration.
