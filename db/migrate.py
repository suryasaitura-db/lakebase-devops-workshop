#!/usr/bin/env python3
"""migrate.py - a small, dependency-light Postgres migration runner for Lakebase branches.

Plain SQL files in db/migrations named V<NNN>__<description>.sql are applied in order and
recorded in tracker.schema_migrations (version, checksum, who, on which branch, how long).

  * Each file runs in ONE transaction, together with its ledger row, so a failing migration
    leaves nothing behind. A file whose first lines contain `-- migrate:no-transaction` runs
    statement by statement in autocommit instead (needed for CREATE INDEX CONCURRENTLY).
  * db/bootstrap.sql (roles, schema, ledger) runs first on every invocation; it is idempotent.
  * An advisory lock serialises concurrent runners on the same branch.
  * A version that is already applied but whose file changed fails the run (edit-after-apply).
  * Migrations run as SET ROLE tracker_owner, so every object has one owner no matter which
    identity (you, a CI service principal, a Databricks job) applied it.

Connection, either:
  - libpq environment (PGHOST, PGUSER, PGPASSWORD, PGDATABASE, PGSSLMODE), e.g. from
    `eval "$(python scripts/lakebase_branch.py env --branch pr-12)"`; or
  - --project/--branch: resolve the branch's read-write endpoint and mint a 1-hour OAuth
    credential with the Databricks SDK (works in a Databricks job with no extra setup).

Examples
  python db/migrate.py --project lbdw-action-tracker --branch pr-12 status
  python db/migrate.py --project lbdw-action-tracker --branch pr-12 apply
  python db/migrate.py apply --target V003 --dry-run          # uses PG* env
  python db/migrate.py lint db/migrations/V003__due_date_and_priority.sql
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path

try:
    HERE = Path(__file__).resolve().parent
except NameError:  # some job runtimes execute the file without __file__; pass --dir/--bootstrap there
    HERE = Path.cwd()
DEFAULT_DIR = HERE / "migrations"
BOOTSTRAP = HERE / "bootstrap.sql"
FILE_RE = re.compile(r"^(V\d{3,})__([a-z0-9_]+)\.sql$")
NO_TX = re.compile(r"^\s*--\s*migrate:no-transaction\b", re.M)
LOCK_KEY = 7311  # pg_advisory_lock key for this schema's migrations


def log(msg: str) -> None:
    print(f"[migrate] {msg}", file=sys.stderr, flush=True)


@dataclass
class Migration:
    version: str
    description: str
    path: Path
    sql: str

    @property
    def checksum(self) -> str:
        return hashlib.sha256(self.sql.encode()).hexdigest()[:16]

    @property
    def transactional(self) -> bool:
        return not NO_TX.search("\n".join(self.sql.splitlines()[:5]))


def discover(directory: Path) -> list[Migration]:
    out = []
    for p in sorted(directory.glob("*.sql")):
        m = FILE_RE.match(p.name)
        if not m:
            raise SystemExit(f"bad migration file name {p.name}: use V001__snake_case.sql")
        out.append(Migration(m.group(1), m.group(2).replace("_", " "), p, p.read_text()))
    versions = [m.version for m in out]
    if len(set(versions)) != len(versions):
        raise SystemExit(f"duplicate migration versions in {directory}: {versions}")
    return sorted(out, key=lambda m: int(m.version[1:]))


def split_statements(sql: str) -> list[str]:
    """Split on top-level semicolons, respecting quotes, dollar quotes and comments."""
    stmts, buf, i, n = [], [], 0, len(sql)
    quote = None  # "'", '"', or a $tag$
    while i < n:
        c = sql[i]
        if quote:
            if sql.startswith(quote, i):
                buf.append(quote)
                i += len(quote)
                quote = None
                continue
            buf.append(c)
            i += 1
            continue
        if sql.startswith("--", i):
            j = sql.find("\n", i)
            j = n if j < 0 else j
            buf.append(sql[i:j])
            i = j
            continue
        if sql.startswith("/*", i):
            j = sql.find("*/", i + 2)
            j = n if j < 0 else j + 2
            buf.append(sql[i:j])
            i = j
            continue
        if c in ("'", '"'):
            quote = c
            buf.append(c)
            i += 1
            continue
        if c == "$":
            m = re.match(r"\$[A-Za-z_0-9]*\$", sql[i:])
            if m:
                quote = m.group(0)
                buf.append(quote)
                i += len(quote)
                continue
        if c == ";":
            stmt = "".join(buf).strip()
            if stmt and not all(l.strip().startswith("--") or not l.strip() for l in stmt.splitlines()):
                stmts.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(c)
        i += 1
    tail = "".join(buf).strip()
    if tail and not all(l.strip().startswith("--") or not l.strip() for l in tail.splitlines()):
        stmts.append(tail)
    return stmts


# --------------------------------------------------------------------------- lint
# A tiny, dependency-free subset of what Squawk checks. It runs in milliseconds before any
# branch exists; the branch rehearsal then proves the migration on real data.
LINT_RULES = [
    (re.compile(r"\bCREATE\s+(UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY)", re.I),
     "require-concurrent-index",
     "CREATE INDEX without CONCURRENTLY locks writes on an existing table; use CONCURRENTLY in a "
     "`-- migrate:no-transaction` file (fine for a table created in the same migration)"),
    (re.compile(r"\bADD\s+COLUMN\s+(IF\s+NOT\s+EXISTS\s+)?\w+\s+[\w\s(),]*?\bNOT\s+NULL\b(?![^;]*\bDEFAULT\b)", re.I),
     "adding-required-field", "ADD COLUMN ... NOT NULL without a DEFAULT fails on a table that has rows"),
    (re.compile(r"\bALTER\s+COLUMN\s+\w+\s+(SET\s+DATA\s+)?TYPE\b", re.I),
     "changing-column-type", "ALTER COLUMN TYPE rewrites the table under an ACCESS EXCLUSIVE lock; expand/contract instead"),
    (re.compile(r"\bRENAME\s+COLUMN\b", re.I),
     "renaming-column", "RENAME COLUMN breaks the running app version and synced tables; expand/contract instead"),
    (re.compile(r"\bDROP\s+COLUMN\b", re.I),
     "dropping-column", "DROP COLUMN breaks the running app version; contract only after every reader moved"),
]


def lint(m: Migration) -> list[dict]:
    findings = []
    created = set(re.findall(r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w.]+)", m.sql, re.I))
    for stmt in split_statements(m.sql):
        body = "\n".join(l for l in stmt.splitlines() if not l.strip().startswith("--"))
        for rx, rule, why in LINT_RULES:
            if not rx.search(body):
                continue
            if rule == "require-concurrent-index":
                on = re.search(r"\bON\s+([\w.]+)", body, re.I)
                if on and on.group(1) in created:
                    continue  # indexing a table created in this same migration is safe
            findings.append({"file": m.path.name, "rule": rule, "why": why, "statement": body.strip()[:160]})
    return findings


# --------------------------------------------------------------------------- connection
def sdk_params(project: str, branch: str, database: str) -> dict:
    """Resolve the branch's read-write endpoint and mint a 1-hour credential (Databricks SDK).
    Self-contained on purpose: this file also runs as a serverless job task."""
    from databricks.sdk import WorkspaceClient

    w = WorkspaceClient()
    parent = f"projects/{project}/branches/{branch}"
    rw = next(e for e in w.postgres.list_endpoints(parent=parent)
              if e.status.endpoint_type.value == "ENDPOINT_TYPE_READ_WRITE")
    token = w.postgres.generate_database_credential(endpoint=rw.name).token
    return dict(host=rw.status.hosts.host, port=5432, dbname=database, user=w.current_user.me().user_name,
                password=token, sslmode="require")


def connect(args):
    import psycopg

    if args.project and args.branch:
        params = sdk_params(args.project, args.branch, args.database)
    else:
        if not os.environ.get("PGHOST"):
            raise SystemExit("set PG* (eval \"$(python scripts/lakebase_branch.py env --branch <id>)\") or pass --project/--branch")
        params = {}
    return psycopg.connect(**params, autocommit=True, connect_timeout=30, application_name="tracker-migrate")


def applied(conn) -> dict[str, dict]:
    rows = conn.execute(
        "SELECT version, checksum, applied_at, applied_by, applied_on, execution_ms FROM tracker.schema_migrations"
    ).fetchall()
    return {r[0]: {"checksum": r[1], "applied_at": r[2].isoformat(), "applied_by": r[3],
                   "applied_on": r[4], "execution_ms": r[5]} for r in rows}


def run_bootstrap(conn, path: Path = BOOTSTRAP) -> None:
    for stmt in split_statements(path.read_text()):
        conn.execute(stmt)


def apply(conn, m: Migration, branch_label: str | None) -> int:
    t0 = time.monotonic()
    ledger = ("INSERT INTO tracker.schema_migrations (version, description, checksum, applied_on, execution_ms) "
              "VALUES (%s, %s, %s, %s, %s)")
    if m.transactional:
        with conn.transaction():
            conn.execute("SET LOCAL ROLE tracker_owner")
            conn.execute("SET LOCAL lock_timeout = '10s'")
            conn.execute("SET LOCAL statement_timeout = '15min'")
            conn.execute(m.sql)
            ms = int((time.monotonic() - t0) * 1000)
            conn.execute(ledger, (m.version, m.description, m.checksum, branch_label, ms))
    else:
        conn.execute("SET ROLE tracker_owner")
        try:
            for stmt in split_statements(m.sql):
                conn.execute(stmt)
            ms = int((time.monotonic() - t0) * 1000)
            conn.execute(ledger, (m.version, m.description, m.checksum, branch_label, ms))
        finally:
            conn.execute("RESET ROLE")
    return ms


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", default=os.environ.get("LAKEBASE_PROJECT"))
    ap.add_argument("--branch", help="branch id; with --project the runner connects itself")
    ap.add_argument("--database", default="databricks_postgres")
    ap.add_argument("--dir", type=Path, default=DEFAULT_DIR)
    ap.add_argument("--bootstrap", type=Path, default=BOOTSTRAP, help="roles/schema/ledger SQL run first")
    ap.add_argument("--json", action="store_true", help="machine-readable summary on stdout")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("apply")
    a.add_argument("--target", help="stop after this version, e.g. V003")
    a.add_argument("--dry-run", action="store_true")
    sub.add_parser("status")
    li = sub.add_parser("lint")
    li.add_argument("files", nargs="*", type=Path)
    args = ap.parse_args(argv)

    migrations = discover(args.dir)

    if args.cmd == "lint":
        wanted = {p.resolve() for p in args.files} if args.files else None
        unknown = sorted(str(p) for p in (wanted or set()) - {m.path.resolve() for m in migrations})
        if unknown:  # a typo must not turn the gate green
            raise SystemExit(f"not migration files in {args.dir}: {', '.join(unknown)}")
        findings = [f for m in migrations if wanted is None or m.path.resolve() in wanted for f in lint(m)]
        for f in findings:
            log(f"{f['file']}: {f['rule']}: {f['why']}\n    {f['statement']}")
        print(json.dumps({"findings": findings}, indent=2) if args.json else f"{len(findings)} lint finding(s)")
        return 1 if findings else 0

    branch_label = args.branch or os.environ.get("LAKEBASE_BRANCH")
    with connect(args) as conn:
        log(f"connected as {conn.execute('SELECT session_user').fetchone()[0]} "
            f"to {conn.info.host} ({branch_label or 'branch not given'})")
        run_bootstrap(conn, args.bootstrap)
        conn.execute("SELECT pg_advisory_lock(%s)", (LOCK_KEY,))
        try:
            done = applied(conn)
            for m in migrations:
                if m.version in done and done[m.version]["checksum"] != m.checksum:
                    raise SystemExit(f"{m.version} was applied with checksum {done[m.version]['checksum']} but the "
                                     f"file now hashes to {m.checksum}: never edit an applied migration, add a new one")
            pending = [m for m in migrations if m.version not in done]
            if args.cmd == "apply" and args.target:
                pending = [m for m in pending if int(m.version[1:]) <= int(args.target.lstrip("V"))]
            result = {"branch": branch_label, "applied_before": sorted(done), "pending": [m.version for m in pending],
                      "applied_now": [], "schema_version": max(done, key=lambda v: int(v[1:])) if done else None}
            if args.cmd == "status":
                for m in migrations:
                    state = "applied" if m.version in done else "PENDING"
                    extra = f"on {done[m.version]['applied_on']} by {done[m.version]['applied_by']}" if m.version in done else ""
                    log(f"{m.version:6} {state:8} {m.description} {extra}")
            elif args.dry_run:
                for m in pending:
                    log(f"would apply {m.version} {m.description} ({'transaction' if m.transactional else 'no-transaction'})")
            else:
                for m in pending:
                    log(f"applying {m.version} {m.description} ({'transaction' if m.transactional else 'no-transaction'})")
                    try:
                        ms = apply(conn, m, branch_label)
                    except Exception as exc:  # report the database's own words, then fail the run
                        log(f"FAILED {m.version}: {type(exc).__name__}: {exc}".rstrip())
                        result["failed"] = {"version": m.version, "error": str(exc).strip()}
                        print(json.dumps(result, indent=2) if args.json else "")
                        return 1
                    log(f"applied {m.version} in {ms} ms")
                    result["applied_now"].append({"version": m.version, "ms": ms})
                if result["applied_now"]:
                    result["schema_version"] = result["applied_now"][-1]["version"]
                if not pending:
                    log("nothing to apply; schema is current")
        finally:
            conn.execute("SELECT pg_advisory_unlock(%s)", (LOCK_KEY,))
    if args.json:
        print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    # Exit only on failure: a Databricks Python task reports even SystemExit(0) as a failed run.
    rc = main()
    if rc:
        sys.exit(rc)
