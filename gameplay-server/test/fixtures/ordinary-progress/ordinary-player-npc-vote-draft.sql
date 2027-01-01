-- Disposable local-only mixed player/NPC vote fixture. Existing human-pair rules unchanged.
-- Exact typed ready receipt, one real human and native crowd participant; same vote.
DROP TRIGGER trg_gameplay_social_vote_gate;
CREATE TRIGGER trg_gameplay_social_vote_gate
BEFORE INSERT ON gameplay_social_votes
WHEN NOT EXISTS (
  SELECT 1 FROM gameplay_battles b
  WHERE b.battle_id=NEW.battle_id
    AND json_extract(b.state_json,'$.phase')='revealed'
    AND json_extract(b.state_json,'$.socialVoteTrigger')=NEW.trigger_reason
    AND ((SELECT COUNT(*) FROM gameplay_battle_persons p WHERE p.battle_id=NEW.battle_id)=2
      OR EXISTS (
        SELECT 1 FROM ordinary_draft_chat_battle_creates c
        JOIN ordinary_draft_battle_scope sc ON sc.battle_id=c.battle_id
        JOIN gameplay_battle_persons pa ON pa.battle_id=c.battle_id AND pa.side='A' AND pa.person_id=c.actor_id
        JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=c.battle_id AND cat.sealed=1 AND cat.catalog_version='ordinary-chat-existing-lines-v1'
        JOIN gameplay_battle_text_commits at ON at.battle_id=c.battle_id AND at.side='A' AND at.signed_session_id IS NOT NULL AND at.ordinary_npc_id IS NULL
        JOIN gameplay_battle_text_commits bt ON bt.battle_id=c.battle_id AND bt.side='B' AND bt.ordinary_npc_id=c.npc_opponent_id AND bt.signed_session_id IS NULL AND bt.signed_nonce IS NULL
        JOIN ordinary_draft_progress npc ON npc.actor_id=c.npc_opponent_id AND npc.role='crowd'
        WHERE c.battle_id=b.battle_id AND c.opponent_id IS NULL AND sc.territory_id IS NOT NULL
          AND json_extract(b.state_json,'$.participants.A.id')=c.actor_id
          AND json_extract(b.state_json,'$.participants.A.role')='citizen'
          AND json_extract(b.state_json,'$.participants.B.id')=npc.actor_id
          AND json_extract(b.state_json,'$.participants.B.role')='crowd'
          AND NOT EXISTS(SELECT 1 FROM gameplay_battle_persons pb WHERE pb.battle_id=b.battle_id AND pb.side='B')
      ))
    AND (
      (NEW.trigger_reason='DRAW'
        AND json_extract(b.state_json,'$.mechanicalOutcome')='DRAW'
        AND (
          (
            NOT EXISTS (SELECT 1 FROM gameplay_battle_text_catalogs c WHERE c.battle_id=NEW.battle_id)
            AND (SELECT COUNT(*) FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id)=0
          )
          OR (
            EXISTS (SELECT 1 FROM gameplay_battle_text_catalogs c WHERE c.battle_id=NEW.battle_id)
            AND (SELECT COUNT(*) FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id)=2
            AND NOT EXISTS (
              SELECT 1 FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id
                AND (t.attack_words_edited=1 OR t.defense_words_edited=1)
            )
          )
        )
      )
      OR (NEW.trigger_reason='AUTHORED_TEXT'
        AND json_extract(b.state_json,'$.mechanicalOutcome') IN ('A_WIN','B_WIN')
        AND (SELECT COUNT(*) FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id)=2
        AND EXISTS (
          SELECT 1 FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id
            AND (t.attack_words_edited=1 OR t.defense_words_edited=1)
        )
      )
      OR (NEW.trigger_reason='BOTH'
        AND json_extract(b.state_json,'$.mechanicalOutcome')='DRAW'
        AND (SELECT COUNT(*) FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id)=2
        AND EXISTS (
          SELECT 1 FROM gameplay_battle_text_commits t WHERE t.battle_id=NEW.battle_id
            AND (t.attack_words_edited=1 OR t.defense_words_edited=1)
        )
      )
    )
)
BEGIN
  SELECT RAISE(ABORT,'SOCIAL_VOTE_TRIGGER_NOT_MET');
END;

