-- bootstrap.sql: roles, schema and the migrations ledger. Idempotent; migrate.py runs it before
-- every migration run, so a fresh project, a fresh branch and a re-run all converge.
--
-- Ownership model (why it exists): every Databricks App gets its own service principal, so a
-- preview app on branch pr-12 is a DIFFERENT Postgres identity from the production app. If the
-- production app's SP owned the tables, a preview app forked from production could not read
-- them. Instead:
--   tracker_owner  NOLOGIN  owns the schema and every object; migrations run as SET ROLE tracker_owner
--   tracker_rw     NOLOGIN  read/write on every table and sequence (default privileges)
-- Migrator identities (you, a CI service principal) are members of tracker_owner; every app SP is
-- granted tracker_rw on the branch it is bound to. Roles and grants are copied into each child
-- branch at fork time, so a branch only needs one GRANT for its own preview app.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tracker_owner') THEN
    CREATE ROLE tracker_owner NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tracker_rw') THEN
    CREATE ROLE tracker_rw NOLOGIN;
  END IF;
  -- PostgreSQL 16+: the creator of a role gets an implicit membership WITH ADMIN but SET FALSE,
  -- so "is a member" is already true while SET ROLE is still refused. Check the SET option.
  IF NOT pg_has_role(current_user, 'tracker_owner', 'SET') THEN
    EXECUTE format('GRANT tracker_owner TO %I WITH INHERIT TRUE, SET TRUE', current_user);
  END IF;
  -- migrators may also act as the app (SET ROLE tracker_rw) to run the live tests under the
  -- app's exact grants rather than as the owner
  IF NOT pg_has_role(current_user, 'tracker_rw', 'SET') THEN
    EXECUTE format('GRANT tracker_rw TO %I WITH INHERIT FALSE, SET TRUE', current_user);
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS tracker AUTHORIZATION tracker_owner;

SET ROLE tracker_owner;

CREATE TABLE IF NOT EXISTS tracker.schema_migrations (
  version       text PRIMARY KEY,
  description   text NOT NULL,
  checksum      text NOT NULL,
  applied_at    timestamptz NOT NULL DEFAULT now(),
  applied_by    text NOT NULL DEFAULT session_user,   -- the real identity, not tracker_owner
  applied_on    text,                                 -- branch id the migration ran on
  execution_ms  integer
);

GRANT USAGE ON SCHEMA tracker TO tracker_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA tracker GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO tracker_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA tracker GRANT USAGE, SELECT ON SEQUENCES TO tracker_rw;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA tracker TO tracker_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA tracker TO tracker_rw;

RESET ROLE;
