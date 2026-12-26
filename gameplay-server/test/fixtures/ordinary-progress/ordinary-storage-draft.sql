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
  battle_id TEXT NOT NULL,
  sequence INTEGER NOT NULL UNIQUE,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  currency TEXT NOT NULL,
  result_ref TEXT GENERATED ALWAYS AS (
    CASE WHEN (entry_id=battle_id||':entry-debit:fee' AND reason IN ('battle_entry','battle_entry_rich','battle_entry_npc','battle_entry_npc_rich'))
           OR (entry_id=battle_id||':entry-debit:tax' AND reason='world_tax_out') THEN NULL ELSE battle_id END
  ) VIRTUAL REFERENCES ordinary_draft_result(battle_id)
);
-- Standalone terminal-only fixture cannot insert preterminal entries. The
-- explicit combined entry-price fixture replaces this with its native guard.
CREATE TRIGGER ordinary_draft_ledger_entry_scope_required BEFORE INSERT ON ordinary_draft_ledger
WHEN NEW.result_ref IS NULL BEGIN SELECT RAISE(ABORT,'ORDINARY_ENTRY_SCOPE_UNAVAILABLE'); END;
CREATE TABLE ordinary_draft_win_award (
  actor_id TEXT NOT NULL REFERENCES ordinary_draft_progress(actor_id),
  threshold INTEGER NOT NULL,
  PRIMARY KEY(actor_id, threshold)
);
