"""Action Tracker: FastAPI backend + the built React frontend (monolith Databricks App).

Reads never fail: if Lakebase is unreachable they answer from labeled synthetic data
(source="synthetic"). Writes fail loudly: 400 invalid, 404 unknown id, 503 store down.
"""
from __future__ import annotations

import concurrent.futures
import datetime as dt
import logging
import os
import time
from pathlib import Path
from typing import Callable, Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

# app/ is a flat folder (Databricks Apps runs `python app.py` from it); keep it free of __init__.py,
# because the platform infers the start command on a brand-new app's first deployment.
import store
import synthetic
from db import StoreDown, lakebase

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("tracker")

APP_VERSION = "1.0.0"
STATIC = Path(__file__).parent / "static"
app = FastAPI(title="Action Tracker", version=APP_VERSION)


def env(name: str, default: str = "") -> str:
    v = os.environ.get(name, default)
    return "" if v == "none" else v  # Apps rejects empty env values, so the bundle passes "none"


ENVIRONMENT = env("APP_ENVIRONMENT", "local")          # production | preview | local
PREVIEW_ID = env("PREVIEW_ID") or None


# ---------------------------------------------------------------- fallback choke point
def read(fn: Callable, fallback: Callable):
    """Run a read against Lakebase; on any failure answer with labeled synthetic data."""
    try:
        with lakebase.conn() as c:
            return {"source": "lakebase", **fn(c)}
    except Exception as exc:  # reads must never 500
        reason = str(exc) if isinstance(exc, StoreDown) else f"{type(exc).__name__}: {str(exc).strip()[:200]}"
        log.warning("read fell back to synthetic: %s", reason)
        return {"source": "synthetic", "source_reason": reason, **fallback()}


def write(fn: Callable):
    try:
        with lakebase.conn() as c:
            return fn(c)
    except StoreDown as exc:
        raise HTTPException(503, f"Lakebase is unavailable, nothing was saved: {exc}")
    except HTTPException:
        raise
    except Exception as exc:
        import psycopg
        if isinstance(exc, (psycopg.errors.DataError, psycopg.errors.CheckViolation)):
            raise HTTPException(400, str(exc).strip().splitlines()[0])
        if isinstance(exc, psycopg.errors.IntegrityError):
            raise HTTPException(409, str(exc).strip().splitlines()[0])
        log.exception("write failed")
        raise HTTPException(500, f"{type(exc).__name__}: {str(exc).strip()[:200]}")


# ---------------------------------------------------------------- models
Status = Literal["open", "in_progress", "blocked", "done"]


class MeetingIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    held_on: dt.date
    organizer: str = Field(min_length=1, max_length=100)


class ActionIn(BaseModel):
    meeting_id: int
    title: str = Field(min_length=1, max_length=300)
    owner: str = Field(min_length=1, max_length=100)


class ActionPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    owner: str | None = Field(default=None, min_length=1, max_length=100)
    status: Status | None = None


# ---------------------------------------------------------------- endpoints
@app.get("/api/health")
def health():
    try:
        with lakebase.conn() as c:
            c.execute("SELECT 1")
        return {"ok": True, "db": "up"}
    except Exception as exc:
        return {"ok": True, "db": "down", "reason": str(exc)[:200]}


@app.get("/api/meta")
def meta():
    body = read(lambda c: {"capabilities": store.capabilities(c)}, lambda: {"capabilities": {"risk_board": False}})
    return {"app": "action-tracker", "version": APP_VERSION, "git_sha": env("GIT_SHA", "unknown")[:7] or "unknown",
            "git_ref": env("GIT_REF") or None, "environment": ENVIRONMENT, "preview_id": PREVIEW_ID,
            "lakebase": lakebase.describe(), "workspace_host": _host(), **body}


@app.get("/api/summary")
def summary():
    return read(store.summary, synthetic.summary)


@app.get("/api/meetings")
def meetings():
    return read(lambda c: {"items": store.list_meetings(c)}, lambda: {"items": synthetic.MEETINGS})


@app.post("/api/meetings", status_code=201)
def create_meeting(body: MeetingIn):
    return {"item": write(lambda c: store.create_meeting(c, body.title.strip(), body.held_on, body.organizer.strip()))}


@app.get("/api/actions")
def actions(status: Status | None = None, owner: str | None = None, meeting_id: int | None = None,
            q: str | None = None, limit: int = Query(200, ge=1, le=1000)):
    return read(lambda c: store.list_actions(c, status, owner, meeting_id, q, limit),
                lambda: synthetic.actions(status, owner, meeting_id, q, limit))


@app.post("/api/actions", status_code=201)
def create_action(body: ActionIn):
    item = write(lambda c: store.create_action(c, body.meeting_id, body.title.strip(), body.owner.strip()))
    if item is None:
        raise HTTPException(404, f"meeting {body.meeting_id} does not exist")
    return {"item": item}


@app.patch("/api/actions/{action_id}")
def patch_action(action_id: int, body: ActionPatch):
    item = write(lambda c: store.update_action(c, action_id, body.model_dump(exclude_none=True)))
    if item is None:
        raise HTTPException(404, f"action {action_id} does not exist")
    return {"item": item}


