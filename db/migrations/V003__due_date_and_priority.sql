-- V003 (expand): due dates, priorities and a per-owner risk view for the Risk tab.
-- Additive only: the running v1 app never selects these columns, so this can be replayed on
-- production before the v2 code is deployed (and v2 hides the tab until it sees the columns).

ALTER TABLE tracker.action_item ADD COLUMN due_date date;
ALTER TABLE tracker.action_item ADD COLUMN priority text NOT NULL DEFAULT 'medium';
-- NOT VALID: enforced for every new write at once, without scanning existing rows under the
-- ALTER's lock. V004 validates the existing rows in a separate transaction (Squawk:
-- constraint-missing-not-valid flagged doing both in one transaction, which blocks reads).
ALTER TABLE tracker.action_item
  ADD CONSTRAINT action_item_priority_check CHECK (priority IN ('low', 'medium', 'high', 'critical')) NOT VALID;

-- Backfill from what the data already says. Deterministic, so the PR rehearsal and the production
-- replay produce the same values. (On a large table, batch this by id range instead.)
UPDATE tracker.action_item SET priority = CASE
    WHEN title ILIKE 'escalate%'                          THEN 'critical'
    WHEN status = 'blocked'                               THEN 'high'
    WHEN title ~* '^(review|document|share|schedule) '    THEN 'low'
    ELSE 'medium' END;

UPDATE tracker.action_item a
SET due_date = m.held_on + CASE a.priority WHEN 'critical' THEN 3 WHEN 'high' THEN 7 WHEN 'medium' THEN 14 ELSE 30 END
FROM tracker.meeting m
WHERE m.id = a.meeting_id AND a.due_date IS NULL;

-- One row per owner: what is open, late, due soon or stuck, and a weighted risk score
-- (overdue items weigh by priority; every blocked item adds 3).
CREATE VIEW tracker.v_owner_risk AS
SELECT owner,
       count(*) FILTER (WHERE status <> 'done')                                                AS open,
       count(*) FILTER (WHERE status <> 'done' AND due_date < current_date)                    AS overdue,
       count(*) FILTER (WHERE status <> 'done' AND due_date >= current_date
                                               AND due_date < current_date + 7)                AS due_7d,
       count(*) FILTER (WHERE status = 'blocked')                                              AS blocked,
       coalesce(sum(CASE WHEN status <> 'done' AND due_date < current_date
                         THEN CASE priority WHEN 'critical' THEN 8 WHEN 'high' THEN 4 WHEN 'medium' THEN 2 ELSE 1 END
                    END), 0)
         + 3 * count(*) FILTER (WHERE status = 'blocked')                                      AS risk_score
FROM tracker.action_item
GROUP BY owner;
