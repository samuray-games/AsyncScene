-- Owner-confirmed pair for the first ordinary-chat battle; no player data backfill.
CREATE TABLE gameplay_owner_battle_pair (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  a_person TEXT NOT NULL REFERENCES gameplay_persons(person_id),
  a_role TEXT NOT NULL CHECK (length(a_role) BETWEEN 2 AND 32),
  a_epoch INTEGER NOT NULL,
  b_person TEXT NOT NULL REFERENCES gameplay_persons(person_id),
  b_role TEXT NOT NULL CHECK (length(b_role) BETWEEN 2 AND 32),
  b_epoch INTEGER NOT NULL,
  a_session_epoch INTEGER NOT NULL,
  b_session_epoch INTEGER NOT NULL,
  a_display_name TEXT NOT NULL CHECK (length(a_display_name) BETWEEN 1 AND 48),
  b_display_name TEXT NOT NULL CHECK (length(b_display_name) BETWEEN 1 AND 48),
  CHECK (a_person < b_person)
);
