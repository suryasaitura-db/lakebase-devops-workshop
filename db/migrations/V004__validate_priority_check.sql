-- V004: validate V003's priority CHECK against the existing rows. VALIDATE CONSTRAINT takes only a
-- SHARE UPDATE EXCLUSIVE lock, so reads and writes continue while it scans.
ALTER TABLE tracker.action_item VALIDATE CONSTRAINT action_item_priority_check;
