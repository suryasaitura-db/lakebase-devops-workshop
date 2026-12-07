"""Lakebase connection for the app: OAuth credential refresh, a small pool, and a breaker.

Where the settings come from:
  * On Databricks Apps the `postgres` app resource injects PGHOST, PGPORT, PGDATABASE, PGUSER
    (the app service principal's client id) and PGSSLMODE; the bundle sets LAKEBASE_ENDPOINT
    (value_from the same resource), LAKEBASE_PROJECT and LAKEBASE_BRANCH. The SDK picks up the
    injected service-principal credentials, so no profile or secret is configured anywhere.
  * Locally, set LAKEBASE_PROJECT + LAKEBASE_BRANCH (and DATABRICKS_CONFIG_PROFILE); the host and
    user are resolved through the API, exactly like CI does.

The password is a 1-hour OAuth token minted with generate_database_credential and cached for
45 minutes. Pool connections are recycled after 50 minutes (max_lifetime), so no connection
outlives the token it was opened with by much, and every new connection gets a fresh token.
"""
from __future__ import annotations

import logging
import os
import threading
import time
from contextlib import contextmanager

log = logging.getLogger("tracker.db")

TOKEN_TTL_S = 45 * 60
BREAKER_S = 15  # after a failed connect, serve the fallback for this long instead of retrying


class StoreDown(Exception):
    """The database is unreachable; reads fall back, writes answer 503."""


def is_outage(exc: Exception) -> bool:
    """Connection-level failures only. A statement timeout, a deadlock or a missing column are
    OperationalError/ProgrammingError subclasses with a SQLSTATE, and none of them is an outage."""
    if exc.__class__.__name__ in ("PoolTimeout", "PoolClosed"):
        return True
    import psycopg
    if not isinstance(exc, psycopg.OperationalError):
        return False
    state = getattr(exc, "sqlstate", None)
    return state is None or state.startswith("08") or state.startswith("57P")


class Lakebase:
    def __init__(self) -> None:
        self.project = os.environ.get("LAKEBASE_PROJECT", "")
        self.branch = os.environ.get("LAKEBASE_BRANCH", "")
        self.endpoint = os.environ.get("LAKEBASE_ENDPOINT", "")
        self.database = os.environ.get("PGDATABASE", "databricks_postgres")
        self._host = ""
        self._user = os.environ.get("PGUSER", "")
        self._token: str | None = None
        self._token_at = 0.0
        self._pool = None
        self._lock = threading.Lock()
        self._down_until = 0.0
        self.last_error: str | None = None
        self._w = None

    # ---------------------------------------------------------------- identity / endpoint
    @property
    def w(self):
        if self._w is None:
            from databricks.sdk import WorkspaceClient
            self._w = WorkspaceClient()
        return self._w

    @property
    def configured(self) -> bool:
        return bool(self.endpoint or (self.project and self.branch))

    def _resolve(self) -> None:
        if not self.endpoint:
            parent = f"projects/{self.project}/branches/{self.branch}"
            eps = list(self.w.postgres.list_endpoints(parent=parent))
            rw = next(e for e in eps if e.status.endpoint_type.value == "ENDPOINT_TYPE_READ_WRITE")
            self.endpoint = rw.name
        if not self._host:
            try:  # the live host; PGHOST (injected at deploy) goes stale if the branch is re-forked
                self._host = self.w.postgres.get_endpoint(name=self.endpoint).status.hosts.host
            except Exception as exc:
                log.info("endpoint lookup failed (%s); using PGHOST", str(exc)[:120])
                self._host = os.environ.get("PGHOST", "")
        if not self._user:
            self._user = os.environ.get("DATABRICKS_CLIENT_ID") or self.w.current_user.me().user_name
        if not self.branch and "/branches/" in self.endpoint:
            self.branch = self.endpoint.split("/branches/")[1].split("/")[0]
        if not self.project and self.endpoint.startswith("projects/"):
            self.project = self.endpoint.split("/")[1]

    def token(self) -> str:
        now = time.time()
        if self._token and now - self._token_at < TOKEN_TTL_S:
            return self._token
        cred = self.w.postgres.generate_database_credential(endpoint=self.endpoint)
        self._token, self._token_at = cred.token, now
        return self._token

    # ---------------------------------------------------------------- pool
    def _open_pool(self):
        import psycopg
        from psycopg_pool import ConnectionPool

        self._resolve()
        store = self

        class OAuthConnection(psycopg.Connection):
            @classmethod
            def connect(cls, conninfo: str = "", **kwargs):
                kwargs["password"] = store.token()
                return super().connect(conninfo, **kwargs)

        conninfo = (f"host={self._host} port={os.environ.get('PGPORT', '5432')} dbname={self.database} "
                    f"user={self._user} sslmode={os.environ.get('PGSSLMODE', 'require')} "
                    f"application_name=action-tracker connect_timeout=10 keepalives=1 keepalives_idle=30")
        pool = ConnectionPool(conninfo, connection_class=OAuthConnection, min_size=1, max_size=5,
                              max_lifetime=3000, max_idle=300, timeout=10, check=ConnectionPool.check_connection,
                              kwargs={"autocommit": True}, open=False, name="lakebase")
        pool.open(wait=True, timeout=30)
        return pool

    @contextmanager
    def conn(self):
        if not self.configured:
            raise StoreDown("Lakebase is not configured (LAKEBASE_ENDPOINT or LAKEBASE_PROJECT + LAKEBASE_BRANCH)")
        if time.time() < self._down_until:
            raise StoreDown(self.last_error or "Lakebase unavailable")
        with self._lock:
            if self._pool is None:
                try:
                    self._pool = self._open_pool()
                except Exception as exc:  # network, auth, compute waking up...
                    self._trip(exc)
        try:
            with self._pool.connection() as c:
                yield c
        except StoreDown:
            raise
        except Exception as exc:
            if is_outage(exc):
                self._trip(exc)
            raise

    def _trip(self, exc: Exception):
        # Drop the pool and the resolved host: a branch that was deleted and re-forked under a
        # running app keeps its name but gets a new endpoint host.
        pool, self._pool, self._host = self._pool, None, ""
        if pool is not None:
            try:
                pool.close(timeout=1)
            except Exception:
                pass
        self.last_error = f"{type(exc).__name__}: {str(exc).strip()[:300]}"
        self._down_until = time.time() + BREAKER_S
        log.warning("Lakebase unavailable, serving fallback for %ss: %s", BREAKER_S, self.last_error)
        raise StoreDown(self.last_error) from exc

    def describe(self) -> dict:
        return {"project": self.project or None, "branch": self.branch or None,
                "endpoint": self.endpoint or None, "database": self.database}


lakebase = Lakebase()
