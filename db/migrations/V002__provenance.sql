-- V002: provenance the delivery pipeline writes, so the app can show which branch, commit and
-- release it is running on (the Data Branch tab).

-- One row per branch an app was deployed against. Forked branches inherit their parent's rows;
-- the app reads the row whose branch_id matches the branch it is bound to.
CREATE TABLE tracker.branch_info (
  branch_id    text PRIMARY KEY,
  parent       text,
  forked_at    timestamptz,
  expire_time  timestamptz,
  git_sha      text,
  git_ref      text,
  pr_number    integer,
  preview_url  text,
  deployed_by  text NOT NULL DEFAULT session_user,
  deployed_at  timestamptz NOT NULL DEFAULT now(),
  schema_diff  jsonb
);

-- Every merge to main that reached production ("every merge into a long-running branch is a release").
CREATE TABLE tracker.release_log (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  git_sha          text NOT NULL,
  schema_version   text,
  migrations       text[] NOT NULL DEFAULT '{}',
  released_by      text NOT NULL DEFAULT session_user,
  released_at      timestamptz NOT NULL DEFAULT now(),
  rollback_branch  text,
  notes            text
);
