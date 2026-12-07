"""SQL for the Action Tracker. Every function takes an open psycopg connection (autocommit)."""
from __future__ import annotations

import datetime as dt
from typing import Any

STATUSES = ("open", "in_progress", "blocked", "done")

ACTION_COLS = """a.id, a.meeting_id, m.title AS meeting_title, a.title, a.owner, a.status,
                 a.created_at, a.updated_at, a.completed_at"""


def _rows(cur) -> list[dict[str, Any]]:
    names = [d.name for d in cur.description]
    return [dict(zip(names, (_json(v) for v in r))) for r in cur.fetchall()]


def _json(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.isoformat()
    return v


# ---------------------------------------------------------------- meetings / actions
def list_meetings(c) -> list[dict]:
    cur = c.execute("""
        SELECT m.id, m.title, m.held_on, m.organizer, m.created_at,
               count(a.id) AS action_count,
               count(a.id) FILTER (WHERE a.status <> 'done') AS open_count
        FROM tracker.meeting m LEFT JOIN tracker.action_item a ON a.meeting_id = m.id
        GROUP BY m.id ORDER BY m.held_on DESC, m.id DESC""")
    return _rows(cur)


def create_meeting(c, title: str, held_on: dt.date, organizer: str) -> dict:
    cur = c.execute("""INSERT INTO tracker.meeting (title, held_on, organizer) VALUES (%s, %s, %s)
                       RETURNING id, title, held_on, organizer, created_at, 0 AS action_count, 0 AS open_count""",
                    (title, held_on, organizer))
    return _rows(cur)[0]


def list_actions(c, status=None, owner=None, meeting_id=None, q=None, limit=200) -> dict:
    where, params = [], []
    if status:
        where.append("a.status = %s"); params.append(status)
    if owner:
        where.append("a.owner = %s"); params.append(owner)
    if meeting_id:
        where.append("a.meeting_id = %s"); params.append(meeting_id)
    if q:
        where.append("a.title ILIKE %s"); params.append(f"%{q}%")
    sql = (f"SELECT {ACTION_COLS} FROM tracker.action_item a JOIN tracker.meeting m ON m.id = a.meeting_id "
           f"{'WHERE ' + ' AND '.join(where) if where else ''} ORDER BY a.updated_at DESC, a.id DESC LIMIT %s")
    items = _rows(c.execute(sql, (*params, limit)))
    owners = [r[0] for r in c.execute("SELECT DISTINCT owner FROM tracker.action_item ORDER BY 1").fetchall()]
    return {"items": items, "owners": owners}


def get_action(c, action_id: int) -> dict | None:
    rows = _rows(c.execute(f"SELECT {ACTION_COLS} FROM tracker.action_item a JOIN tracker.meeting m "
                           f"ON m.id = a.meeting_id WHERE a.id = %s", (action_id,)))
    return rows[0] if rows else None


def create_action(c, meeting_id: int, title: str, owner: str) -> dict | None:
    row = c.execute("""INSERT INTO tracker.action_item (meeting_id, title, owner)
                       SELECT id, %s, %s FROM tracker.meeting WHERE id = %s RETURNING id""",
                    (title, owner, meeting_id)).fetchone()
    return get_action(c, row[0]) if row else None


def update_action(c, action_id: int, fields: dict) -> dict | None:
    sets, params = [], []
    for k in ("title", "owner", "status"):
        if fields.get(k) is not None:
            sets.append(f"{k} = %s"); params.append(fields[k])
    if "status" in fields and fields["status"] is not None:
        sets.append("completed_at = CASE WHEN %s = 'done' THEN coalesce(completed_at, now()) ELSE NULL END")
        params.append(fields["status"])
    if not sets:
        return get_action(c, action_id)
    sets.append("updated_at = now()")
    row = c.execute(f"UPDATE tracker.action_item SET {', '.join(sets)} WHERE id = %s RETURNING id",
                    (*params, action_id)).fetchone()
    return get_action(c, row[0]) if row else None


def summary(c) -> dict:
    counts = {s: 0 for s in STATUSES}
    for status, n in c.execute("SELECT status, count(*) FROM tracker.action_item GROUP BY status").fetchall():
        counts[status] = n
    counts["total"] = sum(counts.values())
    by_owner = _rows(c.execute("""
        SELECT owner,
               count(*) FILTER (WHERE status = 'open') AS open,
               count(*) FILTER (WHERE status = 'in_progress') AS in_progress,
               count(*) FILTER (WHERE status = 'blocked') AS blocked,
               count(*) FILTER (WHERE status = 'done') AS done
        FROM tracker.action_item GROUP BY owner ORDER BY count(*) FILTER (WHERE status <> 'done') DESC, owner"""))
    meetings = c.execute("SELECT count(*) FROM tracker.meeting").fetchone()[0]
    return {"counts": counts, "by_owner": by_owner, "meetings": meetings}


# ---------------------------------------------------------------- the database itself
def capabilities(c) -> dict[str, bool]:
    """Features whose schema exists on this branch. New code checks for the columns it needs
    instead of assuming them, so a deploy can land before or after its migration."""
    cols = {f"{t}.{col}" for t, col in c.execute(
        "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'tracker'").fetchall()}
    return {"risk_board": {"action_item.due_date", "action_item.priority"} <= cols}


def branch_report(c, branch_id: str) -> dict:
    server = c.execute("SELECT split_part(version(), ' on ', 1), session_user, current_database()").fetchone()
    migrations = _rows(c.execute("""SELECT version, description, applied_at, applied_by, applied_on, execution_ms
                                    FROM tracker.schema_migrations ORDER BY applied_at, version"""))
    for m in migrations:
        m["on_this_branch"] = bool(branch_id) and m.get("applied_on") == branch_id
    stamp = None
    if _has_table(c, "branch_info"):
        rows = _rows(c.execute("SELECT * FROM tracker.branch_info WHERE branch_id = %s", (branch_id,)))
        stamp = rows[0] if rows else None
    diff = (stamp or {}).get("schema_diff")
    added_cols = set((diff or {}).get("added_columns", []))
    tables = []
    for name, kind, size in c.execute("""
            SELECT c.relname, CASE c.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized view' ELSE 'table' END,
                   pg_size_pretty(pg_total_relation_size(c.oid))
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'tracker' AND c.relkind IN ('r', 'v', 'm', 'p') ORDER BY c.relkind, c.relname""").fetchall():
        cols = [{"name": col, "type": typ, "nullable": nul == "YES", "default": default,
                 "added_on_this_branch": f"{name}.{col}" in added_cols}
                for col, typ, nul, default in c.execute(
                    """SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
                       WHERE table_schema = 'tracker' AND table_name = %s ORDER BY ordinal_position""", (name,)).fetchall()]
        rows = c.execute(f'SELECT count(*) FROM tracker."{name}"').fetchone()[0]
        tables.append({"name": name, "kind": kind, "rows": rows, "size": size, "columns": cols,
                       "added_on_this_branch": name in set((diff or {}).get("added_tables", []))})
    return {"server": {"version": server[0], "current_user": server[1], "database": server[2]},
            "schema_version": migrations[-1]["version"] if migrations else None,
            "migrations": migrations, "stamp": stamp, "schema_diff": diff, "tables": tables}


def releases(c) -> list[dict]:
    if not _has_table(c, "release_log"):
        return []
    return _rows(c.execute("SELECT * FROM tracker.release_log ORDER BY released_at DESC, id DESC LIMIT 50"))


def _has_table(c, name: str) -> bool:
    return c.execute("SELECT to_regclass(%s) IS NOT NULL", (f"tracker.{name}",)).fetchone()[0]


# ---------------------------------------------------------------- Risk board (V003+)
def risk(c, limit: int = 25) -> dict:
    """Per-owner risk and the most overdue open items. Needs V003 (due_date, priority,
    v_owner_risk); on an older schema it reports available=False instead of failing."""
    if not capabilities(c)["risk_board"]:
        return {"available": False, "owners": [], "overdue": [], "totals": {}}
    owners = _rows(c.execute("""SELECT owner, open, overdue, due_7d, blocked, risk_score
                                FROM tracker.v_owner_risk ORDER BY risk_score DESC, overdue DESC, owner"""))
    overdue = _rows(c.execute(f"""
        SELECT {ACTION_COLS}, a.due_date, a.priority, current_date - a.due_date AS days_overdue
        FROM tracker.action_item a JOIN tracker.meeting m ON m.id = a.meeting_id
        WHERE a.status <> 'done' AND a.due_date < current_date
        ORDER BY days_overdue DESC, a.id LIMIT %s""", (limit,)))
    totals = {k: sum(o[k] for o in owners) for k in ("open", "overdue", "due_7d", "blocked")}
    totals["owners_at_risk"] = sum(1 for o in owners if o["risk_score"] > 0)
    return {"available": True, "owners": owners, "overdue": overdue, "totals": totals}
