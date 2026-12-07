-- The fix, decided with the data owner: the later copy of a duplicate is closed as done and renamed
-- so nothing is lost, then V007 adds the constraint. (A first version wrote only "duplicate of #k":
-- triplicates then collided again, and the branch rehearsal caught that too.)
UPDATE tracker.action_item a
SET status = 'done', completed_at = coalesce(a.completed_at, now()), updated_at = now(),
    title = a.title || ' (duplicate #' || a.id || ' of #' || d.keep_id || ')'   -- own id: triplicates stay distinct
FROM (SELECT id, min(id) OVER (PARTITION BY meeting_id, lower(title)) AS keep_id
      FROM tracker.action_item) d
WHERE a.id = d.id AND d.id <> d.keep_id;
