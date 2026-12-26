// Pure ordinary public trophy projection. The caller must supply an existing
// verified native history fact and independently resolved own participant side.
// It accepts no authored text and does not publish or confer visibility.
const name=x=>typeof x==='string'&&x.trim().length>0&&x.length<=128;
export function projectOwnOrdinaryTrophySummary(fact,battleId,ownSide){
 if(typeof battleId!=='string'||!battleId||battleId.length>128||!['A','B'].includes(ownSide)||!fact||fact.battleId!==battleId||fact.eventId!=='ordinary-result:'+battleId||!['native-final-event','native-vote-recognition'].includes(fact.provenance)||!Number.isSafeInteger(fact.battleVersion)||fact.battleVersion<0||!Number.isSafeInteger(fact.completedAt)||fact.completedAt<0||!['A_WIN','B_WIN','DRAW'].includes(fact.recognizedOutcome))return null;
 const other=ownSide==='A'?'B':'A',me=fact.participants?.[ownSide],opponent=fact.participants?.[other];
 if(!name(me)||!name(opponent))return null;
 return Object.freeze({id:battleId,me,opponent,result:fact.recognizedOutcome==='DRAW'?'draw':fact.recognizedOutcome===ownSide+'_WIN'?'win':'lose'});
}

import {createOrdinaryEventHistoryDraft} from './ordinary-event-history-draft.mjs';
// Internal read seam, not a new route. The established owner passes its
// verified person ID; a spectator's visible fact doesn't make it their trophy.
export function createOwnOrdinaryTrophySummaryReader(db,{includeTypedPlayerNpc=false}={}){
 const history=createOrdinaryEventHistoryDraft(db,{includeTypedPlayerNpc});
 return async function readOwnOrdinaryTrophySummary(personId,battleId){
  if(typeof personId!=='string'||!personId||personId.length>64||typeof battleId!=='string'||!battleId||battleId.length>128)return null;
  const side=await db.prepare(`SELECT p.side FROM gameplay_battle_persons p
   JOIN ordinary_draft_profile_admission a ON a.person_id=p.person_id
   JOIN ordinary_draft_battle_scope s ON s.battle_id=p.battle_id AND s.territory_id IS NOT NULL
   WHERE p.battle_id=? AND p.person_id=?`).bind(battleId,personId).first();
  if(!['A','B'].includes(side?.side))return null;
  const fact=(await history(personId)).find(f=>f.battleId===battleId);
  return projectOwnOrdinaryTrophySummary(fact,battleId,side.side);
 };
}

// Public create content contains only the saved battle ID; a caller cannot
// submit display names, winner, text, or a fabricated proof. Stable per-author
// operation identity is enforced by the existing public message receipt.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
export function parseTrophyOperation(value){
 if(!value||Array.isArray(value)||Object.keys(value).sort().join(',')!=='clientOperationId,content,type'||value.type!=='message.create'||!value.content||Array.isArray(value.content)||Object.keys(value.content).join(',')!=='trophyBattleId'||!uuid(value.content.trophyBattleId)||value.clientOperationId!=='trophy-'+value.content.trophyBattleId)return null;
 return JSON.stringify({type:'message.create',clientOperationId:value.clientOperationId,content:{trophyBattleId:value.content.trophyBattleId}});
}
export function validateTrophySummary(value,battleId){
 return !!(value&&Object.keys(value).sort().join(',')==='id,me,opponent,result'&&value.id===battleId&&uuid(battleId)&&name(value.me)&&name(value.opponent)&&['win','lose','draw'].includes(value.result));
}
