# Suggestions for the Lakebase DevOps Cookbook

From building and running the Databricks-native example end to end on December 7, 2026: a Databricks App
on Lakebase, delivered with a Databricks Asset Bundle, with a preview app per pull request and an agent
shipping a feature. Everything marked **tested** ran on a live workspace (CLI 1.30.0, SDK 0.172.0,
Lakebase Postgres 17). The step-by-step lab is in the workshop doc, tab "Lab 3 · Databricks-native".

## 1. Add a Databricks-native track next to the Kubernetes one

The cookbook says "No Databricks Asset Bundles - this stack provisions the base with Terraform." For teams
whose app tier is Databricks Apps, every pattern has a bundle-native form. Suggested new templates:

| New template | Replaces / extends | What it is (tested) |
| :-- | :-- | :-- |
| **F. Bundle: the long-lived base** | Template A | `postgres_projects` (pinned `pg_version`, `history_retention_duration`, `default_endpoint_settings` 0.5–2 CU / 300 s, `prevent_destroy`) plus `postgres_branches.production` with `replace_existing: true` + `is_protected: true`. This adopts and protects the auto-created production branch declaratively. First deploy 22 s |
| **G. Per-PR preview app** | Pattern 2 (Argo ApplicationSet) | One app definition with two targets. `preview` deploys it as `<app>-pr-<n>`, bound to branch `pr-<n>` through the app's `postgres` resource (`branch`, `database`, `CAN_CONNECT_AND_CREATE`), with its own state folder per PR. `bundle destroy -t preview` + `delete-branch` on close. First preview 208 s; later pushes 104–106 s; teardown 13 s |
| **H. App identity on branches** | Pattern 3 / Template D | Each app has its own service principal, so the production app's SP must not own the schema. Use a `<app>_owner` NOLOGIN role (owns the schema; migrations `SET ROLE` to it) and a `<app>_rw` role (default privileges), and grant `_rw` to each app's SP on its branch. Roles and grants are copied at fork time |
| **I. Migration replay as a bundle job** | Template C | `jobs.migrate` (serverless, `environment_version: "4"`, pinned `databricks-sdk` + `psycopg`) runs the same runner inside the workspace: `bundle run migrate -t prod`, 35 s. Use it where runners cannot reach port 5432 |
| **J. Local workflow runner** | Appendix H option 2 | Replays the real workflow YAML's `run:` steps locally (env layering, `if:`, `$GITHUB_*` files, masks). Strict-mode CI without hosted runners. PR #2 ran 3 pushes, a merge and a cleanup this way |
| **K. Agent kit** | Pattern 9 (framework-agnostic form) | `CLAUDE.md` rules + `/feature-start`, `/feature-preview`, `/feature-ship` + a `PreToolUse` hook that blocks production migrations, seeds, SQL sessions, deletes and `bundle destroy`. The release command stays off the allow list, so the permission prompt is the human gate |

## 2. Corrections to the current templates (checked against the CLI, SDK and a live project)

1. **Pattern 10 (PITR):** `restore_at_timestamp` is not a field; use `spec.source_branch_time`. Lakebase snaps
   back to the last WAL record (4–29 s in tests), so read the effective time back from the created branch.
   Retention is the project's `history_retention_duration` (e.g. `604800s`), not `spec.pitr_retention_days`.
2. **Pattern 12 (Terraform endpoint):** `idle_timeout_seconds` does not exist. Scale-to-zero is
   `suspend_timeout_duration` (e.g. `"300s"`) or `no_suspension`. Set `default_endpoint_settings` on the
   project so every new branch inherits a short suspend. A new branch takes no compute settings of its own,
   and "default 7 days sleep" is not the default. Set it explicitly.
3. **Pattern 8 (monitoring):** `list-branches` has no `storage_used_mb` or `spec.ttl`. Size is
   `status.logical_size_bytes` (33 MB for this production branch); expiry is `status.expire_time`, absent when
   the branch has no expiry. The jq examples need updating.
4. **Pattern 3:** `databricks/setup-cli@main` with `version: 0.20.0` installs a CLI from 2023. Pin
   `databricks/setup-cli@v1.30.0` or later; bundle `postgres_*` resources and the app `postgres` resource need a
   recent CLI.