_branch_cache: dict = {"at": 0.0, "value": None}


def _control_plane_branch() -> dict | None:
    """Branch metadata from the Lakebase API (cached 60 s, 5 s deadline). The app's service
    principal may not be allowed to read the project; then the pipeline's stamp is used."""
    if time.time() - _branch_cache["at"] < 60:
        return _branch_cache["value"]
    value = None
    try:
        name = f"projects/{lakebase.project}/branches/{lakebase.branch}"
        with concurrent.futures.ThreadPoolExecutor(1) as ex:
            b = ex.submit(lakebase.w.postgres.get_branch, name=name).result(timeout=5)
        s = b.status
        ts = lambda t: t.ToJsonString() if t is not None else None  # noqa: E731
        value = {"name": b.name, "branch_id": lakebase.branch,
                 "parent": s.source_branch.rsplit("/", 1)[-1] if s and s.source_branch else None,
                 "forked_at": ts(s.source_branch_time) if s else None, "create_time": ts(b.create_time),
                 "expire_time": ts(s.expire_time) if s else None, "is_protected": bool(s and s.is_protected),
                 "is_default": bool(s and s.default), "state": s.current_state.value if s and s.current_state else None,
                 "lookup": "api"}
    except Exception as exc:
        log.info("branch lookup through the API failed (using the stamp): %s", str(exc)[:200])
    _branch_cache.update(at=time.time(), value=value)
    return value


@app.get("/api/branch")
def branch():
    def real(c):
        rep = store.branch_report(c, lakebase.branch)
        stamp = rep.pop("stamp") or {}
        b = _control_plane_branch() or {
            "name": f"projects/{lakebase.project}/branches/{lakebase.branch}", "branch_id": lakebase.branch,
            "parent": stamp.get("parent"), "forked_at": stamp.get("forked_at"), "create_time": None,
            "expire_time": stamp.get("expire_time"), "is_protected": None, "is_default": lakebase.branch == "production",
            "state": None, "lookup": "stamp" if stamp else "unavailable"}
        if not b.get("parent"):  # the root branch: everything was applied here, nothing is "new on this branch"
            for m in rep["migrations"]:
                m["on_this_branch"] = False
        prov = {k: stamp.get(k) for k in ("git_sha", "git_ref", "pr_number", "deployed_by", "deployed_at", "preview_url")}
        return {"branch": b, "provenance": prov if stamp else None, **rep}

    def fake():
        return {"branch": {"name": None, "branch_id": lakebase.branch or None, "parent": None, "forked_at": None,
                           "create_time": None, "expire_time": None, "is_protected": None, "is_default": None,
                           "state": None, "lookup": "unavailable"},
                "provenance": None, "server": None, "schema_version": None, "migrations": [],
                "schema_diff": None, "tables": []}
    return read(real, fake)


@app.get("/api/risk")
def risk(limit: int = Query(25, ge=1, le=200)):
    """Risk board (V003+). Read-only; hides itself on branches without the schema."""
    return read(lambda c: store.risk(c, limit),
                lambda: {"available": False, "owners": [], "overdue": [], "totals": {}})


@app.get("/api/releases")
def releases():
    return read(lambda c: {"items": store.releases(c)}, lambda: {"items": []})


def _host() -> str:
    h = env("DATABRICKS_HOST")
    if not h:
        try:
            h = lakebase.w.config.host or ""
        except Exception:
            h = ""
    return h if not h or h.startswith("http") else f"https://{h}"


@app.get("/api/links")
def links():
    host, items = _host(), []
    p, b = lakebase.project, lakebase.branch
    if host and p:
        items.append({"group": "Lakebase", "label": f"Project {p}", "url": f"{host}/lakebase/projects/{p}"})
        if b:
            items.append({"group": "Lakebase", "label": f"Branch {b} (this app's database)",
                          "url": f"{host}/lakebase/projects/{p}?branch={b}"})
    name = env("DATABRICKS_APP_NAME")
    if host and name:
        items.append({"group": "App", "label": f"This app ({name})", "url": f"{host}/apps/{name}"})
    repo, sha = env("GIT_REPO_URL"), env("GIT_SHA")
    if repo.startswith("http") and sha:
        items.append({"group": "Delivery", "label": f"Commit {sha[:7]}", "url": f"{repo.rstrip('/')}/commit/{sha}"})
    return {"items": items, "note": "Links open in a new tab and use your own permissions."}


# ---------------------------------------------------------------- frontend (keep last)
if (STATIC / "assets").exists():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    if full_path.startswith("api/"):
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    candidate = STATIC / full_path
    if full_path and candidate.is_file() and STATIC in candidate.resolve().parents:
        return FileResponse(candidate)
    index = STATIC / "index.html"
    if index.exists():
        return FileResponse(index)
    return JSONResponse({"detail": "frontend not built: run `cd frontend && npm run build`"}, status_code=503)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("DATABRICKS_APP_PORT", "8000")))
