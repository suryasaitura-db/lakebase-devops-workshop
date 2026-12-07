#!/usr/bin/env bash
# preflight.sh - can this runner reach the Databricks workspace, and is it authenticated?
# Distinguishes the three failures that look alike in a CI log:
#   * the workspace IP access list blocks this runner's egress IP   (unauthenticated probe -> 403)
#   * the workspace is reachable but no credentials are configured  (vars/secrets missing)
#   * credentials are configured but rejected                       (current-user me fails)
set -uo pipefail
host="${DATABRICKS_HOST:-}"
egress=$(curl -s --max-time 10 https://ifconfig.me 2>/dev/null || echo unknown)
if [[ -z "$host" && -z "${DATABRICKS_CONFIG_PROFILE:-}" ]]; then
  echo "::error::DATABRICKS_HOST is not set (repository variable) and no DATABRICKS_CONFIG_PROFILE"; exit 1
fi
if [[ -n "$host" ]]; then
  body=$(mktemp)
  code=$(curl -s --max-time 20 -o "$body" -w '%{http_code}' "$host/api/2.0/preview/scim/v2/Me")
  echo "runner egress IP: $egress; unauthenticated probe of $host -> HTTP $code"
  if [[ "$code" == 403 ]] && grep -qi "ip" "$body"; then
    echo "::error::The workspace IP access list blocks this runner ($egress): $(head -c 200 "$body"). Use a self-hosted runner on an allow-listed network (vars.RUNNER_LABEL), or ask the workspace admin to allow-list it."
    exit 2
  fi
fi
if [[ -z "${DATABRICKS_CLIENT_ID:-}" && -z "${DATABRICKS_CONFIG_PROFILE:-}" ]]; then
  echo "::error::Workspace reachable, but no CI identity: set vars.DATABRICKS_CLIENT_ID + vars.DATABRICKS_AUTH_TYPE (and secrets.DATABRICKS_CLIENT_SECRET for oauth-m2m)"; exit 3
fi
databricks current-user me -o json | python3 -c "import json,sys; d=json.load(sys.stdin); print('authenticated as', d['userName'])" \
  || { echo "::error::Credentials were rejected (check the federation policy / secret)"; exit 4; }