5. **Pattern 4, Approach A:** `ALTER TABLE … SET COLUMN MASK` is Unity Catalog SQL, not Postgres. UC masks apply
   when you read through the UC-registered catalog and do not propagate into Postgres branches. A CI job that
   connects to a branch over the wire sees raw values. Lead with Approach B (sanitized-base branch) for any
   direct Postgres connection. Also, `databricks unity-catalog grants update` is not a command; it is
   `databricks grants update catalog <name> --json …`, and `create-catalog` takes the catalog id as a positional
   argument plus `--json` (as Pattern 11 already shows).
6. **Pattern 11:** `databricks lakehouse-sync list` is not a command. CDC to Delta is programmable through the
   Beta `databricks postgres create-cdf-config` / `get-cdf-status` commands. `create-synced-table` takes the
   synced table id as a positional argument plus `--json`, not `--project-id … --sync-mode` flags.
7. **Pattern 6 (expand/contract SQL):** `UPDATE … LIMIT 1000` is not valid Postgres. Batch with
   `WHERE id IN (SELECT id … LIMIT 1000)`. Add the lock-safe three-file pattern: V003 `ADD CONSTRAINT … NOT VALID`,
   V004 `VALIDATE CONSTRAINT` in its own transaction, and V005 `CREATE INDEX CONCURRENTLY` in a non-transactional
   file. Squawk (`constraint-missing-not-valid`) rejected doing the first two in one transaction.
8. **Pattern 1:** `dev` forking from `staging` (stacked) contradicts the cookbook's own advice to keep long-running
   branches side by side under production. A branch with children cannot be deleted or reset, which blocks a
   refresh. Make horizontal the default.
9. **Pattern 5:** the cross-workspace `create-branch` with a `source_branch` in another workspace has no API today.
   Label the step as roadmap rather than a command with [verify].
10. **Branch limits (Appendix F):** next to "500 branches per project", add the default of 10 unarchived branches per
    project (enforced; raised on request). It caps concurrent PR branches before the 20-compute limit does.

## 3. Gotchas worth a line each (all hit and fixed in the example)

- **PostgreSQL 16+ role membership:** a role's creator gets membership with `SET FALSE`, so
  `pg_has_role(…,'MEMBER')` is true while `SET ROLE` fails. Check `pg_has_role(…,'SET')` and grant `WITH SET TRUE`.
- **The app's Postgres role on a re-forked branch:** the `postgres` app resource creates the SP's
  `LAKEBASE_OAUTH_V1` role (`dbrx-apps-<client id>`) when the app is created or its config changes. Re-fork the
  branch under an unchanged app and the role is gone. The pipeline must register it (`create-role`) when it is missing.
- **PGHOST goes stale:** a deleted and re-forked branch keeps its name but gets a new endpoint host. Apps should
  resolve the host from the endpoint at connect time, or be redeployed after the re-fork.
- **A brand-new app's first deployment infers its start command from the files.** The bundle's inline command applies
  from the next deployment. An `app/__init__.py` made the first deploy run `python __init__.py`.
- **Databricks Python job tasks report `sys.exit(0)` as a failure.** Exit only on errors.
- **A CI identity that takes over production deploys needs the same bundle state.** Use a shared `root_path` or
  `bundle deployment bind`, or the first CI deploy tries to create a second app.
- **Lint gates must fail on a typo.** A mis-split file list linted nothing and reported "0 findings"; the runner now
  rejects unknown paths.

## 4. Evidence the cookbook can cite (measured December 7, 2026)

| Step | Seconds |
| :-- | --: |
| Branch fork until its compute is ACTIVE | 7–8 |
| Three migrations rehearsed on production-shaped data | 3.2 |
| First preview app of a PR, fork to smoke test | 208 |
| Each later push to the PR | 104–106 |
| Release: rollback branch, replay, deploy, start, smoke | ≈ 70 |
| Migration replay as an in-workspace job | 35 |

**Data-dependent defect, caught twice:** a `UNIQUE (meeting_id, lower(title))` migration applied in 0 ms on an
empty `postgres:17` container and failed on a branch of production (13 duplicate groups, 28 rows). The first
dedupe fix also failed on the branch, because triplicates collided after renaming. Production was never touched.

## 5. Structure

- Label each template **tested** (with date and versions) or **illustrative**. Several templates mix verified commands
  with invented flags, and readers cannot tell which is which.
- Give each pattern a "Databricks-native" row beside the Kubernetes row (section 1).
- Link the runnable example repository from every template it covers.
