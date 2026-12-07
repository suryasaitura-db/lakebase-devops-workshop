-- migrate:no-transaction
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_action_title_per_meeting
  ON tracker.action_item (meeting_id, lower(title));
