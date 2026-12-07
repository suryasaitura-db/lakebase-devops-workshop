"""Labeled synthetic data, served only when Lakebase is unreachable (never mixed with real rows).

Every response built from here carries source="synthetic" and the reason, and the UI shows an
amber "Synthetic" pill, so nobody mistakes it for the database."""
from __future__ import annotations

import datetime as dt
import random

_TODAY = dt.date.today()
_rng = random.Random(7)
_OWNERS = ["Priya Shah", "Dana Lee", "Marcus Okafor", "Elena Rossi"]
MEETINGS = [{"id": i + 1, "title": t, "held_on": (_TODAY - dt.timedelta(days=d)).isoformat(),
             "organizer": _OWNERS[i % 4], "created_at": f"{(_TODAY - dt.timedelta(days=d)).isoformat()}T14:00:00+00:00",
             "action_count": 0, "open_count": 0}
            for i, (t, d) in enumerate([("Weekly supply review #9", 2), ("Release readiness #4", 6),
                                        ("Platform architecture sync #5", 13)])]
ACTIONS = []
for i in range(12):
    m = MEETINGS[i % 3]
    status = ["open", "in_progress", "blocked", "done"][i % 4]
    ts = f"{m['held_on']}T15:{i:02d}:00+00:00"
    ACTIONS.append({"id": i + 1, "meeting_id": m["id"], "meeting_title": m["title"],
                    "title": ["Send revised forecast", "Draft migration plan", "Review rollback procedure",
                              "Confirm capacity estimate"][i % 4],
                    "owner": _OWNERS[i % 4], "status": status, "created_at": ts, "updated_at": ts,
                    "completed_at": ts if status == "done" else None})
for m in MEETINGS:
    m["action_count"] = sum(a["meeting_id"] == m["id"] for a in ACTIONS)
    m["open_count"] = sum(a["meeting_id"] == m["id"] and a["status"] != "done" for a in ACTIONS)


def summary() -> dict:
    counts = {s: sum(a["status"] == s for a in ACTIONS) for s in ("open", "in_progress", "blocked", "done")}
    counts["total"] = len(ACTIONS)
    by_owner = [{"owner": o, **{s: sum(a["owner"] == o and a["status"] == s for a in ACTIONS)
                                for s in ("open", "in_progress", "blocked", "done")}} for o in _OWNERS]
    return {"counts": counts, "by_owner": by_owner, "meetings": len(MEETINGS)}


def actions(status=None, owner=None, meeting_id=None, q=None, limit=200) -> dict:
    items = [a for a in ACTIONS if (not status or a["status"] == status) and (not owner or a["owner"] == owner)
             and (not meeting_id or a["meeting_id"] == meeting_id) and (not q or q.lower() in a["title"].lower())]
    return {"items": items[:limit], "owners": sorted(_OWNERS)}
