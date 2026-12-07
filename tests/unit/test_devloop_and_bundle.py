"""Offline tests for the delivery scripts and the bundle: schema diff, ids, names, hygiene."""
import re
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import devloop  # noqa: E402


def snap(cols, rels, idx, ver):
    return {"columns": cols, "relations": rels, "indexes": idx, "schema_version": ver}


def test_schema_diff_golden():
    parent = snap({"action_item.id": "bigint", "action_item.owner": "text", "meeting.id": "bigint"},
                  {"action_item": "r", "meeting": "r"}, {"action_item_pkey": "..."}, "V002")
    child = snap({"action_item.id": "bigint", "action_item.owner": "character varying", "meeting.id": "bigint",
                  "action_item.due_date": "date", "v_owner_risk.owner": "text"},
                 {"action_item": "r", "meeting": "r", "v_owner_risk": "v"},
                 {"action_item_pkey": "...", "idx_action_item_owner_due": "..."}, "V004")
    d = devloop.diff(parent, child)
    assert d["added_tables"] == ["v_owner_risk"]
    assert d["added_columns"] == ["action_item.due_date"]           # view columns not double-counted
    assert d["changed_columns"] == ["action_item.owner"]
    assert d["added_indexes"] == ["idx_action_item_owner_due"]
    assert d["removed"] == []
    md = devloop.diff_markdown(d, "production", "pr-12")
    assert "`action_item.due_date`" in md and "(V002)" in md and "(V004)" in md


def test_schema_diff_reports_removals():
    parent = snap({"a.x": "int", "a.y": "int"}, {"a": "r", "b": "r"}, {"i": "..."}, "V001")
    child = snap({"a.x": "int"}, {"a": "r"}, {}, "V002")
    assert devloop.diff(parent, child)["removed"] == ["b", "column a.y", "index i"]


def test_no_changes_markdown():
    s = snap({"a.x": "int"}, {"a": "r"}, {}, "V001")
    assert "no schema changes" in devloop.diff_markdown(devloop.diff(s, s), "p", "c")


@pytest.mark.parametrize("raw,want", [
    ("feature/Risk-Board", "feature-risk-board"),
    ("feat-" + "x" * 40, "feat-" + "x" * 20),
    ("123-hotfix", "b-123-hotfix"),
    ("a__b//c", "a-b-c"),
])
def test_sanitize(raw, want):
    got = devloop.sanitize(raw)
    assert got == want and devloop.ID_RE.match(got) and len(got) <= 25


def test_preview_ids_fit_app_and_branch_limits():
    longest = "f" + "x" * 24
    assert devloop.ID_RE.match(longest)
    app = devloop.preview_vars(longest, "primary")["app_name"]
    assert len(app) <= 30 and re.fullmatch(r"[a-z0-9-]+", app)      # Databricks app names
    assert not devloop.ID_RE.match("pr")                              # Lakebase ids need >= 3 chars


def test_bundle_defines_both_targets_and_one_app():
    cfg = yaml.safe_load((ROOT / "databricks.yml").read_text())
    assert set(cfg["targets"]) == {"prod", "preview"}
    prod = cfg["targets"]["prod"]["resources"]
    assert prod["postgres_projects"]["tracker_db"]["lifecycle"]["prevent_destroy"] is True
    assert prod["postgres_branches"]["production"]["is_protected"] is True
    assert "postgres_projects" not in (cfg["targets"]["preview"].get("resources") or {})   # previews never own the project
    app = yaml.safe_load((ROOT / "resources/tracker.app.yml").read_text())["resources"]["apps"]["tracker"]
    env = {e["name"] for e in app["config"]["env"]}
    assert {"LAKEBASE_PROJECT", "LAKEBASE_BRANCH", "LAKEBASE_ENDPOINT", "APP_ENVIRONMENT", "GIT_SHA"} <= env
    assert all(e.get("value") not in ("", None) for e in app["config"]["env"])    # Apps rejects empty values
    assert app["resources"][0]["postgres"]["permission"] == "CAN_CONNECT_AND_CREATE"


def test_workflows_parse_and_use_the_same_entry_point():
    for wf in ("pr.yml", "merge.yml", "cleanup.yml"):
        text = (ROOT / ".github/workflows" / wf).read_text()
        yaml.safe_load(text)
        assert "scripts/devloop.py" in text
        assert "DATABRICKS_TOKEN" not in text                            # OAuth only, never a PAT


def test_no_personal_identifiers_in_shipped_code():
    tracked = subprocess.run(["git", "ls-files", "app", "db", "scripts", "resources", ".github", "databricks.yml",
                              "frontend/src"], cwd=ROOT, text=True, capture_output=True).stdout.split()
    hits = [f for f in tracked if (ROOT / f).is_file() and re.search(r"suryasai|@databricks\.com",
                                                                       (ROOT / f).read_text(errors="ignore"))]
    assert hits == []


def test_app_folder_has_one_obvious_entry_point():
    # Databricks Apps infers the start command on an app's very first deployment; with an
    # app/__init__.py present it ran `python __init__.py` and the deployment crashed.
    assert not (ROOT / "app" / "__init__.py").exists()
    assert (ROOT / "app" / "app.py").exists()


def test_app_env_never_depends_on_values_that_are_empty_in_ci():
    # PR checkouts are detached: ${bundle.git.branch} resolves to "" there, and Databricks Apps
    # rejects an env var with an empty value ("Must specify ... value or valueFrom"). Found on the
    # first GitHub Actions run of the preview job.
    app = yaml.safe_load((ROOT / "resources/tracker.app.yml").read_text())["resources"]["apps"]["tracker"]
    assert not [e for e in app["config"]["env"] if "bundle.git.branch" in str(e.get("value"))]
    assert devloop.preview_vars("pr-9", "primary")["git_ref"]
    assert devloop.prod_vars()["git_ref"]
