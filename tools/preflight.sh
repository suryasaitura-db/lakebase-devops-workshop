#!/usr/bin/env bash
# preflight.sh - can this runner reach the Databricks workspace, and is it authenticated?
# Distinguishes the failures that look alike in a CI log:
#   * the workspace is not reachable at all (DNS, proxy, TLS)       (unauthenticated probe fails)
#   * reachable, but no credentials are configured                  (vars/secrets missing)
#   * the IP access list blocks this runner's egress IP             (the AUTHENTICATED call says so;
#     an unauthenticated probe answers 401 either way - seen from a GitHub-hosted runner, Dec 7 2026)
#   * credentials are configured but rejected                       (current-user me fails otherwise)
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
  if [[ "$code" == 000 ]]; then
    echo "::error::Cannot reach $host from this runner (DNS, proxy or TLS)"; exit 1
  fi
fi
if [[ -z "${DATABRICKS_CLIENT_ID:-}" && -z "${DATABRICKS_CONFIG_PROFILE:-}" ]]; then
  echo "::error::Workspace reachable, but no CI identity: set vars.DATABRICKS_CLIENT_ID + vars.DATABRICKS_AUTH_TYPE (and secrets.DATABRICKS_CLIENT_SECRET for oauth-m2m)"; exit 3
fi
if out=$(databricks current-user me -o json 2>&1); then
  echo "$out" | python3 -c "import json,sys; print('authenticated as', json.load(sys.stdin)['userName'])"
elif echo "$out" | grep -qiE "ip (access list|acl)|blocked by|source ip"; then
  echo "::error::The workspace IP access list blocks this runner ($egress). Run Databricks jobs on an allow-listed runner (vars.DATABRICKS_RUNNER_LABEL) or ask the workspace admin. $(echo "$out" | head -c 200)"; exit 2
else
  echo "::error::Credentials were rejected (check the federation policy / secret): $(echo "$out" | head -c 300)"; exit 4
fi
