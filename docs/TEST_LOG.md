# Test log — December 7, 2026

**Where:** workspace fe-vm-hls-amer (AWS us-east-1), CLI profile `DEFAULT` (user OAuth, U2M). Lakebase project
`lbdw-action-tracker` (Postgres 17.12, 0.5–2 CU, 300 s scale-to-zero, 7-day history), production app
`lbdw-action-tracker`. Tools: Databricks CLI 1.30.0, databricks-sdk 0.172.0, psycopg 3.3.9, Squawk 2.74.0,
Node 22.21, colima + `postgres:17` for the container comparison.
**Identity caveat:** every run used my user OAuth login. The CI service-principal paths (GitHub OIDC, M2M) were
not exercised, and no workflow ran on GitHub-hosted runners (EMU runners are disabled). Mode A replayed the
same workflow files locally.

## Results

| # | What | Result | Evidence |
| :-- | :-- | :-- | :-- |
| 1 | `bundle deploy -t prod` on an empty workspace | **PASS**: project + app in 22 s (app bound through `${resources.postgres_projects.tracker_db.name}` so the project is created first) | plan showed the dependency |
| 2 | `devloop.py bootstrap` | **PASS** after fix F1: migrate V001–V002, seed 48 meetings / 401 actions, grant, start, smoke; 213 s | all endpoints `source: lakebase` |
| 3 | Protect production via the bundle | **PASS**: `postgres_branches.production` with `replace_existing` + `is_protected` adopted the auto-created branch | `is_protected: True` |
| 4 | Migrations as a bundle job (`bundle run migrate -t prod`) | **PASS** after fix F2, 35 s | run TERMINATED SUCCESS, "nothing to apply" |
| 5 | Preview of a no-op PR (`pr-1`) | **PASS**: fork 7.3 s, migrate 8.9 s, diff 12.8 s, deploy 15.9 s, grant 6.2 s, first start 165 s | smoke passed once the frontend was built |
| 6 | Second push to `pr-1` (re-fork under a running app) | **PASS** after fix F3: 114 s | app role missing on the new fork → registered by devloop |
| 7 | Live tests on a real branch, run as `SET ROLE tracker_rw` (the app's grants) | **PASS** 7/7, then 12/12 with the feature | `tests/live` |
| 8 | v1 code-only release through `promote` | **PASS**: 62 s, release log row 1 | prod `git_sha 5a6fc46` |
| 9 | Preview teardown | **PASS**: 13 s (`bundle destroy` + delete branch) | |
| 10 | Agent feature, inner loop: paired branch | **PASS**: `feat-risk-board` in 7.0 s, `.env` mode 600 | |
| 11 | Test-first RED on the branch | **PASS** (expected failures): 5 live failed with `UndefinedColumn` / `UndefinedTable` / missing `store.risk`; 1 unit failed | |
| 12 | Lint gate | **PASS** after the agent's fix: Squawk rejected V003 (`constraint-missing-not-valid`); split into V003/V004/V005 → 0 issues | |
| 13 | GREEN on the branch | **PASS**: V003 1.36 s, V004 1.29 s, V005 0.53 s; live 12/12, unit 50/50 | |
| 14 | Local app on the paired branch | **PASS**: `/api/risk` real rows (118 overdue, 10 owners at risk) | |
| 15 | Frontend tab | **PASS**: one page + one nav entry; vitest 50/50; build OK | |
| 16 | Mode A PR pipeline, PR #2 push 1 | **PASS**: 231 s; the new app's first deployment crashed and the CLI redeployed it → fix F4 | PR comment with schema diff |
| 17 | PR #2 push 2 and push 3 | **PASS**: 106 s and 104 s | |
| 18 | Ship | **PASS, with a process slip (F5)**: the first release ran from the feature branch tip because `git checkout main` had failed; replay V003–V005 on production 13.7 s, rollback branch `pre-release-47b6559`. After the fixes, merge on `main` → code-only release + cleanup in 80 s | release log rows 2 and 3 record both |
| 19 | Production v2 | **PASS**: `risk_board: true`, schema V005, only `production` + the 24 h rollback branch left | screenshots `docs/img/prod-v2-*` |
| 20 | Break it (container vs branch) | **PASS**: container applied the unique index in 0 ms; the production branch failed with the real duplicate; the first fix failed again (triplicates); the second fix passed | `labs/break-it/run.sh` |
| 21 | Offline suites | **PASS**: pytest 51, vitest 50 | |
| 22 | Code-only PR #3 (fix F9): preview → merge → release → cleanup | **PASS**: PR 261 s (new preview app, first start), comment "no schema changes"; release 79 s, nothing replayed | release log row 4 |

## GitHub Actions (Mode C), December 7, 2026

Repository `suryasaitura-db/lakebase-devops-workshop` (private). Lint and unit ran on GitHub-hosted runners. Jobs that
call Databricks ran on a temporary self-hosted runner, `lbdw-mac` (macOS arm64, on a network the workspace allows),
as my user through its CLI profile. No CI service principal existed, because creating one was not permitted in this
session. The runner was deregistered and deleted afterwards.

| Run | Trigger | Jobs | Result |
| :-- | :-- | :-- | :-- |
| merge.yml on `cc969ee` | first push of main | release on ubuntu-latest | failed as expected: no credentials on a hosted runner (no preflight yet in that commit) |
| pr.yml, attempt 1 | PR #1 opened | lint, unit (hosted); preview (hosted) | lint/unit passed. Preview preflight: the hosted runner (egress 128.24.163.108) **reached** the workspace (unauthenticated probe 401); stopped at "no CI identity" |
| pr.yml, attempts 2–3 | `DATABRICKS_RUNNER_LABEL=lbdw-mac` | preview on lbdw-mac | failed in `actions/setup-python` (F10) |
| pr.yml | push `8035b36` | preview on lbdw-mac | failed at app start (F11); the failure comment was posted to the PR |
| pr.yml | push `916a4e2` | lint, unit (hosted); preview (lbdw-mac) | **passed**: fork 8.6 s, migrate 10.7 s, diff 13.9 s, deploy 16.7 s, start 15.2 s, smoke passed, 12/12 live tests; real PR comment with the preview URL and schema diff |
| merge.yml | merge of PR #1 (`ebf8400`) | release + cleanup on lbdw-mac | **passed**: code-only release (deploy 20 s, start 16 s, smoke passed); cleanup found nothing left |
| cleanup.yml | PR #1 closed | cleanup on lbdw-mac | **passed**: preview app destroyed (5.6 s), branch `pr-1` deleted (2.2 s) |

Not verified: whether the workspace IP access list blocks *authenticated* calls from GitHub-hosted runners, and the
GitHub OIDC / OAuth M2M service-principal path.

## Found and fixed

| # | Symptom | Cause | Fix | Guard |
| :-- | :-- | :-- | :-- | :-- |
| F1 | `must be able to SET ROLE "tracker_owner"` | PG 16+: the role's creator has implicit membership with `SET FALSE`; `pg_has_role(...,'MEMBER')` was true | check `pg_has_role(...,'SET')`, grant `WITH INHERIT TRUE, SET TRUE` | `db/bootstrap.sql` |
| F2 | Job run FAILED with `SystemExit: 0` | Databricks Python tasks report any `sys.exit`, even 0, as a failure | exit only on failure | `db/migrate.py` |
| F3 | Preview app could not log in after a re-fork | the app's Postgres role is created by the app binding on create or config change, not on a re-fork under an unchanged app | `grant_app()` registers the role (`LAKEBASE_OAUTH_V1`) when missing | devloop |
| F4 | New app's first deployment: "app exited unexpectedly" | first deployment inferred `python __init__.py` from the files | removed `app/__init__.py`; flat `app/` | unit test |
| F5 | Release ran from the feature branch | a tracked log file blocked `git checkout main`, and the chained command ran the release anyway | `ci_local.sh merge` refuses unless HEAD is `main`; `logs/` untracked | script guard |
| F6 | Cleanup job failed: JSON "Extra data" | `${VAR:-{...}}` in bash closes at the first `}` | build the default separately | |
| F7 | `migrate.py lint` reported "0 findings" for a mistyped path | unknown paths were silently ignored | reject paths that are not migrations | unit test |
| F9 | Production's Data Branch badged all five migrations "new on this branch" | on the root branch every migration was applied there | no badges on a branch without a parent | shipped as PR #3 |
| F10 | `actions/setup-python` failed on the self-hosted macOS runner: `mkdir: /Users/runner: Permission denied` (AGENT_TOOLSDIRECTORY did not help) | its macOS installer writes to the hosted runners' path | self-hosted jobs build Python 3.12 with `uv venv --seed`; hosted jobs keep setup-python (`runner.environment`) | workflows |
| F11 | Preview app start: "Must specify environment variable source using either value or valueFrom" | a PR checkout is a detached merge ref, so `${bundle.git.branch}` was empty | the git ref is a bundle variable passed by devloop | unit test |
| F12 | The preflight claimed an unauthenticated probe would show an IP-list block | from a GitHub-hosted runner the probe answered 401 | the IP verdict is read from the authenticated call | `tools/preflight.sh` |
| F8 | A stale host would follow a re-fork | `PGHOST` is injected at deploy time; a re-forked branch has a new host | the app resolves the host from the endpoint and drops pool + host on an outage | `app/db.py` (deployed; the re-fork case itself was not tested separately, since every push also redeploys) |

## Resources this session created (fe-vm-hls-amer)

- Lakebase project `lbdw-action-tracker`: `production` (protected) and `pre-release-47b6559` (expires
  2026-12-08 09:43Z). The preview and feature branches (`pr-1`, `pr-2`, `pr-3`, `feat-risk-board`, `lab-break-it`) were
  created and deleted again.
- App `lbdw-action-tracker` (CAN_USE for `users`) and job `lbdw-migrate-production`. Preview apps `lbdw-pr-1`, `lbdw-pr-2` and
  `lbdw-pr-3` were created and destroyed again.
- Bundle state under `/Workspace/Users/<me>/.bundle/lakebase-devops-workshop/`.
