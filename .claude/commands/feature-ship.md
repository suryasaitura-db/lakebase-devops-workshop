---
description: Merge the feature and release it (rollback point -> replay migrations -> deploy prod)
argument-hint: <pr number used for the preview, e.g. 2>
---
Ship the current feature branch. This changes production, so be explicit at every step.

1. Confirm the preview for PR `$ARGUMENTS` passed its smoke test and that I reviewed it. If you have
   no evidence of both in this conversation, stop and ask.
2. `git checkout main && git merge --no-ff <feature branch> -m "Merge PR #$ARGUMENTS: <title>"`
3. Release (I will be asked to approve this command - that is the release gate):
   `DATABRICKS_CONFIG_PROFILE=${DATABRICKS_CONFIG_PROFILE:-DEFAULT} tools/ci_local.sh merge $ARGUMENTS`
   It creates the rollback-point branch, replays the pending migrations on production, deploys
   the prod target, smoke-tests it, writes the release log, then removes the PR preview and the
   paired feature branch.
4. Verify and report: production `/api/meta` capabilities, the new release row
   (`/api/releases`), `devloop.py status` (no leftover pr-/feat- branches or preview apps), and the
   rollback branch name + expiry. If anything failed, say exactly what and do not retry blindly.
