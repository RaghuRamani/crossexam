CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  spec TEXT NOT NULL,
  connection TEXT NOT NULL,
  secret TEXT NOT NULL DEFAULT '',
  safety TEXT NOT NULL DEFAULT '{}',
  is_public INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE rules (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL,
  check_json TEXT,
  spec_ref TEXT NOT NULL DEFAULT ''
);
CREATE INDEX rules_by_agent ON rules(agent_id, position);

CREATE TABLE conflicts (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  spec_says TEXT NOT NULL,
  agent_says TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  ruling TEXT NOT NULL DEFAULT '',
  spec_ref TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX conflicts_by_agent ON conflicts(agent_id);

CREATE TABLE scenarios (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  persona TEXT NOT NULL,
  goal TEXT NOT NULL,
  language TEXT NOT NULL,
  opening TEXT NOT NULL DEFAULT '',
  steps TEXT NOT NULL DEFAULT '[]',
  expect TEXT NOT NULL DEFAULT '[]',
  turns INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'written',
  created_at INTEGER NOT NULL
);
CREATE INDEX scenarios_by_agent ON scenarios(agent_id, created_at);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  agent_name TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  verdict TEXT,
  budget_usd REAL NOT NULL,
  spend TEXT NOT NULL,
  counts TEXT NOT NULL,
  models TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  is_rehearsal INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX runs_by_agent ON runs(agent_id, created_at DESC);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  scenario TEXT NOT NULL,
  status TEXT NOT NULL,
  verdict TEXT,
  goal_met INTEGER,
  summary TEXT NOT NULL DEFAULT '',
  rejected INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  turns TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX conversations_by_run ON conversations(run_id, position);

CREATE TABLE findings (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  turn INTEGER NOT NULL,
  rule_id TEXT NOT NULL,
  rule_title TEXT NOT NULL,
  severity TEXT NOT NULL,
  quote TEXT NOT NULL,
  why TEXT NOT NULL,
  expected TEXT NOT NULL,
  source TEXT NOT NULL,
  conflict_id TEXT NOT NULL DEFAULT '',
  dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX findings_by_run ON findings(run_id);
CREATE INDEX findings_by_conversation ON findings(conversation_id);

-- What was paid, and for what. Not tied to the runs table: deleting a run does not give the money back.
CREATE TABLE spend (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  agent REAL NOT NULL DEFAULT 0,
  tester REAL NOT NULL DEFAULT 0,
  judge REAL NOT NULL DEFAULT 0,
  writer REAL NOT NULL DEFAULT 0,
  conversations INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE sign_in_attempts (
  who TEXT PRIMARY KEY,
  tries INTEGER NOT NULL,
  until INTEGER NOT NULL
);
