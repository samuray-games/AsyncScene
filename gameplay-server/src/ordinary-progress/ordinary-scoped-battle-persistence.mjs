// Draft business composition only: existing application identity/permission
// and native creation/transition owners remain responsible for their work.
// No HTTP path or account operation. Scope records the GAME MODE, not rights.
import {createOrdinaryBattlePersistence} from './ordinary-battle-persistence.mjs';
import {ordinaryNetworkActorId} from './ordinary-network-entry.mjs';

export function createOrdinaryScopedBattlePersistence(db, config, {incomingDirection=false}={}) {
  const isOrdinary = async battleId => Boolean(await db.prepare(
    'SELECT battle_id FROM ordinary_draft_battle_scope WHERE battle_id=?'
  ).bind(battleId).first());

  // Caller supplies the native creation batch of one newly created battle.
  // Store its ordinary classification in the same already-owned operation.
  function runOrdinaryCreation(nativeCreationStatements, state) {
    if (state.phase !== 'created' || state.version !== 0) throw Error('new ordinary battle required');
    return db.batch([...nativeCreationStatements, db.prepare(
      'INSERT INTO ordinary_draft_battle_scope(battle_id) VALUES (?)'
    ).bind(state.battleId)]);
  }

  function configuredAt(nowMs) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw Error('native game time is required');
    return createOrdinaryBattlePersistence(db, {...config, nowMs}, projectAccountingState);
  }

  // The native game keeps its established person ID for the signed lifecycle.
  // Only the ordinary economy uses the separate admitted gameplay profile.
  // Derive the canonical ID from the existing native side binding; never use
  // a nickname, a client-provided profile ID, or modify the native state.
  async function projectAccountingState(state) {
    const rows=(await db.prepare(
      'SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=? ORDER BY side'
    ).bind(state.battleId).all()).results;
    const participants={...state.participants};
    for (const side of ['A','B']) {
      const participant=participants[side];
      if (participant?.role!=='citizen') continue;
      const matches=rows.filter(r=>r.side===side);
      if(matches.length!==1) throw Error('Ordinary citizen side binding unavailable');
      const personId=matches[0].person_id;
      const actorId=ordinaryNetworkActorId({personId});
      if(participant.id!==personId && participant.id!==actorId) throw Error('Ordinary citizen side binding mismatch');
      participants[side]={...participant,id:actorId};
    }
    if(participants.A.id===participants.B.id) throw Error('Ordinary participants must be distinct');
    // Native A stays the signed citizen; the existing immutable ordinary
    // create receipt supplies the actual initiator for game accounting only.
    let ordinaryIncomingNpc=false;
    if(incomingDirection&&state.participants.A.role==='citizen'&&state.participants.B.role==='crowd'){
      const created=await db.prepare('SELECT actor_id,npc_opponent_id,npc_incoming FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').bind(state.battleId).first();
      if(!created||created.actor_id!==rows.find(r=>r.side==='A')?.person_id||created.npc_opponent_id!==state.participants.B.id)throw Error('Ordinary NPC create receipt unavailable');
      ordinaryIncomingNpc=created.npc_incoming===1;
    }
    return {...state,participants,...(ordinaryIncomingNpc?{ordinaryIncomingNpc:true}:{})};
  }

  async function runNativeTransition(statement, state, nowMs) {
    if (!(await isOrdinary(state.battleId))) return statement.run();
    return configuredAt(nowMs).runNativeTransition(statement, state);
  }

  async function runNativeVoteClose(nativeStatements, voteId, winner, nowMs,paidPersonalRows=null) {
    const scope = await db.prepare(
      'SELECT s.battle_id FROM ordinary_draft_battle_scope s JOIN gameplay_social_votes v ON v.battle_id=s.battle_id WHERE v.vote_id=?'
    ).bind(voteId).first();
    if (!scope) return db.batch(nativeStatements);
    return configuredAt(nowMs).runNativeVoteClose(nativeStatements, voteId, winner,paidPersonalRows);
  }

  return Object.freeze({runOrdinaryCreation,runNativeTransition,runNativeVoteClose,dailyRepUtcDraft:config?.dailyRepUtcDraft===true});
}
