-- V001: meetings and the action items raised in them.
CREATE TABLE tracker.meeting (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  held_on     date NOT NULL,
  organizer   text NOT NULL CHECK (length(organizer) BETWEEN 1 AND 100),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tracker.action_item (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meeting_id    bigint NOT NULL REFERENCES tracker.meeting (id) ON DELETE CASCADE,
  title         text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  owner         text NOT NULL CHECK (length(owner) BETWEEN 1 AND 100),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'blocked', 'done')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz
);

CREATE INDEX idx_action_item_meeting ON tracker.action_item (meeting_id);
CREATE INDEX idx_action_item_status ON tracker.action_item (status);
