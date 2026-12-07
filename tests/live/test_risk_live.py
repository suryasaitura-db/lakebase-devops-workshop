"""Risk board (feature/risk-board): live tests on the paired branch, written before the code."""
import pytest

from app import store

pytestmark = pytest.mark.live
WEIGHT_DAYS = {"critical": 3, "high": 7, "medium": 14, "low": 30}


def test_action_items_have_due_date_and_priority(conn):
    cols = {r[0] for r in conn.execute("""SELECT column_name FROM information_schema.columns
                                          WHERE table_schema = 'tracker' AND table_name = 'action_item'""")}
    assert {"due_date", "priority"} <= cols
    bad = conn.execute("""SELECT count(*) FROM tracker.action_item
                          WHERE priority NOT IN ('low', 'medium', 'high', 'critical')""").fetchone()[0]
    assert bad == 0


def test_backfill_is_deterministic(conn):
    rows = conn.execute("""SELECT a.priority, a.status, a.due_date - m.held_on
                           FROM tracker.action_item a JOIN tracker.meeting m ON m.id = a.meeting_id
                           WHERE a.title <> 'Prove the branch is writable'""").fetchall()
    assert rows
    for priority, status, days in rows:
        assert days == WEIGHT_DAYS[priority]
        if status == "blocked":
            assert priority in ("high", "critical")


def test_owner_risk_view_matches_a_raw_recount(conn):
    view = {r[0]: r[1:] for r in conn.execute("SELECT owner, open, overdue, due_7d, blocked FROM tracker.v_owner_risk")}
    raw = {r[0]: r[1:] for r in conn.execute("""
        SELECT owner,
               count(*) FILTER (WHERE status <> 'done'),
               count(*) FILTER (WHERE status <> 'done' AND due_date < current_date),
               count(*) FILTER (WHERE status <> 'done' AND due_date >= current_date AND due_date < current_date + 7),
               count(*) FILTER (WHERE status = 'blocked')
        FROM tracker.action_item GROUP BY owner""")}
    assert view == raw and len(view) >= 5


def test_risk_report_is_ordered_and_honest(conn):
    r = store.risk(conn)
    assert r["available"] is True
    scores = [o["risk_score"] for o in r["owners"]]
    assert scores == sorted(scores, reverse=True) and scores[0] > 0
    days = [i["days_overdue"] for i in r["overdue"]]
    assert days and all(d > 0 for d in days) and days == sorted(days, reverse=True)
    assert r["totals"]["overdue"] == sum(o["overdue"] for o in r["owners"])


def test_capability_is_on_for_this_branch(conn):
    assert store.capabilities(conn)["risk_board"] is True
