#!/usr/bin/env bash
# agent_feature.sh - Mode B, unattended: hand a feature request to Claude Code in headless mode.
#
#   scripts/agent_feature.sh risk-board 2 "Add a Risk tab: per owner, open / overdue / due in 7 days ..."
#
# The agent works under this repo's CLAUDE.md rules, its permission allow list and the
# production guard hook (.claude/). It stops before the release: promote is not pre-approved, so a
# human runs /feature-ship (or tools/ci_local.sh merge <n>) after reviewing the preview.
set -euo pipefail
cd "$(dirname "$0")/.."
slug=${1:?slug}; pr=${2:?pr number}; shift 2
request=${*:?feature request}
command -v claude >/dev/null || { echo "Claude Code CLI not found (npm i -g @anthropic-ai/claude-code)" >&2; exit 1; }
claude -p --permission-mode acceptEdits --output-format stream-json --verbose "$(cat <<PROMPT
You are the delivery agent for this repository. Follow CLAUDE.md exactly.
Feature request: ${request}
Do, in order, without asking me questions (I am not watching):
1. /feature-start ${slug}  (skip waiting for my OK on the test list; write it into docs/features/${slug}.md)
2. Test-first on the paired branch: write failing tests (tests/live, tests/unit), run them and keep the
   RED output, add the migration(s) and code, re-run until GREEN. Do not weaken tests.
3. Add the tab in the frontend (frontend/README.md "How to add a tab"), run npm test + build.
4. /feature-preview ${pr}
5. Stop. Print the preview URL, the schema diff and the timings. Do NOT merge or promote.
PROMPT
)" | tee "logs/agent_${slug}_$(date +%Y%m%d-%H%M%S).jsonl"
