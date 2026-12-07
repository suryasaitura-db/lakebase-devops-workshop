"""API contract with no database: reads degrade to labeled synthetic data (never 500), writes fail
loudly, the SPA catch-all never swallows /api/*, and outage classification is precise."""
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "app"))  # app/ is a flat folder on Databricks Apps, not a package
for k in ("LAKEBASE_ENDPOINT", "LAKEBASE_PROJECT", "LAKEBASE_BRANCH", "PGHOST"):
    os.environ.pop(k, None)
os.environ.setdefault("DATABRICKS_HOST", "https://example.cloud.databricks.com")

from fastapi.testclient import TestClient  # noqa: E402

import app as appmod  # noqa: E402
from db import is_outage  # noqa: E402

client = TestClient(appmod.app)
READS = ["/api/meta", "/api/summary", "/api/meetings", "/api/actions", "/api/actions?status=open",
         "/api/branch", "/api/releases"]


@pytest.mark.parametrize("path", READS)
def test_reads_never_500_and_say_they_are_synthetic(path):
    r = client.get(path)
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "synthetic"
    assert body["source_reason"]


def test_health_reports_db_down_without_failing():
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["db"] == "down"


def test_meta_shape_drives_the_ui():
    m = client.get("/api/meta").json()
    assert m["environment"] in ("production", "preview", "local")
    assert m["capabilities"] == {"risk_board": False}
    assert set(m["lakebase"]) == {"project", "branch", "endpoint", "database"}


def test_synthetic_filters_still_apply():
    items = client.get("/api/actions?status=done").json()["items"]
    assert items and all(a["status"] == "done" for a in items)


@pytest.mark.parametrize("method,path,body", [
    ("post", "/api/meetings", {"title": "t", "held_on": "2026-12-07", "organizer": "o"}),
    ("post", "/api/actions", {"meeting_id": 1, "title": "t", "owner": "o"}),
    ("patch", "/api/actions/1", {"status": "done"}),
])
def test_writes_fail_loudly_when_the_store_is_down(method, path, body):
    r = getattr(client, method)(path, json=body)
    assert r.status_code == 503
    assert "nothing was saved" in r.json()["detail"]


@pytest.mark.parametrize("method,path,body", [
    ("post", "/api/meetings", {"title": "", "held_on": "2026-12-07", "organizer": "o"}),
    ("post", "/api/meetings", {"title": "t", "held_on": "not-a-date", "organizer": "o"}),
    ("post", "/api/actions", {"meeting_id": "x", "title": "t", "owner": "o"}),
    ("patch", "/api/actions/1", {"status": "archived"}),
])
def test_invalid_writes_are_rejected_before_the_database(method, path, body):
    assert getattr(client, method)(path, json=body).status_code == 422


def test_unknown_api_path_is_404_not_the_spa():
    assert client.get("/api/nope").status_code == 404


def test_spa_catch_all_serves_index_or_explains():
    r = client.get("/meetings")
    assert r.status_code in (200, 503)
    if r.status_code == 200:
        assert "<div id=\"root\"" in r.text or "<!doctype html" in r.text.lower()


def test_path_traversal_is_not_served():
    r = client.get("/..%2F..%2Fapp.py")
    assert "import" not in r.text


def test_outage_classification():
    import psycopg

    class E(psycopg.OperationalError):
        pass

    plain = psycopg.OperationalError("connection refused")
    assert is_outage(plain)
    timeout = psycopg.errors.QueryCanceled("canceling statement due to statement timeout")
    assert not is_outage(timeout)                       # 57014: a slow query is not an outage
    assert not is_outage(psycopg.errors.DeadlockDetected("deadlock"))
    assert not is_outage(psycopg.errors.UndefinedColumn("no such column"))
    assert is_outage(psycopg.errors.AdminShutdown("terminating connection"))   # 57P01: failover
    assert not is_outage(ValueError("x"))
