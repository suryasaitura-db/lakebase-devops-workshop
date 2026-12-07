-- migrate:no-transaction
-- Lab "break it": stop copy-paste duplicates by making an action's title unique within its meeting.
-- Passes on an empty container. Fails on a branch of production, because production already holds
-- three case-variant duplicate pairs ("Send revised forecast" / "send revised forecast").
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_action_title_per_meeting
  ON tracker.action_item (meeting_id, lower(title));
