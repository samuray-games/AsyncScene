// Isolated ordinary startup view using the existing native signed reader.
// No guessed players, pilot pair or client identity. Ordinary fixture owner
// remains the source of challenge availability; actual profile/battle rows
// supply names and progress, not the local browser wallet.
import {ordinaryEqualTerritoryPair,ordinaryEqualTerritoryNpc} from './ordinary-equal-territory-draft.mjs';
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
import {ordinaryHumanPairCoolingDown} from './ordinary-human-pair-cooldown-draft.mjs';
export function createOrdinarySignedStartupDraft({db,now=Date.now,resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,ordinaryNpcRoster=null,allowAdjacentNpcOutgoing=false,humanPairCooldown=false}){
 if([resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair].some(f=>typeof f!=='function'))throw TypeError('Existing ordinary owner required');
 const allowed=id=>{const a=resolveOrdinaryAdmission(id);return a?.personId===id&&a.role==='citizen';};
 const npcIds=new Set((ordinaryNpcRoster||[]).filter(x=>x?.npc===true&&x.role==='crowd'&&Object.hasOwn(npcNames,x.id)).map(x=>x.id));
 const facts=id=>db.prepare(`SELECT a.person_id,a.display_name,a.territory_id,p.role,p.influence
  FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress p ON p.actor_id=a.actor_id
  WHERE a.person_id=?`).bind(id).first();
 const busy=async id=>Boolean(await db.prepare(`SELECT 1 AS busy FROM ordinary_draft_battle_scope s
  JOIN gameplay_battles b ON b.battle_id=s.battle_id
  JOIN gameplay_battle_persons p ON p.battle_id=s.battle_id
  WHERE p.person_id=? AND b.phase NOT IN ('final','expired')
  AND NOT EXISTS(SELECT 1 FROM gameplay_closed_draw_recognition r WHERE r.battle_id=b.battle_id)
  LIMIT 1`).bind(id).first());
 async function read({scope,identity}){
  const actor=identity.actorId;if(!allowed(actor))return null;
  const own=await facts(actor);if(!own||own.role!=='citizen')return null;
  if(scope==='challengeable'){
   if(await busy(actor))return {players:[]};
   const rows=(await db.prepare(`SELECT a.person_id,a.display_name,a.territory_id,p.role,p.influence
     FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress p ON p.actor_id=a.actor_id
     WHERE a.person_id<>? AND a.territory_id=? AND p.role='citizen' ORDER BY a.person_id`).bind(actor,own.territory_id).all()).results;
   const players=[];
   for(const row of rows){
    if(!allowed(row.person_id)||isOrdinaryPairAvailable(actor,row.person_id)!==true||
       !ordinaryEqualTerritoryPair(own,row,checkPair)||await busy(row.person_id)||
       (humanPairCooldown&&await ordinaryHumanPairCoolingDown(db,actor,row.person_id,now())))continue;
    players.push({actorId:row.person_id,displayName:row.display_name});
   }
   if(npcIds.size){
    const npcs=(await db.prepare("SELECT actor_id,role,influence FROM ordinary_draft_progress WHERE role='crowd' ORDER BY actor_id").all()).results;
    for(const row of npcs){
     if(!npcIds.has(row.actor_id)||!ordinaryEqualTerritoryNpc(own,row,checkPair,allowAdjacentNpcOutgoing))continue;
     const occupied=await db.prepare(`SELECT 1 busy FROM ordinary_draft_battle_scope sc JOIN gameplay_battles b ON b.battle_id=sc.battle_id
      WHERE b.phase NOT IN ('final','expired') AND (json_extract(b.state_json,'$.participants.A.id')=? OR json_extract(b.state_json,'$.participants.B.id')=?)
       AND NOT EXISTS (SELECT 1 FROM ordinary_draft_result r WHERE r.battle_id=b.battle_id AND r.battle_version=b.version)
      LIMIT 1`).bind(row.actor_id,row.actor_id).first();
     if(!occupied)players.push({actorId:row.actor_id,displayName:npcNames[row.actor_id]});
    }
   }
   return {players};
  }
  if(scope!=='mine')return null;
  const rows=(await db.prepare(`SELECT b.battle_id,b.version,b.created_at_ms,
      CASE WHEN r.battle_id IS NOT NULL THEN 'final' ELSE b.phase END AS display_phase,
      CASE WHEN b.phase IN ('created','waiting') AND json_type(b.state_json,'$.commits.'||p.side) IS NULL
        AND json_extract(b.state_json,'$.deadlineAt')>? THEN 1 ELSE 0 END AS turn,
      other.display_name AS opponent_name
    FROM ordinary_draft_chat_battle_creates c
    JOIN ordinary_draft_battle_scope sc ON sc.battle_id=c.battle_id
    JOIN gameplay_battles b ON b.battle_id=c.battle_id
    JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id AND p.person_id=?
    JOIN gameplay_battle_persons o ON o.battle_id=b.battle_id AND o.side<>p.side
    JOIN ordinary_draft_profile_admission other ON other.person_id=o.person_id
    LEFT JOIN gameplay_closed_draw_recognition r ON r.battle_id=b.battle_id AND r.battle_version=b.version
    WHERE ((p.side='A' AND p.person_id=c.actor_id AND o.person_id=c.opponent_id)
        OR (p.side='B' AND p.person_id=c.opponent_id AND o.person_id=c.actor_id))
    ORDER BY b.created_at_ms DESC,b.battle_id DESC`).bind(now(),actor).all()).results;
  if(npcIds.size){
   const npcRows=(await db.prepare(`SELECT b.battle_id,b.version,b.created_at_ms,
     CASE WHEN r.battle_id IS NOT NULL THEN 'final' ELSE b.phase END AS display_phase,
     CASE WHEN b.phase IN ('created','waiting') AND json_type(b.state_json,'$.commits.A') IS NULL
      AND json_extract(b.state_json,'$.deadlineAt')>? THEN 1 ELSE 0 END AS turn,
     c.npc_opponent_id AS npc_id,c.npc_incoming AS npc_incoming
    FROM ordinary_draft_chat_battle_creates c JOIN ordinary_draft_battle_scope sc ON sc.battle_id=c.battle_id
    JOIN gameplay_battles b ON b.battle_id=c.battle_id
    JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id AND p.side='A' AND p.person_id=?
    JOIN ordinary_draft_progress npc ON npc.actor_id=c.npc_opponent_id AND npc.role='crowd'
    LEFT JOIN gameplay_closed_draw_recognition r ON r.battle_id=b.battle_id AND r.battle_version=b.version
    WHERE c.actor_id=p.person_id AND c.opponent_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM gameplay_battle_persons z WHERE z.battle_id=b.battle_id AND z.side='B')
      AND json_extract(b.state_json,'$.participants.B.id')=c.npc_opponent_id
      AND json_extract(b.state_json,'$.participants.B.role')='crowd'
    ORDER BY b.created_at_ms DESC,b.battle_id DESC`).bind(now(),actor).all()).results;
   for(const row of npcRows)if(npcIds.has(row.npc_id))rows.push({...row,opponent_name:npcNames[row.npc_id]});
   if(npcRows.length)rows.sort((a,b)=>b.created_at_ms-a.created_at_ms||b.battle_id.localeCompare(a.battle_id));
  }
  const battles=rows.map(r=>({battleId:r.battle_id,phase:r.display_phase,version:r.version,opponentName:r.opponent_name,awaitingMyAction:Boolean(r.turn),...(r.npc_incoming===1?{npcInitiated:true}:{})}));
  return {battles,awaitingMyAction:battles.filter(b=>b.awaitingMyAction).length};
 }
 return Object.freeze({read});
}
