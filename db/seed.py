#!/usr/bin/env python3
"""seed.py - deterministic "production" data for the Action Tracker.

Runs once, on the production branch, at bootstrap. Every branch forked afterwards inherits this
data, which is the point: previews and CI run against production-shaped rows, not fixtures.

The data is generated from a fixed random seed, with dates relative to the day it runs, so the
numbers are reproducible and "overdue" stays meaningful. It deliberately carries the quirks real
meeting notes have:
  * a few action items copy-pasted twice into the same meeting (case differs), which a
    UNIQUE (meeting_id, lower(title)) constraint trips over -- the lab's "break it" exercise;
  * owners with very different loads, some long-blocked items, and stale open work.

  python db/seed.py --project lbdw-action-tracker --branch production         # only if empty
  python db/seed.py --project lbdw-action-tracker --branch production --force # top up anyway
"""
from __future__ import annotations

import argparse
import datetime as dt
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

OWNERS = ["Priya Shah", "Dana Lee", "Marcus Okafor", "Elena Rossi", "Tomás Herrera", "Aiko Tanaka",
          "Sam Whitfield", "Noor Haddad", "Grace Kim", "Leo Brandt"]
LOAD = [9, 7, 6, 5, 5, 4, 3, 3, 2, 1]  # relative share of actions per owner
SERIES = ["Weekly supply review", "Platform architecture sync", "Release readiness", "Customer escalation triage",
          "Quarterly planning", "Data governance council", "Incident postmortem", "Sprint review",
          "Vendor onboarding", "Security review"]
VERBS = ["Send", "Draft", "Review", "Confirm", "Update", "Schedule", "Escalate", "Document", "Validate", "Share"]
OBJECTS = ["revised forecast", "migration plan", "runbook for failover", "capacity estimate", "vendor contract redlines",
           "access review for the finance team", "dashboard of open incidents", "rollback procedure",
           "test plan for the release candidate", "cost report by team", "data retention policy", "on-call rota",
           "API deprecation notice", "schema change proposal", "SLA breach summary", "training session invite"]
DUPLICATES = [("Send revised forecast", "send revised forecast"),
              ("Confirm rollback procedure", "Confirm Rollback Procedure"),
              ("Share cost report by team", "share cost report by team")]


def build(today: dt.date, rng: random.Random):
    meetings, actions = [], []
    for i in range(48):
        held = today - dt.timedelta(days=int(rng.triangular(0, 120, 10)))
        series = SERIES[i % len(SERIES)]
        organizer = rng.choices(OWNERS, weights=LOAD)[0]
        meetings.append((f"{series} #{i // len(SERIES) + 1}", held, organizer))
    meetings.sort(key=lambda m: m[1])
    for mi, (_, held, _) in enumerate(meetings):
        age = (today - held).days
        for _ in range(rng.randint(4, 12)):
            owner = rng.choices(OWNERS, weights=LOAD)[0]
            title = f"{rng.choice(VERBS)} {rng.choice(OBJECTS)}"
            # older items are more likely done; a few stay blocked for a long time
            p_done = min(0.92, 0.15 + age / 110)
            status = rng.choices(["done", "open", "in_progress", "blocked"],
                                 weights=[p_done, (1 - p_done) * 0.55, (1 - p_done) * 0.3, (1 - p_done) * 0.15])[0]
            created = dt.datetime.combine(held, dt.time(15, rng.randint(0, 59)), dt.timezone.utc)
            updated = created + dt.timedelta(days=rng.randint(0, max(age, 0)), hours=rng.randint(0, 8))
            completed = updated if status == "done" else None
            actions.append((mi, title, owner, status, created, updated, completed))
    # copy-paste duplicates in three recent meetings
    for k, (a, b) in enumerate(DUPLICATES):
        mi = len(meetings) - 3 - k * 4
        held = meetings[mi][1]
        created = dt.datetime.combine(held, dt.time(16, 0), dt.timezone.utc)
        owner = OWNERS[k]
        actions.append((mi, a, owner, "open", created, created, None))
        actions.append((mi, b, owner, "open", created + dt.timedelta(minutes=2), created + dt.timedelta(minutes=2), None))
    return meetings, actions


def main(argv=None) -> int:
    import migrate  # noqa: E402  (connection helper)

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project")
    ap.add_argument("--branch")
    ap.add_argument("--database", default="databricks_postgres")
    ap.add_argument("--force", action="store_true", help="seed even if meetings already exist")
    ap.add_argument("--seed", type=int, default=20261207)
    args = ap.parse_args(argv)

    meetings, actions = build(dt.date.today(), random.Random(args.seed))
    with migrate.connect(args) as conn:
        have = conn.execute("SELECT count(*) FROM tracker.meeting").fetchone()[0]
        if have and not args.force:
            print(f"[seed] {have} meetings already present; nothing to do (use --force to add more)")
            return 0
        with conn.transaction():
            conn.execute("SET LOCAL ROLE tracker_owner")
            ids = []
            for title, held, organizer in meetings:
                ids.append(conn.execute(
                    "INSERT INTO tracker.meeting (title, held_on, organizer, created_at) VALUES (%s, %s, %s, %s) RETURNING id",
                    (title, held, organizer, dt.datetime.combine(held, dt.time(14, 0), dt.timezone.utc))).fetchone()[0])
            with conn.cursor() as cur:
                cur.executemany(
                    "INSERT INTO tracker.action_item (meeting_id, title, owner, status, created_at, updated_at, completed_at) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s)",
                    [(ids[mi], t, o, s, c, u, d) for mi, t, o, s, c, u, d in actions])
        print(f"[seed] inserted {len(meetings)} meetings and {len(actions)} action items "
              f"({len(DUPLICATES)} copy-paste duplicate pairs)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
