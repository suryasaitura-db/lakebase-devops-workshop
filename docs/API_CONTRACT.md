# Action Tracker — API contract (v1)

The FastAPI backend (`app/`) serves the built frontend from `app/static/` and these JSON endpoints.
Every **read** endpoint returns HTTP 200 even when Lakebase is down: it falls back to labeled synthetic data
and sets `"source": "synthetic"` plus `"source_reason"`. **Writes** return 503 when the store is down,
400 on validation errors, 404 when the id does not exist.

All timestamps are RFC 3339 strings (UTC). Dates are `YYYY-MM-DD`.

## GET /api/health
```json
{"ok": true, "db": "up"}            // db: "up" | "down"
```

## GET /api/meta
Who/where am I. Drives the navbar environment pill and which tabs are shown.
```json
{
  "app": "action-tracker",
  "version": "1.0.0",
  "git_sha": "abc1234",                       // may be "unknown"
  "environment": "production",                 // "production" | "preview" | "local"
  "preview_id": null,                          // e.g. "pr-12" or "feat-risk-board" when environment = preview
  "lakebase": {
    "project": "lbdw-action-tracker",
    "branch": "production",                    // branch id the app is bound to
    "endpoint": "projects/lbdw-action-tracker/branches/production/endpoints/primary",
    "database": "databricks_postgres"
  },
  "source": "lakebase",                        // "lakebase" | "synthetic"
  "source_reason": null,                       // string when synthetic
  "capabilities": {"risk_board": false},       // features whose schema exists on this branch
  "workspace_host": "https://fe-vm-hls-amer.cloud.databricks.com"
}
```

## GET /api/summary
KPIs for the Actions page header.
```json
{
  "source": "lakebase",
  "counts": {"open": 120, "in_progress": 40, "blocked": 9, "done": 230, "total": 399},
  "by_owner": [{"owner": "Priya Shah", "open": 12, "in_progress": 3, "blocked": 1, "done": 20}],
  "meetings": 42
}
```

## GET /api/meetings
```json
{
  "source": "lakebase",
  "items": [
    {"id": 7, "title": "Supply review", "held_on": "2026-11-20", "organizer": "Dana Lee",
     "action_count": 9, "open_count": 4, "created_at": "2026-11-20T15:00:00Z"}
  ]
}
```
Sorted newest `held_on` first.

## POST /api/meetings
Body `{"title": str (1-200), "held_on": "YYYY-MM-DD", "organizer": str (1-100)}` → 201 `{"item": {...meeting}}`.

## GET /api/actions?status=&owner=&meeting_id=&q=&limit=
All filters optional. `status` ∈ `open|in_progress|blocked|done`. `q` = case-insensitive title search. `limit` default 200.
```json
{
  "source": "lakebase",
  "items": [
    {"id": 101, "meeting_id": 7, "meeting_title": "Supply review", "title": "Send revised forecast",
     "owner": "Priya Shah", "status": "open",
     "created_at": "2026-11-20T15:05:00Z", "updated_at": "2026-11-21T09:00:00Z", "completed_at": null}
  ],
  "owners": ["Dana Lee", "Priya Shah"]           // distinct owners for the filter dropdown
}
```
Sorted by `updated_at` desc.

## POST /api/actions
Body `{"meeting_id": int, "title": str (1-300), "owner": str (1-100)}` → 201 `{"item": {...action}}`.

## PATCH /api/actions/{id}
Body: any of `{"status": ..., "owner": ..., "title": ...}` → 200 `{"item": {...action}}`.
Setting `status` to `done` sets `completed_at`; any other status clears it.

## GET /api/branch
What database is this app running on? Powers the **Data Branch** tab. `branch.lookup` says whether the
Lakebase control-plane lookup worked; when it did not, the fields come from the pipeline's provenance stamp.
```json
{
  "source": "lakebase",
  "branch": {
    "name": "projects/lbdw-action-tracker/branches/pr-12",
    "branch_id": "pr-12",
    "parent": "production",                    // null for the root branch
    "forked_at": "2026-12-07T18:00:00Z",       // source_branch_time (null for the root)
    "create_time": "2026-12-07T18:00:02Z",
    "expire_time": "2026-12-07T22:00:02Z",     // null = no expiry
    "is_protected": false,
    "is_default": false,
    "state": "READY",
    "lookup": "api"                            // "api" | "stamp" | "unavailable"
  },
  "provenance": {                              // written by the pipeline that deployed this app (may be null)
    "git_sha": "abc1234", "git_ref": "feature/risk-board", "pr_number": 12,
    "deployed_by": "ci-sp or user", "deployed_at": "2026-12-07T18:03:00Z", "preview_url": "https://..."
  },
  "server": {"version": "PostgreSQL 17.6", "current_user": "<client id>", "database": "databricks_postgres"},
  "schema_version": "V003",
  "migrations": [
    {"version": "V001", "description": "tracker schema", "applied_at": "2026-12-07T10:00:00Z",
     "applied_by": "someone@x.com", "execution_ms": 210, "on_this_branch": false},
    {"version": "V003", "description": "due date and priority", "applied_at": "2026-12-07T18:01:00Z",
     "applied_by": "...", "execution_ms": 95, "on_this_branch": true}
  ],
  "schema_diff": {                             // vs the parent at deploy time (null on production)
    "added_columns": ["action_item.due_date", "action_item.priority"],
    "added_tables": ["v_owner_risk"],
    "added_indexes": ["idx_action_item_owner_due"],
    "removed": []
  },
  "tables": [
    {"name": "action_item", "kind": "table", "rows": 412, "size": "96 kB",
     "columns": [{"name": "id", "type": "bigint", "nullable": false, "added_on_this_branch": false}]}
  ]
}
```

## GET /api/releases
Every merge to main that reached production. Newest first.
```json
{"source": "lakebase",
 "items": [{"id": 3, "git_sha": "abc1234", "schema_version": "V003", "migrations": ["V003", "V004"],
            "released_by": "...", "released_at": "2026-12-07T19:00:00Z", "rollback_branch": "pre-release-abc1234",
            "notes": "Risk board tab"}]}
```

## GET /api/risk?limit= (feature/risk-board, schema V003+)
The **Risk** tab, shown only when `meta.capabilities.risk_board` is true. On a branch without the
V003 schema it answers `available: false` (never an error).
```json
{"source": "lakebase", "available": true,
 "owners": [{"owner": "Elena Rossi", "open": 31, "overdue": 25, "due_7d": 2, "blocked": 6, "risk_score": 100}],
 "overdue": [{"id": 88, "meeting_id": 12, "meeting_title": "...", "title": "Share SLA breach summary", "owner": "Elena Rossi",
              "status": "open", "due_date": "2026-09-11", "priority": "high", "days_overdue": 87, "...": "..."}],
 "totals": {"open": 172, "overdue": 118, "due_7d": 17, "blocked": 29, "owners_at_risk": 10}}
```

## GET /api/links
"Where it runs" deep links for the How It Works page. Built server-side from env; never fails.
```json
{"items": [
  {"group": "Lakebase", "label": "Project lbdw-action-tracker", "url": "https://<host>/lakebase/projects/lbdw-action-tracker"},
  {"group": "Lakebase", "label": "Branch pr-12 (this app's database)", "url": "https://..."},
  {"group": "App", "label": "This app (lbdw-pr-12)", "url": "https://<host>/apps/lbdw-pr-12"},
  {"group": "Delivery", "label": "Git commit abc1234", "url": "https://github.com/..."}
 ],
 "note": "Links open in a new tab and use your own permissions."}
```
