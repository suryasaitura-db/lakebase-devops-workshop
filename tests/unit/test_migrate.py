"""Offline tests for db/migrate.py: discovery, statement splitting and the lint gate."""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "db"))
import migrate  # noqa: E402


def mig(tmp_path, name, sql):
    p = tmp_path / name
    p.write_text(sql)
    return migrate.Migration(name[:4], "x", p, sql)


def test_repo_migrations_are_well_formed_and_ordered():
    ms = migrate.discover(migrate.DEFAULT_DIR)
    assert [m.version for m in ms][:2] == ["V001", "V002"]
    assert [int(m.version[1:]) for m in ms] == sorted(int(m.version[1:]) for m in ms)
    for m in ms:
        assert m.transactional or "CONCURRENTLY" in m.sql.upper(), f"{m.path.name} is no-transaction without a reason"


def test_bad_file_name_is_rejected(tmp_path):
    (tmp_path / "001_add_thing.sql").write_text("SELECT 1;")
    with pytest.raises(SystemExit):
        migrate.discover(tmp_path)


def test_duplicate_versions_are_rejected(tmp_path):
    (tmp_path / "V001__a.sql").write_text("SELECT 1;")
    (tmp_path / "V001__b.sql").write_text("SELECT 2;")
    with pytest.raises(SystemExit):
        migrate.discover(tmp_path)


def test_numeric_not_lexical_ordering(tmp_path):
    for v in ("V002__b.sql", "V010__c.sql", "V001__a.sql"):
        (tmp_path / v).write_text("SELECT 1;")
    assert [m.version for m in migrate.discover(tmp_path)] == ["V001", "V002", "V010"]


def test_split_respects_dollar_quotes_strings_and_comments():
    sql = """CREATE TABLE t (a int);
DO $$ BEGIN PERFORM 1; END $$;
-- a comment; with a semicolon
SELECT 'a;b';
/* block ; comment */ SELECT 2"""
    assert migrate.split_statements(sql) == [
        "CREATE TABLE t (a int)", "DO $$ BEGIN PERFORM 1; END $$",
        "-- a comment; with a semicolon\nSELECT 'a;b'", "/* block ; comment */ SELECT 2"]


def test_no_transaction_marker(tmp_path):
    m = mig(tmp_path, "V009__idx.sql", "-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY i ON t (a);")
    assert not m.transactional
    assert mig(tmp_path, "V008__x.sql", "SELECT 1;").transactional


@pytest.mark.parametrize("sql,rule", [
    ("CREATE INDEX idx_a ON tracker.action_item (owner);", "require-concurrent-index"),
    ("ALTER TABLE tracker.action_item ADD COLUMN priority text NOT NULL;", "adding-required-field"),
    ("ALTER TABLE tracker.action_item ALTER COLUMN owner TYPE varchar(50);", "changing-column-type"),
    ("ALTER TABLE tracker.action_item RENAME COLUMN owner TO assignee;", "renaming-column"),
    ("ALTER TABLE tracker.action_item DROP COLUMN owner;", "dropping-column"),
])
def test_lint_flags_risky_ddl(tmp_path, sql, rule):
    assert rule in {f["rule"] for f in migrate.lint(mig(tmp_path, "V009__x.sql", sql))}


@pytest.mark.parametrize("sql", [
    "CREATE TABLE tracker.t (id int); CREATE INDEX t_id ON tracker.t (id);",          # same-file table
    "ALTER TABLE tracker.action_item ADD COLUMN priority text NOT NULL DEFAULT 'medium';",
    "-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY IF NOT EXISTS i ON tracker.action_item (owner);",
])
def test_lint_allows_safe_ddl(tmp_path, sql):
    assert migrate.lint(mig(tmp_path, "V009__x.sql", sql)) == []


def test_repo_migrations_pass_the_lint_gate():
    findings = [f for m in migrate.discover(migrate.DEFAULT_DIR) for f in migrate.lint(m)]
    assert findings == []


def test_checksum_changes_when_file_changes(tmp_path):
    a = mig(tmp_path, "V001__a.sql", "SELECT 1;")
    b = mig(tmp_path, "V001__a.sql", "SELECT 2;")
    assert a.checksum != b.checksum and len(a.checksum) == 16


def test_lint_refuses_unknown_paths_instead_of_passing(tmp_path):
    # found while building the feature: a mis-split file list linted nothing and reported "0 findings"
    with pytest.raises(SystemExit):
        migrate.main(["lint", str(tmp_path / "V099__does_not_exist.sql")])
