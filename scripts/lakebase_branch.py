#!/usr/bin/env python3
"""lakebase_branch.py - a small CI helper for Lakebase Autoscaling branches.

Copied unchanged (apart from this note) from the Lakebase branching cookbook, where every
subcommand was tested end to end against a live project on 2026-12-04.

Subcommands
  create  Get-or-create an expiring branch from a parent (idempotent; safe to re-run).
  env     Resolve the branch's read-write endpoint host, mint a 1-hour database credential,
          and print libpq PG* settings (shell exports, dotenv, or straight into $GITHUB_ENV).
  delete  Delete a branch (soft delete by default; --purge for a permanent delete).
  sweep   Delete orphaned branches with a prefix (default ci-pr-) older than N hours.

Auth: Databricks unified auth. In CI set DATABRICKS_HOST, DATABRICKS_CLIENT_ID and
DATABRICKS_CLIENT_SECRET (OAuth M2M service principal with CAN MANAGE on the project).
On a laptop, DATABRICKS_CONFIG_PROFILE works. Never use a PAT.

Examples
  python lakebase_branch.py create --project orders-stg --branch ci-pr-142 --parent staging --ttl 4h
  eval "$(python lakebase_branch.py env --project orders-stg --branch ci-pr-142)"
  python lakebase_branch.py env --project orders-stg --branch ci-pr-142 --format github
  python lakebase_branch.py delete --project orders-stg --branch ci-pr-142 --missing-ok
  python lakebase_branch.py sweep --project orders-stg --prefix ci-pr- --older-than-hours 6

Requires databricks-sdk >= 0.172.0 (the Postgres API types are protobuf Duration/Timestamp).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import time

from databricks.sdk import WorkspaceClient
from databricks.sdk.errors import NotFound
from databricks.sdk.service.postgres import Branch, BranchSpec, Duration

BRANCH_ID_RE = re.compile(r"^[a-z][a-z0-9-]{0,62}$")  # 1-63 chars, starts with a letter
UNITS = {"s": 1, "m": 60, "h": 3600, "d": 86400}
MAX_TTL_S = 30 * 86400 - 3600  # the API rejects >= 30 days; stay an hour under it


def log(msg: str) -> None:
    """Progress goes to stderr so stdout stays machine-readable (JSON or env lines)."""
    print(f"[lakebase_branch {dt.datetime.now(dt.timezone.utc):%H:%M:%SZ}] {msg}", file=sys.stderr, flush=True)


def parse_ttl(value: str) -> int:
    m = re.fullmatch(r"(\d+)([smhd])", value)
    if not m:
        raise SystemExit(f"bad --ttl {value!r}: use e.g. 3600s, 90m, 4h, 7d")
    seconds = int(m.group(1)) * UNITS[m.group(2)]
    if not 0 < seconds <= MAX_TTL_S:
        raise SystemExit(f"--ttl must be between 1s and {MAX_TTL_S}s (just under 30 days)")
    return seconds


def ts(value) -> str | None:
    """protobuf Timestamp -> RFC 3339 string (None-safe)."""
    return value.ToJsonString() if value is not None else None


def summary(b: Branch) -> dict:
    s = b.status
    return {
        "name": b.name,
        "uid": b.uid,
        "state": s.current_state.value if s and s.current_state else None,
        "source_branch": s.source_branch if s else None,
        "source_branch_time": ts(s.source_branch_time) if s else None,
        "source_branch_lsn": s.source_branch_lsn if s else None,
        "expire_time": ts(s.expire_time) if s else None,
        "create_time": ts(b.create_time),
    }


class Lakebase:
    def __init__(self, project: str, w: WorkspaceClient | None = None):
        self.w = w or WorkspaceClient()
        self.project = project if project.startswith("projects/") else f"projects/{project}"

    def branch_name(self, branch_id: str) -> str:
        return f"{self.project}/branches/{branch_id}"

    def get(self, branch_id: str) -> Branch | None:
        try:
            return self.w.postgres.get_branch(name=self.branch_name(branch_id))
        except NotFound:
            return None

    # The SDK's operation.wait() polls with no deadline, and a create operation only finishes
    # when the branch's compute is up. Poll the resources ourselves with a deadline instead.
    def wait_ready(self, branch_id: str, timeout_s: int) -> tuple[Branch, object]:
        deadline = time.monotonic() + timeout_s
        while True:
            b = self.get(branch_id)
            eps = list(self.w.postgres.list_endpoints(parent=self.branch_name(branch_id))) if b else []
            rw = next((e for e in eps if e.status and e.status.endpoint_type
                       and e.status.endpoint_type.value == "ENDPOINT_TYPE_READ_WRITE"), None)
            b_state = b.status.current_state.value if b and b.status and b.status.current_state else None
            e_state = rw.status.current_state.value if rw and rw.status.current_state else None
            # IDLE = suspended (scale-to-zero); a connection wakes it, so it counts as ready.
            if b_state == "READY" and e_state in ("ACTIVE", "IDLE"):
                return b, rw
            if time.monotonic() > deadline:
                raise TimeoutError(f"{self.branch_name(branch_id)} not ready after {timeout_s}s "
                                   f"(branch={b_state}, endpoint={e_state})")
            time.sleep(3)

    def create(self, branch_id: str, parent: str, ttl_s: int | None, source_time: str | None,
               replace_existing: bool, recreate: bool, timeout_s: int) -> Branch:
        if not BRANCH_ID_RE.match(branch_id):
            raise SystemExit(f"invalid branch id {branch_id!r}: 1-63 chars of [a-z0-9-], starting with a letter")
        existing = self.get(branch_id)
        if existing and recreate:
            log(f"{branch_id} exists and --recreate was given: deleting it first")
            self.delete(branch_id, purge=False, missing_ok=True, timeout_s=timeout_s)
            existing = None
        if existing and not replace_existing:
            want = self.branch_name(parent)
            if existing.status.source_branch != want:
                raise SystemExit(f"{branch_id} exists but was branched from {existing.status.source_branch}, "
                                 f"not {want}; delete it or pass --recreate")
            log(f"{branch_id} already exists (uid {existing.uid}); reusing it")
        else:
            spec = BranchSpec(source_branch=self.branch_name(parent))
            if ttl_s:
                spec.ttl = Duration(seconds=ttl_s)
            else:
                spec.no_expiry = True
            if source_time:
                from google.protobuf.timestamp_pb2 import Timestamp
                t = Timestamp()
                t.FromJsonString(source_time)
                spec.source_branch_time = t
            verb = "upserting (replace_existing)" if existing else "creating"
            log(f"{verb} {branch_id} from {parent} ttl={ttl_s or 'none'} source_time={source_time or 'now'}")
            self.w.postgres.create_branch(parent=self.project, branch_id=branch_id,
                                          branch=Branch(spec=spec),
                                          replace_existing=True if replace_existing else None)
        b, ep = self.wait_ready(branch_id, timeout_s)
        log(f"{branch_id} READY; endpoint {ep.name} is {ep.status.current_state.value} at {ep.status.hosts.host}")
        return b

    def env(self, branch_id: str, database: str, pooled: bool, ttl_s: int) -> dict:
        # Resolve at runtime: the host changes whenever a branch is deleted and recreated.
        eps = list(self.w.postgres.list_endpoints(parent=self.branch_name(branch_id)))
        rw = next(e for e in eps if e.status.endpoint_type.value == "ENDPOINT_TYPE_READ_WRITE")
        host = rw.status.hosts.read_write_pooled_host if pooled else rw.status.hosts.host
        cred = self.w.postgres.generate_database_credential(endpoint=rw.name, ttl=Duration(seconds=ttl_s))
        # The Postgres role is the identity's user name: an email for users, the application
        # (client) ID for service principals. current_user.me() returns the right one for both.
        user = self.w.current_user.me().user_name
        return {"PGHOST": host, "PGPORT": "5432", "PGDATABASE": database, "PGUSER": user,
                "PGPASSWORD": cred.token, "PGSSLMODE": "require",
                "LAKEBASE_ENDPOINT": rw.name, "LAKEBASE_TOKEN_EXPIRES": ts(cred.expire_time)}

    def delete(self, branch_id: str, purge: bool, missing_ok: bool, timeout_s: int) -> bool:
        name = self.branch_name(branch_id)
        if self.get(branch_id) is None:
            if missing_ok:
                log(f"{branch_id} not found (already deleted or expired); nothing to do")
                return False
            raise SystemExit(f"{name} not found")
        log(f"deleting {name} purge={purge}")
        self.w.postgres.delete_branch(name=name, purge=True if purge else None)
        deadline = time.monotonic() + timeout_s
        while self.get(branch_id) is not None:  # soft-deleted branches read as NotFound
            if time.monotonic() > deadline:
                raise TimeoutError(f"{name} still present after {timeout_s}s")
            time.sleep(2)
        log(f"deleted {name}")
        return True

    def sweep(self, prefix: str, older_than_h: float, keep: set[str], purge: bool, dry_run: bool) -> list[str]:
        now = dt.datetime.now(dt.timezone.utc)
        branches = list(self.w.postgres.list_branches(parent=self.project))
        parents = {b.status.source_branch for b in branches if b.status and b.status.source_branch}
        doomed = []
        for b in branches:
            bid, s = b.branch_id, b.status
            if not bid.startswith(prefix) or bid in keep:
                continue
            if s.is_protected or s.default or b.name in parents:  # never touch these
                log(f"skip {bid}: protected/default/has children")
                continue
            age_h = (now - b.create_time.ToDatetime(tzinfo=dt.timezone.utc)).total_seconds() / 3600
            if age_h < older_than_h:
                log(f"keep {bid}: {age_h:.2f}h old < {older_than_h}h")
                continue
            doomed.append(bid)
            log(f"{'would delete' if dry_run else 'delete'} {bid}: {age_h:.2f}h old, expires {ts(s.expire_time)}")
            if not dry_run:
                self.delete(bid, purge=purge, missing_ok=True, timeout_s=300)
        return doomed


def emit_env(values: dict, fmt: str) -> None:
    if fmt == "shell":
        for k, v in values.items():
            print(f"export {k}={json.dumps(v)}")
    elif fmt == "dotenv":
        for k, v in values.items():
            print(f"{k}={v}")
    elif fmt == "github":
        # Mask the token in the job log, then append the variables for later steps.
        print(f"::add-mask::{values['PGPASSWORD']}")
        path = os.environ["GITHUB_ENV"]
        with open(path, "a") as fh:
            for k, v in values.items():
                fh.write(f"{k}={v}\n")
        print(f"wrote {', '.join(values)} to $GITHUB_ENV", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", default=os.environ.get("LAKEBASE_PROJECT"), help="project id (or $LAKEBASE_PROJECT)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("create", help="get-or-create an expiring branch")
    c.add_argument("--branch", required=True)
    c.add_argument("--parent", default="production")
    c.add_argument("--ttl", default="4h", help="e.g. 4h, 90m, 7d; 'none' for a permanent branch")
    c.add_argument("--source-time", help="RFC 3339 point in time on the parent (PITR branch)")
    c.add_argument("--replace-existing", action="store_true",
                   help="send replace_existing=true: updates the existing branch's spec (e.g. TTL); does NOT re-fork data")
    c.add_argument("--recreate", action="store_true", help="delete and recreate if it exists (fresh copy of the parent)")
    c.add_argument("--timeout", type=int, default=600)

    e = sub.add_parser("env", help="print PG* connection settings with a fresh 1-hour credential")
    e.add_argument("--branch", required=True)
    e.add_argument("--database", default="databricks_postgres")
    e.add_argument("--pooled", action="store_true", help="use the PgBouncer pooler host")
    e.add_argument("--format", choices=["shell", "dotenv", "github"], default="shell")
    e.add_argument("--token-ttl", default="1h", help="300s to 1h (the API enforces both bounds)")

    d = sub.add_parser("delete", help="delete a branch")
    d.add_argument("--branch", required=True)
    d.add_argument("--purge", action="store_true", help="permanent delete instead of the default soft delete")
    d.add_argument("--missing-ok", action="store_true")
    d.add_argument("--timeout", type=int, default=300)

    s = sub.add_parser("sweep", help="delete orphaned branches by prefix and age")
    s.add_argument("--prefix", default="ci-pr-")
    s.add_argument("--older-than-hours", type=float, default=6.0)
    s.add_argument("--keep", default="", help="comma-separated branch ids to keep (e.g. open PRs)")
    s.add_argument("--purge", action="store_true")
    s.add_argument("--dry-run", action="store_true")

    a = ap.parse_args(argv)
    if not a.project:
        ap.error("--project or $LAKEBASE_PROJECT is required")
    lb = Lakebase(a.project)

    if a.cmd == "create":
        ttl_s = None if a.ttl == "none" else parse_ttl(a.ttl)
        b = lb.create(a.branch, a.parent, ttl_s, a.source_time, a.replace_existing, a.recreate, a.timeout)
        print(json.dumps(summary(b), indent=2))
    elif a.cmd == "env":
        emit_env(lb.env(a.branch, a.database, a.pooled, parse_ttl(a.token_ttl)), a.format)
    elif a.cmd == "delete":
        lb.delete(a.branch, a.purge, a.missing_ok, a.timeout)
    elif a.cmd == "sweep":
        keep = {k.strip() for k in a.keep.split(",") if k.strip()}
        doomed = lb.sweep(a.prefix, a.older_than_hours, keep, a.purge, a.dry_run)
        print(json.dumps({"dry_run": a.dry_run, "deleted" if not a.dry_run else "would_delete": doomed}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
