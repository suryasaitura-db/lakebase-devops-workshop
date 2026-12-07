# Feature: Risk board

**Request.** "Add a Risk tab: for each owner show open, overdue, due-in-7-days and blocked actions with a
risk score, and list the most overdue items. Actions get a due date and a priority."

**Paired branches.** git `feature/risk-board` ↔ Lakebase `feat-risk-board` (forked from `production`).

## Test list (written before any code; each runs against the paired branch)
1. Action items have `due_date` and `priority`; priority is one of low / medium / high / critical (live).
2. The backfill is deterministic: every existing item gets `due_date = meeting.held_on + 3/7/14/30 days`
   by priority, and blocked items are at least high priority (live).
3. `v_owner_risk` agrees with a raw recount of the same rows for every owner (live).
4. `store.risk()` returns owners ordered by risk score and overdue items ordered by days overdue,
   all with `days_overdue > 0` (live).
5. The `risk_board` capability is true on the branch and false on a schema without the columns (live + unit).
6. `GET /api/risk` never 500s: with no database it answers `available: false` from the synthetic tier (unit).
7. The Risk tab is hidden when the capability is false and renders KPIs, chart and table when true (vitest).
