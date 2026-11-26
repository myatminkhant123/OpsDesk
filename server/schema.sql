CREATE TABLE IF NOT EXISTS teams (
  id text PRIMARY KEY,
  name text NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('engineer', 'lead')),
  UNIQUE (team_id, id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  member_id text NOT NULL REFERENCES members(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents (
  id integer GENERATED ALWAYS AS IDENTITY (START WITH 1041) PRIMARY KEY,
  source text NOT NULL,
  event_id text NOT NULL,
  title text NOT NULL,
  detail text NOT NULL,
  service text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('P1','P2','P3','P4')),
  team_id text NOT NULL REFERENCES teams(id),
  assignee_id text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  escalated_at timestamptz,
  FOREIGN KEY (team_id, assignee_id) REFERENCES members(team_id, id),
  UNIQUE (source, event_id)
);
CREATE INDEX IF NOT EXISTS incidents_team_created ON incidents (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS incidents_due ON incidents (due_at) WHERE escalated_at IS NULL;
CREATE TABLE IF NOT EXISTS audit_events (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_id integer NOT NULL REFERENCES incidents(id),
  actor text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_incident ON audit_events (incident_id, id);
CREATE TABLE IF NOT EXISTS notifications (
  incident_id integer PRIMARY KEY REFERENCES incidents(id),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_pending ON notifications (next_attempt_at) WHERE delivered_at IS NULL;
