#!/usr/bin/env bash
# ci_local.sh - Mode A ("strict"): run the real GitHub Actions workflow files on this machine.
#
# For organizations where hosted runners are disabled (or not yet approved): the YAML in
# .github/workflows is the single definition of the pipeline; this script replays its `run:`
# steps locally with the same env, `if:` conditions and $GITHUB_* files, in `needs:` order.
#
#   DATABRICKS_CONFIG_PROFILE=DEFAULT tools/ci_local.sh pr 12      # lint -> unit -> preview  (a push to PR #12)
#   DATABRICKS_CONFIG_PROFILE=DEFAULT FEATURE_REF=feature/x tools/ci_local.sh merge 12
#                                                                 # release -> cleanup (on main, after merging PR #12)
#   DATABRICKS_CONFIG_PROFILE=DEFAULT tools/ci_local.sh close 12   # cleanup on close
#   DATABRICKS_CONFIG_PROFILE=DEFAULT tools/ci_local.sh sweep      # the scheduled sweep
#
# Identity: your CLI profile (U2M) instead of the CI service principal; everything else is the
# same code path. PR comments go to logs/gh/pr-<n>-comment.md (REAL_GH=1 posts them for real).
set -euo pipefail
cd "$(dirname "$0")/.."
event=${1:?usage: tools/ci_local.sh pr|merge|close|sweep [pr-number]}
n=${2:-0}
: "${DATABRICKS_CONFIG_PROFILE:?set DATABRICKS_CONFIG_PROFILE to your Databricks CLI profile}"

export PATH="$PWD/.tools:$PWD/.venv/bin:$PATH"          # pinned CLI + the project's Python
export GH_STUB_DIR="${GH_STUB_DIR:-$PWD/logs/gh}"; mkdir -p "$GH_STUB_DIR"
[[ "${REAL_GH:-0}" == 1 ]] || export PATH="$PWD/tools/stubs:$PATH"
export GITHUB_BASE_REF=main LINT_BASE="${LINT_BASE:-main}"
export GITHUB_SHA="$(git rev-parse HEAD)"
head_ref="$(git rev-parse --abbrev-ref HEAD)"

ctx=(--ctx "github.event.pull_request.number=$n" --ctx "github.event.pull_request.head.repo.full_name=local"
     --ctx "github.repository=local" --ctx "github.head_ref=$head_ref" --ctx "github.token=")
job() {  # job <workflow> <job> [event_name]
  echo; echo "================ $1 :: $2 ================"
  python tools/run_workflow_locally.py ".github/workflows/$1" "$2" "${ctx[@]}" \
    --ctx "github.event_name=${3:-pull_request}" --drop-empty-env --skip "Install"   # deps: .venv
}

case "$event" in
  pr)    job pr.yml lint && job pr.yml unit && job pr.yml preview ;;
  merge) # merge.yml runs on a push to main; refuse to release anything else (a failed
         # `git checkout main` must not turn into a release of the feature branch)
         [[ "$head_ref" == main ]] || { echo "merge: HEAD is '$head_ref', not main - merge the PR first" >&2; exit 3; }
         if [[ -z "${GH_STUB_PR_LIST:-}" ]]; then
           feat=$(git log -1 --format=%s | sed -n 's/.*from [^/]*\/\(.*\)$/\1/p')   # "Merge ... from owner/feature/x"
           export GH_STUB_PR_LIST="{\"number\": $n, \"headRefName\": \"${FEATURE_REF:-${feat:-feature/unknown}}\"}"
         fi
         job merge.yml release push && job merge.yml cleanup push ;;
  close) job cleanup.yml cleanup pull_request ;;
  sweep) export GH_STUB_PR_LIST="${GH_STUB_PR_LIST:-}"; job cleanup.yml cleanup schedule ;;   # keep = open PRs
  *)     echo "unknown event $event" >&2; exit 2 ;;
esac
