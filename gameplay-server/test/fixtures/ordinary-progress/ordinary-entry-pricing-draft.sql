-- Explicit disposable native ordinary personal create fixture only.
-- Must be installed after the existing create/scope/revision schemas.
-- Formula mirrors the active local applyStart and explicit NPC wealth tax;
-- no new journal, no fabricated result, no changes to older rankless paths.
-- The existing immutable create receipt owns a one-way pricing-complete mark,
-- including zero price. This schema is installed only on a fresh fixture.
ALTER TABLE ordinary_draft_chat_battle_creates ADD COLUMN entry_price_processed INTEGER NOT NULL DEFAULT 0 CHECK(entry_price_processed IN (0,1));
CREATE TRIGGER ordinary_draft_entry_price_processed_once
BEFORE UPDATE OF entry_price_processed ON ordinary_draft_chat_battle_creates
WHEN OLD.entry_price_processed<>0 OR NEW.entry_price_processed<>1
  OR NOT EXISTS(SELECT 1 FROM ordinary_draft_battle_scope s WHERE s.battle_id=OLD.battle_id)
BEGIN SELECT RAISE(ABORT,'ORDINARY_ENTRY_PRICE_IMMUTABLE'); END;
CREATE VIEW ordinary_draft_personal_entry_plan AS
 WITH payers AS (
 SELECT c.battle_id,CASE WHEN c.npc_incoming=1 THEN c.npc_opponent_id ELSE a.actor_id END AS payer_id,
        c.npc_incoming AS is_npc
 FROM ordinary_draft_chat_battle_creates c JOIN ordinary_draft_profile_admission a ON a.person_id=c.actor_id
 WHERE c.entry_price_processed=0
 ), priced AS (
 SELECT p.battle_id,p.payer_id,p.is_npc,a.points AS before_points,b.points AS bank_points,
        CASE WHEN a.points=0 THEN 0 ELSE MIN(a.points,CASE WHEN a.points>=20 THEN 2 ELSE 1 END) END AS fee
 FROM payers p JOIN ordinary_draft_progress a ON a.actor_id=p.payer_id AND
   ((p.is_npc=1 AND a.role='crowd') OR (p.is_npc=0 AND a.role='citizen'))
 JOIN ordinary_draft_progress b ON b.actor_id='worldBank' AND b.role='fixture-pool'
 JOIN ordinary_draft_progress sink ON sink.actor_id='sink' AND sink.role='fixture-pool'
 WHERE typeof(a.points)='integer' AND typeof(b.points)='integer' AND typeof(sink.points)='integer' AND a.points>=0 AND b.points>=0 AND sink.points>=0
 ), calculated AS (
 SELECT *,CASE WHEN is_npc=1 AND before_points>20 AND bank_points<20 AND
   before_points-fee>=CASE WHEN before_points>=30 THEN 2 ELSE 1 END
   THEN CASE WHEN before_points>=30 THEN 2 ELSE 1 END ELSE 0 END AS tax
 FROM priced)
 SELECT battle_id,payer_id,fee,tax,
   CASE WHEN is_npc=1 THEN CASE WHEN before_points>=20 THEN 'battle_entry_npc_rich' ELSE 'battle_entry_npc' END
        ELSE CASE WHEN before_points>=20 THEN 'battle_entry_rich' ELSE 'battle_entry' END END AS fee_reason
 FROM calculated;
