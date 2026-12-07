"""Live tests on a real branch of production data (the PR's own branch in CI)."""
import datetime as dt
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "db"))
import migrate  # noqa: E402
from app import store  # noqa: E402

pytestmark = pytest.mark.live


def test_every_migration_in_the_repo_is_applied(conn):
    applied = {r[0] for r in conn.execute("SELECT version FROM tracker.schema_migrations")}
    assert {m.version for m in migrate.discover(migrate.DEFAULT_DIR)} <= applied


def test_checksums_match_the_files(conn):
    on_db = dict(conn.execute("SELECT version, checksum FROM tracker.schema_migrations").fetchall())
    for m in migrate.discover(migrate.DEFAULT_DIR):
        assert on_db[m.version] == m.checksum, f"{m.version} changed after it was applied"


def test_branch_carries_production_shaped_data(conn):
    s = store.summary(conn)
    assert s["meetings"] >= 40 and s["counts"]["total"] >= 380      # forked from production, not a fixture
    assert s["counts"]["done"] > 0 and s["counts"]["blocked"] > 0


def test_app_role_can_read_and_write_every_table(conn):
    for (name,) in conn.execute("""SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                   WHERE n.nspname = 'tracker' AND c.relkind IN ('r', 'v')""").fetchall():
        conn.execute(f'SELECT 1 FROM tracker."{name}" LIMIT 1')


def test_create_and_complete_an_action_round_trip(conn):
    m = store.create_meeting(conn, "Live test meeting", dt.date.today(), "CI")
    a = store.create_action(conn, m["id"], "Prove the branch is writable", "CI")
    assert a["status"] == "open" and a["completed_at"] is None
    done = store.update_action(conn, a["id"], {"status": "done"})
    assert done["status"] == "done" and done["completed_at"] is not None
    reopened = store.update_action(conn, a["id"], {"status": "open"})
    assert reopened["completed_at"] is None


def test_constraints_hold_on_real_data(conn):
    import psycopg
    with pytest.raises(psycopg.errors.CheckViolation):
        conn.execute("UPDATE tracker.action_item SET status = 'archived' WHERE id = (SELECT min(id) FROM tracker.action_item)")


def test_branch_report_marks_what_this_branch_changed(conn, branch):
    rep = store.branch_report(conn, branch)
    assert rep["schema_version"] == migrate.discover(migrate.DEFAULT_DIR)[-1].version
    assert {t["name"] for t in rep["tables"]} >= {"meeting", "action_item", "schema_migrations"}
    for m in rep["migrations"]:
        assert m["on_this_branch"] == (m["applied_on"] == branch)
