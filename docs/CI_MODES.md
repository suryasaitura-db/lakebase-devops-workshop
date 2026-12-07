# One pipeline, three ways to run it

`.github/workflows/{pr,merge,cleanup}.yml` are the single definition of the pipeline. Each job is a
thin wrapper around `scripts/devloop.py`, so the same steps run in all three modes and produce the
same artifacts: the PR branch, the preview app, the schema diff, the release log row.

| | A. Strict | B. Agent-driven | C. Fully automated |
| :-- | :-- | :-- | :-- |
| Runner | your laptop or a jump host | Claude Code, in a terminal or headless | GitHub Actions: lint + unit on GitHub-hosted runners; jobs that call Databricks on `vars.DATABRICKS_RUNNER_LABEL` (default `ubuntu-latest`) |
| Entry point | `tools/ci_local.sh pr\|merge\|close\|sweep <n>` | `/feature-start`, `/feature-preview`, `/feature-ship`, `scripts/agent_feature.sh` | `on: pull_request`, `on: push: main`, schedule |
| Identity | your CLI profile (OAuth U2M) | your CLI profile (OAuth U2M) | a CI service principal: GitHub OIDC (no secret) or OAuth M2M |
| Approval gate | you run `merge` | Claude Code permission prompt for the release command (not on the allow list) | GitHub environment `production` with required reviewers |
| PR comment | `logs/gh/pr-<n>-comment.md` (`REAL_GH=1` posts it with `gh`) | same as A | posted by `gh pr comment` |
| Status in this build | **run end to end** (PR #2: 3 pushes, merge, cleanup) | **run end to end** (Risk board feature) | **run end to end on GitHub Actions** (PR #1 in the GitHub repo): lint + unit on hosted runners; preview, release and cleanup on a self-hosted macOS runner, authenticated through a CLI profile. The OIDC / M2M service-principal path is not yet exercised |

## Mode A — strict

```bash
export DATABRICKS_CONFIG_PROFILE=<profile>
tools/ci_local.sh pr 12                         # lint -> unit -> preview, as on a push to PR #12
git checkout main && git merge --no-ff feature/x
FEATURE_REF=feature/x tools/ci_local.sh merge 12    # release -> cleanup (refuses unless HEAD is main)
tools/ci_local.sh close 12                      # closed without merging
tools/ci_local.sh sweep                         # the scheduled orphan sweep
```

`tools/run_workflow_locally.py` replays a job's `run:` steps with the workflow's env layering, `if:`
conditions, `$GITHUB_ENV` / `$GITHUB_OUTPUT` / `$GITHUB_STEP_SUMMARY` files and `::add-mask::` handling.
`uses:` steps are skipped (the tools come from `.tools/` and `.venv/`), and so are the `Install` steps.

## Mode B — agent-driven

Interactive: run `claude` in the repository. `CLAUDE.md` holds the rules, `.claude/commands/` the three
commands, and `.claude/settings.json` the allow list plus a `PreToolUse` hook,
`.claude/hooks/guard_production.py`. The hook blocks direct migrations, seeds, SQL sessions,
branch deletes and `bundle destroy` against production, whatever the agent was asked.

Unattended: `scripts/agent_feature.sh <slug> <pr> "<feature request>"` runs Claude Code headless
(`claude -p`) through start → test-first → tab → preview, then stops. A human reviews the preview and
runs `/feature-ship <pr>`.

## Mode C — fully automated (GitHub Actions)

**Network first.** A workspace with an IP access list rejects authenticated calls from runners whose egress
IP is not allow-listed, and GitHub-hosted runners have dynamic IPs. `tools/preflight.sh`, the first step of
every Databricks job, says which failure you have: unreachable, no credentials, IP-blocked (read from the
authenticated call; an unauthenticated probe answers 401 either way), or credentials rejected. Run the
`runner-check` workflow by hand to probe both runner types. Where hosted runners are blocked, register a
self-hosted runner on an allow-listed network and set `vars.DATABRICKS_RUNNER_LABEL` to its label. Lint and
unit tests keep running on GitHub-hosted runners, because they never call Databricks.

Not run in this build. These are the steps, in order:

1. **A CI service principal.** `databricks service-principals create --display-name lbdw-ci`. Note its
   application id.
2. **Authentication — pick one.**
   - *GitHub OIDC (recommended, no secret):* an account admin adds a federation policy to the service principal
     for `https://token.actions.githubusercontent.com`. Use two subjects: `repo:<org>/<repo>:pull_request` for
     PR runs, and `repo:<org>/<repo>:environment:production` for the release job. Set
     `vars.DATABRICKS_AUTH_TYPE=github-oidc`. The workflows already request `id-token: write`. Check the
     audience value against the "Authenticate with GitHub Actions" page of the Databricks docs.
   - *OAuth M2M:* create an OAuth secret for the service principal, store it as
     `secrets.DATABRICKS_CLIENT_SECRET` and set `vars.DATABRICKS_AUTH_TYPE=oauth-m2m`.
3. **Lakebase access.** The project owner runs these once:
   - `CAN_MANAGE` on the project: add `permissions: [{service_principal_name: <app id>, level: CAN_MANAGE}]` to
     `postgres_projects.tracker_db` in `databricks.yml`, then deploy.
   - A Postgres identity on production:
     `databricks postgres create-role projects/lbdw-action-tracker/branches/production --role-id ci-lbdw --json '{"spec":{"identity_type":"SERVICE_PRINCIPAL","postgres_role":"<app id>","auth_method":"LAKEBASE_OAUTH_V1"}}'`
   - Migrator rights: `GRANT tracker_owner TO "<app id>" WITH INHERIT TRUE, SET TRUE; GRANT tracker_rw TO "<app id>" WITH SET TRUE;`
     Branches copy roles and grants at fork time, so every `pr-<n>` inherits them.
4. **One bundle state for production.** The bundle keeps its state under the deploying identity's
   `root_path`. If CI deploys `-t prod` as itself, it sees no state and tries to create a second app, which fails
   with "already exists". Do one of these before the first CI release:
   - point `targets.prod.workspace.root_path` at a shared folder that both identities can write, e.g.
     `/Workspace/Shared/.bundle/${bundle.name}/prod`; or
   - bind the existing resources once, as the service principal:
     `databricks bundle deployment bind tracker lbdw-action-tracker -t prod` (plus `tracker_db`, `production`
     and `migrate`).

   After that, release only from CI.
5. **Repository settings.** Set `vars.DATABRICKS_HOST`, `vars.DATABRICKS_CLIENT_ID`, `vars.DATABRICKS_AUTH_TYPE`,
   optionally `vars.LAKEBASE_PROJECT` and `vars.DATABRICKS_RUNNER_LABEL`. Add an environment `production` with required
   reviewers. Protect `main` and require the `pr / preview` check.
6. **First run.** Open a PR that changes nothing: `pr.yml` should fork `pr-<n>`, deploy `lbdw-pr-<n>` and comment.
   Close it: `cleanup.yml` removes both.

Identity reminder: the CI service principal deploys the preview apps, so it owns them. Each preview app has
its own service principal, and `devloop.py` grants it `tracker_rw` on its branch.
