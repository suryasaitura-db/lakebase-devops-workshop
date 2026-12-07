#!/usr/bin/env python3
"""devloop.py - the whole Lakebase + Databricks Apps delivery loop as one script.

Every delivery mode calls these same subcommands, so the pipeline is code and the runner is
interchangeable: a developer's terminal, an AI agent (Claude Code), GitHub Actions on hosted
runners, or the same workflow YAML replayed by tools/run_workflow_locally.py.

  Inner loop (developer / agent)
    branch-up    --name feat-risk-board            paired Lakebase branch for a git branch; writes .env
    branch-down  --name feat-risk-board
  Outer loop (pull request)
    preview-up   --id pr-12 [--pr 12]              fork -> migrate -> diff -> bundle deploy -> grant -> start -> smoke
    preview-down --id pr-12                        bundle destroy + delete the branch
  Release (merge to main)
    promote                                        rollback point -> replay migrations -> deploy prod -> smoke -> release log
  One-time and helpers
    bootstrap                                      project + production app + schema + seed (first deploy)
    diff         --branch pr-12 [--against production]
    smoke        --app lbdw-pr-12 --branch pr-12 [--expect risk_board]
    status | sweep

Auth: Databricks unified auth (DATABRICKS_CONFIG_PROFILE locally; DATABRICKS_HOST + client id/secret
or GitHub OIDC in CI). The bundle CLI is $DATABRICKS_CLI, else .tools/databricks, else `databricks`.
Every step is timed; --summary FILE appends a markdown report (e.g. $GITHUB_STEP_SUMMARY).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "db"))
sys.path.insert(0, str(ROOT / "scripts"))

import migrate  # noqa: E402
from lakebase_branch import Lakebase, parse_ttl, summary as branch_summary  # noqa: E402

PROJECT = os.environ.get("LAKEBASE_PROJECT", "lbdw-action-tracker")
PROD_APP = os.environ.get("PROD_APP_NAME", "lbdw-action-tracker")
APP_PREFIX = os.environ.get("PREVIEW_APP_PREFIX", "lbdw")
ID_RE = re.compile(r"^[a-z][a-z0-9-]{2,24}$")

TIMINGS: list[tuple[str, float, str]] = []


def log(msg: str) -> None:
    print(f"[devloop {dt.datetime.now(dt.timezone.utc):%H:%M:%SZ}] {msg}", file=sys.stderr, flush=True)


class step:
    """with step("name"): ... records wall-clock time for the summary."""

    def __init__(self, name: str):
        self.name = name

    def __enter__(self):
        self.t0 = time.monotonic()
        log(f"▶ {self.name}")
        return self

    def __exit__(self, et, ev, tb):
        secs = time.monotonic() - self.t0
        TIMINGS.append((self.name, secs, "ok" if et is None else "FAILED"))
        log(f"{'✓' if et is None else '✗'} {self.name} ({secs:.1f}s)")
        return False


def cli() -> str:
    if os.environ.get("DATABRICKS_CLI"):
        return os.environ["DATABRICKS_CLI"]
    local = ROOT / ".tools" / "databricks"
    return str(local) if local.exists() else (shutil.which("databricks") or "databricks")


def run(cmd: list[str], timeout: int = 900, check: bool = True) -> subprocess.CompletedProcess:
    log("$ " + " ".join(cmd))
    p = subprocess.run(cmd, cwd=ROOT, text=True, capture_output=True, timeout=timeout)
    out = (p.stdout + p.stderr).strip()
    if out:
        print(out, file=sys.stderr)
    if check and p.returncode != 0:
        raise SystemExit(f"command failed ({p.returncode}): {' '.join(cmd[:4])} ...")
    return p


def bundle(verb: str, target: str, variables: dict[str, str], extra: list[str] | None = None, timeout: int = 900):
    cmd = [cli(), "bundle", *verb.split(), "-t", target]
    for k, v in variables.items():
        cmd += ["--var", f"{k}={v}"]
    return run(cmd + (extra or []), timeout=timeout)


def wsclient():
    from databricks.sdk import WorkspaceClient
    return WorkspaceClient()


_PARAMS: dict[str, tuple[float, dict]] = {}


def connect(branch: str):
    """Connection to a branch as the caller. Endpoint host + 1-hour credential are cached for 30 min
    per branch (a recreated branch gets a new host, so callers invalidate with forget())."""
    import psycopg
    at, params = _PARAMS.get(branch, (0.0, None))
    if params is None or time.monotonic() - at > 1800:
        params = migrate.sdk_params(PROJECT, branch, "databricks_postgres")
        _PARAMS[branch] = (time.monotonic(), params)
    return psycopg.connect(**params, autocommit=True, connect_timeout=30, application_name="devloop")


def forget(branch: str) -> None:
    _PARAMS.pop(branch, None)


def rw_endpoint_id(w, branch: str) -> str:
    eps = list(w.postgres.list_endpoints(parent=f"projects/{PROJECT}/branches/{branch}"))
    rw = next(e for e in eps if e.status.endpoint_type.value == "ENDPOINT_TYPE_READ_WRITE")
    return rw.name.rsplit("/", 1)[-1]


# ---------------------------------------------------------------- schema snapshot / diff
def snapshot(conn) -> dict:
    cols = {f"{t}.{c}": typ for t, c, typ in conn.execute(
        "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'tracker'")}
    rels = {n: k for n, k in conn.execute("""SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n
            ON n.oid = c.relnamespace WHERE n.nspname = 'tracker' AND c.relkind IN ('r','v','m','p')""")}
    idx = {n: d for n, d in conn.execute("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'tracker'")}
    ver = conn.execute("SELECT max(version) FROM tracker.schema_migrations").fetchone()[0]
    return {"columns": cols, "relations": rels, "indexes": idx, "schema_version": ver}


def diff(parent: dict, child: dict) -> dict:
    added_tables = sorted(set(child["relations"]) - set(parent["relations"]))
    return {
        "added_tables": added_tables,
        "added_columns": sorted(c for c in set(child["columns"]) - set(parent["columns"])
                                if c.split(".")[0] not in added_tables),
        "changed_columns": sorted(c for c in set(child["columns"]) & set(parent["columns"])
                                  if child["columns"][c] != parent["columns"][c]),
        "added_indexes": sorted(set(child["indexes"]) - set(parent["indexes"])),
        "removed": sorted((set(parent["relations"]) - set(child["relations"]))
                          | {f"column {c}" for c in set(parent["columns"]) - set(child["columns"])}
                          | {f"index {i}" for i in set(parent["indexes"]) - set(child["indexes"])}),
        "parent_schema_version": parent["schema_version"],
        "schema_version": child["schema_version"],
    }


def diff_markdown(d: dict, parent: str, branch: str) -> str:
    lines = [f"**Schema diff** `{parent}` ({d['parent_schema_version']}) → `{branch}` ({d['schema_version']})", ""]
    rows = [("added table/view", x) for x in d["added_tables"]] + [("added column", x) for x in d["added_columns"]] \
        + [("changed column type", x) for x in d["changed_columns"]] + [("added index", x) for x in d["added_indexes"]] \
        + [("REMOVED", x) for x in d["removed"]]
    if not rows:
        return "\n".join(lines + ["_(no schema changes)_"])
    lines += ["| change | object |", "| :-- | :-- |"] + [f"| {k} | `{v}` |" for k, v in rows]
    return "\n".join(lines)


# ---------------------------------------------------------------- app helpers
def grant_app(w, branch: str, app_name: str, timeout_s: int = 180) -> str:
    """The app's postgres resource creates the service principal's OAuth role on the bound branch
    (dbrx-apps-<client id>); wait for it, then grant the read/write group role."""
    sp = w.apps.get(app_name).service_principal_client_id
    deadline = time.monotonic() + timeout_s
    created = False
    with connect(branch) as c:
        while not c.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (sp,)).fetchone():
            if not created and time.monotonic() > deadline - timeout_s + 10:
                # Not (yet) created by the app binding -- e.g. the branch was re-forked under a
                # running app. Register the service principal as an OAuth identity role ourselves.
                from databricks.sdk.service.postgres import Role, RoleRoleSpec, RoleIdentityType, RoleAuthMethod
                log(f"role {sp} missing on {branch}; registering it (LAKEBASE_OAUTH_V1)")
                w.postgres.create_role(parent=f"projects/{PROJECT}/branches/{branch}", role_id=f"dbrx-apps-{sp}",
                                       role=Role(spec=RoleRoleSpec(postgres_role=sp,
                                                                   identity_type=RoleIdentityType.SERVICE_PRINCIPAL,
                                                                   auth_method=RoleAuthMethod.LAKEBASE_OAUTH_V1)))
                created = True
            if time.monotonic() > deadline:
                raise SystemExit(f"role for app {app_name} ({sp}) never appeared on {branch}")
            time.sleep(5)
        c.execute(f'GRANT tracker_rw TO "{sp}"')
    log(f"granted tracker_rw to {app_name}'s service principal {sp} on {branch}")
    return sp


def wait_app(w, app_name: str, timeout_s: int = 900):
    deadline = time.monotonic() + timeout_s
    while True:
        a = w.apps.get(app_name)
        state = a.app_status.state.value if a.app_status and a.app_status.state else None
        active = a.active_deployment.status.state.value if a.active_deployment and a.active_deployment.status else None
        pending = a.pending_deployment is not None and a.pending_deployment.status is not None and \
            a.pending_deployment.status.state.value == "IN_PROGRESS"
        if state == "RUNNING" and active == "SUCCEEDED" and not pending:
            return a
        if time.monotonic() > deadline:
            raise SystemExit(f"{app_name} not RUNNING after {timeout_s}s (app={state}, deployment={active})")
        time.sleep(10)


def start_app(w, target: str, variables: dict, app_name: str):
    """bundle run deploys the source and starts the app; poll for the real end state because the
    CLI's own wait can time out (or redeploy) while the deployment still succeeds."""
    bundle("run tracker", target, variables, timeout=1200)
    return wait_app(w, app_name)


