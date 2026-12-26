// Local typed ordinary NPC action, no HTTP route, caller identity or grant.
// Existing native lifecycle and pinned ready offers own the move and text.
import '../../../AsyncScene/Web/conflict/tactical-resolver.js';
import '../../../AsyncScene/Web/conflict/tactical-lifecycle.js';
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
export function createOrdinaryPlayerNpcReadyDraft({db,now=Date.now,pick=values=>values[Math.floor(Math.random()*values.length)]}){
 return async function ready(battleId){
  if(typeof battleId!=='string'||!battleId)return false;
  const row=await db.prepare(`
   SELECT b.version,b.state_json,c.npc_opponent_id AS npcId,c.npc_color AS color,cat.sealed
   FROM ordinary_draft_chat_battle_creates c JOIN gameplay_battles b ON b.battle_id=c.battle_id
   JOIN ordinary_draft_battle_scope sc ON sc.battle_id=b.battle_id
   JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=b.battle_id AND cat.sealed=1
   JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id AND p.side='A' AND p.person_id=c.actor_id
   JOIN ordinary_draft_progress npc ON npc.actor_id=c.npc_opponent_id AND npc.role='crowd'
   WHERE c.battle_id=? AND c.opponent_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM gameplay_battle_persons other WHERE other.battle_id=b.battle_id AND other.side='B')
    AND json_extract(b.state_json,'$.participants.B.id')=c.npc_opponent_id
    AND json_extract(b.state_json,'$.participants.B.role')='crowd'
  `).bind(battleId).first();
  if(!row||!Object.hasOwn(npcNames,row.npcId)||!['y','o','r'].includes(row.color))return false;
  const restored=lc.restore(row.state_json);if(!restored.ok||restored.state.version!==row.version)return false;
  const state=restored.state;
  if(state.commits.B){
   const receipt=await db.prepare("SELECT 1 present FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B' AND ordinary_npc_id=? AND signed_session_id IS NULL AND signed_nonce IS NULL AND attack_words_edited=0 AND defense_words_edited=0").bind(battleId,row.npcId).first();
   return receipt?.present===1;
  }
  const at=now(),attackType=pick(['N','P','T']),defenseType=pick(['S','C','G']);
  if(!Number.isSafeInteger(at)||at<state.createdAt||at>=state.deadlineAt||!['N','P','T'].includes(attackType)||!['S','C','G'].includes(defenseType))return false;
  const cmd={type:'commit',commandId:'ordinary-npc:ready:'+battleId,expectedVersion:state.version,actorId:row.npcId,participantId:row.npcId,
   selection:{attackColor:row.color,defenseColor:row.color,attackType,defenseType,role:'crowd'}};
  const next=lc.execute(state,cmd,at);if(!next.ok)return false;
  const events=next.state.events.filter(e=>next.eventIds.includes(e.eventId));
  try{
   await db.prepare("INSERT INTO ordinary_draft_npc_ready_effect VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(battleId,row.npcId,state.version,cmd.commandId,
    next.state.commandReceipts[cmd.commandId].fingerprint,next.code,JSON.stringify(next.eventIds),JSON.stringify(next.state),JSON.stringify(events),at,'attack_'+attackType,'defense_'+defenseType).run();
   return true;
  }catch(error){
   // An exact concurrent server retry may have committed the same NPC first.
   // Never choose a second move, consider a typed immutable native row only.
   if(!String(error).includes('VERSION_CONFLICT')&&!String(error).includes('TEXT_COMMIT_IMMUTABLE')&&!String(error).includes('ORDINARY_NPC_READY_SCOPE_REQUIRED'))throw error;
   const receipt=await db.prepare("SELECT 1 present FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B' AND ordinary_npc_id=? AND signed_session_id IS NULL AND signed_nonce IS NULL").bind(battleId,row.npcId).first();
   return receipt?.present===1;
  }
 };
}
