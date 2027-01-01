-- Extra local fixture table, not a numbered migration.
CREATE TABLE ordinary_draft_revision(singleton INTEGER PRIMARY KEY, revision INTEGER NOT NULL);
INSERT INTO ordinary_draft_revision VALUES (1,0);
