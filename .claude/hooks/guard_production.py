#!/usr/bin/env python3
"""PreToolUse guard: the agent cannot touch production outside the release path.

Claude Code pipes the pending tool call as JSON on stdin; exit code 2 blocks it and the message
goes back to the agent. `devloop.py promote` is NOT blocked here -- it is simply not on the allow
list in settings.json, so the human is asked to approve every release (the approval gate).
"""
import json
import re
import sys

call = json.load(sys.stdin)
cmd = (call.get("tool_input") or {}).get("command", "")
RULES = [
    (r"\bmigrate\.py\b.*--branch[ =]production\b", "migrations reach production only through `devloop.py promote`"),
    (r"\bseed\.py\b.*--branch[ =]production\b", "never seed production"),
    (r"(delete-branch|lakebase_branch\.py\b.*\bdelete\b|branch-down)\b.*\bproduction\b", "never delete the production branch"),
    (r"\bdelete-project\b", "never delete a Lakebase project"),
    (r"\bbundle\s+destroy\b.*-t\s*prod\b", "never destroy the production target"),
    (r"\b(psql|pg_dump\s.*--clean)\b.*\bproduction\b", "no direct SQL sessions on production; use a branch"),
]
for rx, why in RULES:
    if re.search(rx, cmd):
        print(f"Blocked by .claude/hooks/guard_production.py: {why}. Work on your paired branch, "
              f"open a preview with `devloop.py preview-up`, and let the release path promote it.", file=sys.stderr)
        sys.exit(2)
sys.exit(0)