DROP TRIGGER ordinary_draft_ledger_entry_scope_required;
CREATE TRIGGER ordinary_draft_ledger_entry_scope_required BEFORE INSERT ON ordinary_draft_ledger
WHEN NEW.result_ref IS NULL AND NOT EXISTS(
 SELECT 1 FROM ordinary_draft_personal_entry_plan p JOIN ordinary_draft_battle_scope s ON s.battle_id=p.battle_id
 WHERE p.battle_id=NEW.battle_id AND p.payer_id=NEW.source_id AND NEW.currency='points' AND NEW.amount>0
 AND ((NEW.entry_id=NEW.battle_id||':entry-debit:fee' AND NEW.target_id='sink' AND NEW.reason=p.fee_reason AND NEW.amount=p.fee)
   OR (NEW.entry_id=NEW.battle_id||':entry-debit:tax' AND NEW.target_id='worldBank' AND NEW.reason='world_tax_out' AND NEW.amount=p.tax AND
     EXISTS(SELECT 1 FROM ordinary_draft_ledger l WHERE l.entry_id=NEW.battle_id||':entry-debit:fee' AND l.source_id=p.payer_id AND l.amount=p.fee)))
)
BEGIN SELECT RAISE(ABORT,'ORDINARY_ENTRY_SCOPE_UNAVAILABLE'); END;
-- Entry rows are immutable; older terminal behavior is unchanged.
CREATE TRIGGER ordinary_draft_entry_ledger_no_update BEFORE UPDATE ON ordinary_draft_ledger
WHEN OLD.result_ref IS NULL OR NEW.result_ref IS NULL
BEGIN SELECT RAISE(ABORT,'ORDINARY_ENTRY_LEDGER_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_entry_ledger_no_delete BEFORE DELETE ON ordinary_draft_ledger
WHEN OLD.result_ref IS NULL
BEGIN SELECT RAISE(ABORT,'ORDINARY_ENTRY_LEDGER_IMMUTABLE'); END;
-- A scope insert occurs exactly once inside the original native create
-- receipt/nonce batch. Existing NPC-event and rankless scopes are ignored.
CREATE TRIGGER ordinary_draft_price_personal_create AFTER INSERT ON ordinary_draft_battle_scope
WHEN EXISTS(SELECT 1 FROM ordinary_draft_chat_battle_creates c WHERE c.battle_id=NEW.battle_id)
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM ordinary_draft_personal_entry_plan WHERE battle_id=NEW.battle_id)
   THEN RAISE(ABORT,'ORDINARY_ENTRY_ACCOUNTS_MISSING') END;
 INSERT INTO ordinary_draft_ledger(entry_id,battle_id,sequence,source_id,target_id,amount,reason,currency)
 SELECT p.battle_id||':entry-debit:fee',p.battle_id,(SELECT COALESCE(MAX(sequence),0)+1 FROM ordinary_draft_ledger),p.payer_id,'sink',p.fee,p.fee_reason,'points'
 FROM ordinary_draft_personal_entry_plan p WHERE p.battle_id=NEW.battle_id AND p.fee>0;
 INSERT INTO ordinary_draft_ledger(entry_id,battle_id,sequence,source_id,target_id,amount,reason,currency)
 SELECT p.battle_id||':entry-debit:tax',p.battle_id,(SELECT COALESCE(MAX(sequence),0)+1 FROM ordinary_draft_ledger),p.payer_id,'worldBank',p.tax,'world_tax_out','points'
 FROM ordinary_draft_personal_entry_plan p WHERE p.battle_id=NEW.battle_id AND p.tax>0;
 -- Apply only the new immutable rows; all share the same native transaction.
 UPDATE ordinary_draft_progress SET points=points
   - COALESCE((SELECT SUM(amount) FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL AND source_id=actor_id),0)
   + COALESCE((SELECT SUM(amount) FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL AND target_id=actor_id),0)
 WHERE actor_id IN (SELECT source_id FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL
 UNION SELECT target_id FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL);
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ordinary_draft_progress WHERE points<0 AND actor_id IN (SELECT source_id FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL UNION SELECT target_id FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL)) THEN RAISE(ABORT,'ORDINARY_ENTRY_NEGATIVE') END;
 UPDATE ordinary_draft_revision SET revision=revision+1 WHERE singleton=1 AND EXISTS(SELECT 1 FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL);
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ordinary_draft_ledger WHERE battle_id=NEW.battle_id AND result_ref IS NULL) AND changes()<>1 THEN RAISE(ABORT,'ORDINARY_ENTRY_REVISION_MISSING') END;
 UPDATE ordinary_draft_chat_battle_creates SET entry_price_processed=1 WHERE battle_id=NEW.battle_id AND entry_price_processed=0;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_ENTRY_RECEIPT_MISSING') END;
END;
