"""Live fixtures: a connection to a REAL Lakebase branch.

  TEST_BRANCH=pr-12 pytest -m live tests/live      # CI: the PR's own branch (already migrated)
  pytest -m live tests/live                         # with PG* in the environment (e.g. from .env)

Tests write freely: the branch is a disposable copy-on-write fork of production, so there is no
cleanup code and no fixture data to maintain -- the data is production's.
"""
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "app"))
sys.path.insert(0, str(ROOT / "db"))
sys.path.insert(0, str(ROOT / "scripts"))


@pytest.fixture(scope="session")
def branch() -> str:
    b = os.environ.get("TEST_BRANCH") or os.environ.get("LAKEBASE_BRANCH")
    if not b and not os.environ.get("PGHOST"):
        pytest.skip("set TEST_BRANCH (or PG* + LAKEBASE_BRANCH) to run live tests")
    if b in ("production", "main"):
        pytest.exit("refusing to run write tests against production", returncode=3)
    return b


@pytest.fixture(scope="session")
def conn(branch):
    import psycopg
    if os.environ.get("PGHOST"):
        c = psycopg.connect(autocommit=True)
    else:
        import devloop
        c = devloop.connect(branch)
    # run as the app would: through the read/write group role, never as the owner
    c.execute("SET ROLE tracker_rw")
    yield c
    c.close()
