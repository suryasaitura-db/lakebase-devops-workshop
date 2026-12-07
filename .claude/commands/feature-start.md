---
description: Start a feature - git branch + paired Lakebase branch forked from production + .env
argument-hint: <slug, e.g. risk-board>
---
Start the feature `$ARGUMENTS` following CLAUDE.md.

1. Make sure the working tree is clean and you are on `main` (`git status`). If not, stop and tell me.
2. `git checkout -b feature/$ARGUMENTS`
3. Create the paired database branch and the local credentials:
   `.venv/bin/python scripts/devloop.py branch-up --name feat-$ARGUMENTS --ttl 8h`
   (copy-on-write fork of production, about a second; writes `.env`, mode 600, token valid 1 h —
   re-run the same command to refresh it).
4. Show me: the branch id, its parent and fork time, its expiry, and
   `.venv/bin/python db/migrate.py --branch feat-$ARGUMENTS --project lbdw-action-tracker status`.
5. Then propose a short test list for the feature (behaviours, one line each) and wait for my OK
   before writing code. Tests come first and run against the paired branch.
