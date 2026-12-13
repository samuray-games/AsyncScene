import { createHash, randomBytes } from "node:crypto";

// Owner RPC only. This selects the authorized replay, not any active battle.
const replay = `
  SELECT replay.battle_id
  FROM gameplay_rankless_replay_ready permit
  JOIN gameplay_chat_battle_creates replay ON replay.battle_id <> permit.completed_battle_id
    AND ((replay.actor_id = permit.actor_id AND replay.opponent_id = permit.opponent_id)
      OR (replay.actor_id = permit.opponent_id AND replay.opponent_id = permit.actor_id))
  JOIN gameplay_battles battle ON battle.battle_id = replay.battle_id
  WHERE battle.phase IN ('created','waiting')
    AND json_extract(battle.state_json,'$.deadlineAt') > ?1
    AND NOT EXISTS (SELECT 1 FROM gameplay_battle_text_commits turn WHERE turn.battle_id = replay.battle_id)
`;

// Show only invitation times, never account IDs, invite tokens or device details.
const candidates = `
  SELECT i.issued_at_ms, i.consumed_person_id AS person_id
  FROM gameplay_identity_registration_invites i
  JOIN gameplay_identity_actor_security a ON a.person_id = i.consumed_person_id
  WHERE i.revoked_at_ms IS NULL AND a.revoked_at_ms IS NULL
    AND (SELECT COUNT(*) FROM gameplay_identity_registration_invites same
      WHERE same.issued_at_ms = i.issued_at_ms) = 1
    AND NOT EXISTS (SELECT 1 FROM gameplay_owner_battle_pair p
      WHERE a.person_id IN (p.a_person,p.b_person))
    AND EXISTS (
      SELECT 1 FROM gameplay_identity_sessions s
      JOIN gameplay_identity_devices d ON d.device_id = s.device_id AND d.person_id = s.person_id
      WHERE s.person_id = a.person_id AND s.revoked_at_ms IS NULL AND s.expires_at_ms > ?1
        AND s.issued_at_ms <= ?1 AND s.session_epoch = a.session_epoch AND s.actor_epoch = a.actor_epoch
        AND d.revoked_at_ms IS NULL AND d.device_key_epoch = s.device_key_epoch
    )
`;

export async function readReplaySpectatorOptions(db, now) {
  const state = await db.prepare(`WITH target AS (${replay})
    SELECT CASE
      WHEN (SELECT COUNT(*) FROM target) <> 1 THEN 'not_ready'
      WHEN EXISTS (SELECT 1 FROM target JOIN gameplay_battle_spectator_capabilities USING(battle_id)
        WHERE status = 'active') THEN 'already_allowed'
      ELSE 'ready' END AS outcome`).bind(now).first();
  if (state?.outcome !== "ready") return { outcome: state?.outcome ?? "not_ready" };
  const rows = await db.prepare(`WITH candidates AS (${candidates})
    SELECT issued_at_ms AS issuedAtMs FROM candidates ORDER BY issued_at_ms DESC LIMIT 8`)
    .bind(now).all();
  return { outcome: "ready", invitations: (rows.results ?? []).map(x => x.issuedAtMs) };
}

export async function allowReplaySpectator(db, issuedAtMs, now) {
  if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs < 1 || issuedAtMs > now)
    return { outcome: "invalid" };
  // The signed voting path uses this digest internally. No bearer is issued
  // to the panel or browser. One INSERT atomically gates target, viewer and state.
  const digest = createHash("sha256").update(randomBytes(32)).digest("hex");
  const row = await db.prepare(`WITH target AS (${replay}), candidates AS (${candidates})
    INSERT INTO gameplay_battle_spectator_capabilities
      (battle_id,person_id,token_sha256,created_at_ms,status,generation)
    SELECT t.battle_id,c.person_id,?3,?1,'active',1 FROM target t CROSS JOIN candidates c
    WHERE c.issued_at_ms = ?2 AND (SELECT COUNT(*) FROM target) = 1
      AND NOT EXISTS (SELECT 1 FROM gameplay_battle_persons p
        WHERE p.battle_id = t.battle_id AND p.person_id = c.person_id)
      AND NOT EXISTS (SELECT 1 FROM gameplay_battle_spectator_capabilities old
        WHERE old.battle_id = t.battle_id)
    RETURNING generation`).bind(now,issuedAtMs,digest).first();
  return { outcome: row?.generation === 1 ? "allowed" : "not_ready" };
}
