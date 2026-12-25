-- Isolated fictional SQLite draft. NOT a numbered gameplay migration.
-- No working database, existing player import, or production route.
CREATE TABLE ordinary_draft_progress (
  actor_id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  points INTEGER NOT NULL,
  rep INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  influence INTEGER NOT NULL,
  weekly INTEGER,
  awards_known INTEGER NOT NULL DEFAULT 0,
  week_start INTEGER
);
CREATE TABLE ordinary_draft_result (
  battle_id TEXT PRIMARY KEY,
  recognized_outcome TEXT,
  winner_id TEXT,
  citizen_winner_id TEXT,
  battle_version INTEGER,
  sequence INTEGER NOT NULL UNIQUE
);
CREATE TABLE ordinary_draft_ledger (
  entry_id TEXT PRIMARY KEY,
  battle_id TEXT NOT NULL REFERENCES ordinary_draft_result(battle_id),
  sequence INTEGER NOT NULL UNIQUE,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  currency TEXT NOT NULL
);
CREATE TABLE ordinary_draft_win_award (
  actor_id TEXT NOT NULL REFERENCES ordinary_draft_progress(actor_id),
  threshold INTEGER NOT NULL,
  PRIMARY KEY(actor_id, threshold)
);
