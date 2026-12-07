-- migrate:no-transaction
-- V005: index for the Risk tab's "open work by owner and due date" lookups. CONCURRENTLY so the
-- production replay never blocks writes; that needs its own non-transactional file.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_action_item_open_due
  ON tracker.action_item (owner, due_date) WHERE status <> 'done';