def http_json(w, url: str, timeout: int = 30) -> tuple[int, dict]:
    headers = w.config.authenticate()
    req = urllib.request.Request(url, headers={**headers, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, {"error": e.read()[:300].decode(errors="replace")}


def smoke(w, app_name: str, branch: str, expect: list[str] | None = None, attempts: int = 12) -> dict:
    url = w.apps.get(app_name).url
    last = None
    for i in range(attempts):  # the first requests after a deploy can still hit a cold process
        code, meta = http_json(w, f"{url}/api/meta")
        last = (code, meta)
        if code == 200 and meta.get("source") == "lakebase":
            break
        time.sleep(10)
    code, meta = last
    problems = []
    if code != 200:
        problems.append(f"/api/meta answered {code}")
    if meta.get("source") != "lakebase":
        problems.append(f"source={meta.get('source')} ({meta.get('source_reason')})")
    if (meta.get("lakebase") or {}).get("branch") != branch:
        problems.append(f"bound to branch {(meta.get('lakebase') or {}).get('branch')}, expected {branch}")
    for cap in expect or []:
        if not (meta.get("capabilities") or {}).get(cap):
            problems.append(f"capability {cap} missing")
    for path in ("/api/summary", "/api/actions?limit=5", "/api/branch", "/api/releases", "/"):
        c, body = http_json(w, url + path) if path != "/" else (_status(w, url), {})
        if c != 200:
            problems.append(f"{path} answered {c}")
        elif isinstance(body, dict) and body.get("source") == "synthetic":
            problems.append(f"{path} served synthetic data: {body.get('source_reason')}")
    result = {"app": app_name, "url": url, "branch": branch, "ok": not problems, "problems": problems,
              "capabilities": meta.get("capabilities"), "git_sha": meta.get("git_sha")}
    log(f"smoke {'PASSED' if not problems else 'FAILED'}: {url} {problems or ''}")
    return result


def _status(w, url: str) -> int:
    req = urllib.request.Request(url + "/", headers=w.config.authenticate())
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def stamp(branch: str, **fields):
    cols = ["branch_id", *fields]
    with connect(branch) as c:
        c.execute("SET ROLE tracker_owner")
        c.execute(f"""INSERT INTO tracker.branch_info ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})
                      ON CONFLICT (branch_id) DO UPDATE SET {', '.join(f'{k} = EXCLUDED.{k}' for k in fields)},
                      deployed_by = session_user, deployed_at = now()""",
                  [branch, *[json.dumps(v) if isinstance(v, dict) else v for v in fields.values()]])


def git(*args: str) -> str:
    p = subprocess.run(["git", *args], cwd=ROOT, text=True, capture_output=True)
    return p.stdout.strip()


def prod_vars() -> dict:
    """Bundle variables for the prod target. Env overrides let a shared workspace host one copy
    per attendee (LAKEBASE_PROJECT=lbdw-ana PROD_APP_NAME=lbdw-ana PREVIEW_APP_PREFIX=lbdw-ana)."""
    return {"lakebase_project": PROJECT, "app_name": PROD_APP, "git_repo_url": os.environ.get("GIT_REPO_URL", "none"),
            "git_ref": git_ref()}


def git_ref() -> str:
    """The ref being deployed. CI checks out a detached merge ref, where `git rev-parse --abbrev-ref`
    says HEAD and the bundle's ${bundle.git.branch} is empty -- and Apps rejects an empty env value."""
    ref = os.environ.get("GIT_REF") or git("rev-parse", "--abbrev-ref", "HEAD")
    return ref if ref and ref != "HEAD" else "detached"


def preview_vars(pid: str, endpoint_id: str) -> dict:
    return {"lakebase_project": PROJECT, "preview_id": pid, "lakebase_branch": pid, "lakebase_endpoint": endpoint_id,
            "app_name": f"{APP_PREFIX}-{pid}", "app_environment": "preview", "git_ref": git_ref(),
            "git_repo_url": os.environ.get("GIT_REPO_URL", "none")}


def write_summary(path: str | None, title: str, body: str):
    lines = [f"### {title}", "", body, "", "| step | seconds | result |", "| :-- | --: | :-- |"]
    lines += [f"| {n} | {s:.1f} | {r} |" for n, s, r in TIMINGS]
    text = "\n".join(lines) + "\n"
    if path:
        with open(path, "a") as fh:
            fh.write(text)
    return text


# ---------------------------------------------------------------- commands
def cmd_bootstrap(a):
    w = wsclient()
    with step("bundle deploy -t prod (project + production app)"):
        bundle("deploy", "prod", prod_vars())
    with step("migrate production"):
        if migrate.main(["--project", PROJECT, "--branch", "production", "apply"]):
            raise SystemExit("migrations failed on production")
    with step("seed production (only if empty)"):
        import seed
        seed.main(["--project", PROJECT, "--branch", "production"])
    with step("grant the production app's service principal"):
        grant_app(w, "production", PROD_APP)
    with step("stamp production provenance"):
        stamp("production", parent=None, git_sha=git("rev-parse", "HEAD"), git_ref=git("rev-parse", "--abbrev-ref", "HEAD"))
    with step("start production app"):
        start_app(w, "prod", prod_vars(), PROD_APP)
    with step("smoke test production"):
        res = smoke(w, PROD_APP, "production")
    print(json.dumps(res, indent=2))
    write_summary(a.summary, "Bootstrap", f"Production app: {res['url']}")
    return 0 if res["ok"] else 1


def cmd_branch_up(a):
    """Inner loop: a Lakebase branch paired with the current git branch, credentials in .env."""
    lb = Lakebase(PROJECT)
    name = a.name or sanitize("feat-" + git("rev-parse", "--abbrev-ref", "HEAD").split("/")[-1])
    with step(f"create paired branch {name} from {a.parent}"):
        b = lb.create(name, a.parent, parse_ttl(a.ttl), None, False, a.recreate, 900)
    env = lb.env(name, "databricks_postgres", False, 3600)
    out = ROOT / ".env"
    old = os.umask(0o077)
    try:
        out.write_text("".join(f"{k}={v}\n" for k, v in {**env, "LAKEBASE_PROJECT": PROJECT, "LAKEBASE_BRANCH": name}.items()))
    finally:
        os.umask(old)
    log(f"wrote {out} (mode 600): PG* for {name}, token valid 1 h; run `set -a; . ./.env; set +a`")
    print(json.dumps(branch_summary(b), indent=2))
    return 0


def cmd_branch_down(a):
    Lakebase(PROJECT).delete(a.name, purge=False, missing_ok=True, timeout_s=300)
    return 0


def cmd_preview_up(a):
    pid = a.id
    if not ID_RE.match(pid):
        raise SystemExit(f"--id {pid!r}: 3-25 chars of [a-z0-9-] starting with a letter (app names max 30)")
    w, lb = wsclient(), Lakebase(PROJECT)
    with step("lint migrations"):
        findings = [f for m in migrate.discover(migrate.DEFAULT_DIR) for f in migrate.lint(m)]
        for f in findings:
            log(f"lint {f['file']}: {f['rule']}: {f['why']}")
        if findings and not a.allow_lint:
            raise SystemExit(f"{len(findings)} lint finding(s); fix them or pass --allow-lint")
    with step(f"fork {pid} from {a.parent} (copy-on-write, ttl {a.ttl})"):
        b = lb.create(pid, a.parent, parse_ttl(a.ttl), None, False, a.recreate, 900)
        forget(pid)
    with step(f"apply migrations on {pid}"):
        if migrate.main(["--project", PROJECT, "--branch", pid, "apply"]):
            raise SystemExit(f"migrations failed on {pid}: the change dies on the branch, {a.parent} is untouched")
    with step("schema diff vs parent"):
        with connect(a.parent) as cp, connect(pid) as cc:
            d = diff(snapshot(cp), snapshot(cc))
        md = diff_markdown(d, a.parent, pid)
    variables = preview_vars(pid, rw_endpoint_id(w, pid))
    with step("bundle deploy -t preview"):
        bundle("deploy", "preview", variables)
    app_name = variables["app_name"]
    with step("grant the preview app's service principal on its branch"):
        grant_app(w, pid, app_name)
    s = branch_summary(b)
    url = w.apps.get(app_name).url
    with step("stamp provenance on the branch"):
        stamp(pid, parent=a.parent, forked_at=s["source_branch_time"], expire_time=s["expire_time"],
              git_sha=git("rev-parse", "HEAD"), git_ref=os.environ.get("GIT_REF") or git("rev-parse", "--abbrev-ref", "HEAD"),
              pr_number=a.pr, preview_url=url, schema_diff=d)
    with step("start preview app"):
        start_app(w, "preview", variables, app_name)
    with step("smoke test preview"):
        res = smoke(w, app_name, pid, a.expect)
    body = (f"Preview **{app_name}**: {url}\n\nLakebase branch `{pid}` forked from `{a.parent}` at "
            f"{s['source_branch_time']}, expires {s['expire_time']}.\n\n{md}\n\n"
            f"Smoke test: {'passed' if res['ok'] else 'FAILED: ' + '; '.join(res['problems'])}")
    text = write_summary(a.summary, f"Preview {pid}", body)
    if a.comment:
        Path(a.comment).write_text(text)
    print(json.dumps({**res, "schema_diff": d, "branch": s}, indent=2))
    return 0 if res["ok"] else 1


def cmd_preview_down(a):
    w, lb = wsclient(), Lakebase(PROJECT)
    variables = preview_vars(a.id, "primary")
    with step(f"bundle destroy -t preview ({variables['app_name']})"):
        try:
            w.apps.get(variables["app_name"])
            bundle("destroy", "preview", variables, ["--auto-approve"])
        except Exception as exc:
            if "does not exist" in str(exc) or exc.__class__.__name__ == "NotFound":
                log(f"app {variables['app_name']} not found; nothing to destroy")
            else:
                raise
    with step(f"delete branch {a.id}"):
        lb.delete(a.id, purge=False, missing_ok=True, timeout_s=300)
    write_summary(a.summary, f"Preview {a.id} removed", "")
    return 0


def cmd_promote(a):
    """Release: the migrations that passed on the PR branch are replayed on production, then the
    same app code is deployed. Additive migrations first, code second (expand/contract), so the
    running production app keeps working while the schema moves under it."""
    w, lb = wsclient(), Lakebase(PROJECT)
    sha = git("rev-parse", "HEAD")
    with step("lint migrations"):
        findings = [f for m in migrate.discover(migrate.DEFAULT_DIR) for f in migrate.lint(m)]
        if findings and not a.allow_lint:
            raise SystemExit(f"{len(findings)} lint finding(s); refusing to promote")
    with connect("production") as c:
        before = snapshot(c)
    current = int((before["schema_version"] or "V000")[1:])
    pending = [m.version for m in migrate.discover(migrate.DEFAULT_DIR) if int(m.version[1:]) > current]
    rollback = None
    if pending:
        rollback = f"pre-release-{sha[:7]}"
        with step(f"rollback point: branch {rollback} from production (ttl {a.rollback_ttl})"):
            lb.create(rollback, "production", parse_ttl(a.rollback_ttl), None, False, True, 900)
        with step(f"replay migrations {', '.join(pending)} on production"):
            if migrate.main(["--project", PROJECT, "--branch", "production", "apply"]):
                raise SystemExit(f"migration replay failed on production; rollback point {rollback} holds the "
                                 f"pre-release state (see docs/WORKSHOP_LAB.md, 'Undo a release')")
    else:
        log("no pending migrations; code-only release")
    with step("bundle deploy -t prod"):
        bundle("deploy", "prod", prod_vars())
    with step("grant the production app's service principal"):
        grant_app(w, "production", PROD_APP)
    with step("start production app"):
        start_app(w, "prod", prod_vars(), PROD_APP)
    with connect("production") as c:
        after = snapshot(c)
        c.execute("SET ROLE tracker_owner")
        c.execute("""INSERT INTO tracker.release_log (git_sha, schema_version, migrations, rollback_branch, notes)
                     VALUES (%s, %s, %s, %s, %s)""",
                  (sha, after["schema_version"], pending, rollback, a.notes or git("log", "-1", "--format=%s")))
    stamp("production", parent=None, git_sha=sha, git_ref=git("rev-parse", "--abbrev-ref", "HEAD"))
    with step("smoke test production"):
        res = smoke(w, PROD_APP, "production", a.expect)
    md = diff_markdown(diff(before, after), "production (before)", "production (after)")
    write_summary(a.summary, f"Release {sha[:7]}", f"Production: {res['url']}\n\n{md}")
    print(json.dumps({**res, "migrations": pending, "rollback_branch": rollback}, indent=2))
    return 0 if res["ok"] else 1


def cmd_diff(a):
    with connect(a.against) as cp, connect(a.branch) as cc:
        d = diff(snapshot(cp), snapshot(cc))
    print(diff_markdown(d, a.against, a.branch) if not a.json else json.dumps(d, indent=2))
    return 0


def cmd_smoke(a):
    res = smoke(wsclient(), a.app, a.branch, a.expect)
    print(json.dumps(res, indent=2))
    return 0 if res["ok"] else 1


def cmd_status(a):
    w = wsclient()
    for b in w.postgres.list_branches(parent=f"projects/{PROJECT}"):
        s = b.status
        exp = s.expire_time.ToJsonString() if s and s.expire_time else "no expiry"
        print(f"branch {b.branch_id:28} {s.current_state.value if s and s.current_state else '?':8} "
              f"parent={(s.source_branch or '-').rsplit('/', 1)[-1]:12} expires={exp}")
    for app in w.apps.list():
        if app.name == PROD_APP or app.name.startswith(f"{APP_PREFIX}-"):
            st = (app.compute_status.state.value if app.compute_status and app.compute_status.state else "?")
            print(f"app    {app.name:28} {st:10} {app.url}")
    return 0


def cmd_sweep(a):
    keep = {k.strip() for k in a.keep.split(",") if k.strip()}
    doomed = Lakebase(PROJECT).sweep(a.prefix, a.older_than_hours, keep, False, a.dry_run)
    print(json.dumps({"dry_run": a.dry_run, "branches": doomed}))
    return 0


def sanitize(s: str) -> str:
    s = re.sub(r"[^a-z0-9-]+", "-", s.lower()).strip("-")
    s = re.sub(r"-+", "-", s)[:25].rstrip("-")
    return s if s[:1].isalpha() else f"b-{s}"[:25]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--summary", default=os.environ.get("DEVLOOP_SUMMARY"), help="append a markdown report here")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("bootstrap")
    p = sub.add_parser("branch-up")
    p.add_argument("--name")
    p.add_argument("--parent", default="production")
    p.add_argument("--ttl", default="8h")
    p.add_argument("--recreate", action="store_true")
    p = sub.add_parser("branch-down")
    p.add_argument("--name", required=True)

    p = sub.add_parser("preview-up")
    p.add_argument("--id", required=True, help="pr-<n> or feat-<slug> (also the branch id and app suffix)")
    p.add_argument("--pr", type=int)
    p.add_argument("--parent", default="production")
    p.add_argument("--ttl", default="4h")
    p.add_argument("--recreate", action="store_true", help="fresh fork even if the branch exists (CI: every push)")
    p.add_argument("--expect", action="append", default=[], help="capability the smoke test must see")
    p.add_argument("--allow-lint", action="store_true")
    p.add_argument("--comment", help="also write the markdown report to this file (PR comment body)")
    p = sub.add_parser("preview-down")
    p.add_argument("--id", required=True)

    p = sub.add_parser("promote")
    p.add_argument("--rollback-ttl", default="24h")
    p.add_argument("--expect", action="append", default=[])
    p.add_argument("--notes")
    p.add_argument("--allow-lint", action="store_true")

    p = sub.add_parser("diff")
    p.add_argument("--branch", required=True)
    p.add_argument("--against", default="production")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("smoke")
    p.add_argument("--app", required=True)
    p.add_argument("--branch", required=True)
    p.add_argument("--expect", action="append", default=[])
    sub.add_parser("status")
    p = sub.add_parser("sweep")
    p.add_argument("--prefix", default="pr-")
    p.add_argument("--older-than-hours", type=float, default=6)
    p.add_argument("--keep", default="")
    p.add_argument("--dry-run", action="store_true")

    a = ap.parse_args(argv)
    return globals()[f"cmd_{a.cmd.replace('-', '_')}"](a)


if __name__ == "__main__":
    sys.exit(main())
