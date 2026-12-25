// Local composed product fixture ONLY. Explicit registration of a disposable
// fixture DB enables the draft; no configured/live Worker or route uses this.
import { createOrdinaryBattlePersistence } from './ordinary-battle-persistence.mjs';
const fixtures=new WeakMap();
import {planNamedFixtureNpcVotes} from './ordinary-npc-style-judges.local.mjs';
export function registerScopedOrdinaryFixture(db,persistence,now,{namedJudgeRoster,paidPersonal=false}={}){
 if(namedJudgeRoster!==undefined&&!Array.isArray(namedJudgeRoster))throw TypeError("named fixture roster must be an array");
 if(paidPersonal&&!Array.isArray(namedJudgeRoster))throw TypeError("paid fixture needs ordinary roster");
 fixtures.set(db,{runNativeTransition:(stmt,state)=>persistence.runNativeTransition(stmt,state,now()),
 runNativeVoteClose:(stmts,id,winner,rows)=>persistence.runNativeVoteClose(stmts,id,winner,now(),paidPersonal?rows:null),
 paidPersonal,
 namedJudgeRoster:Array.isArray(namedJudgeRoster)?Object.freeze(namedJudgeRoster.map(p=>Object.freeze({id:p.id,npc:p.npc,role:p.role}))):undefined});
}
export async function planJointFixtureNamedNpcVotes(db,voteId,inputs){
 const fixture=fixtures.get(db);
 if(!fixture?.namedJudgeRoster)return null;
 const row=await db.prepare(
  'SELECT b.state_json FROM gameplay_social_votes v JOIN ordinary_draft_battle_scope s ON s.battle_id=v.battle_id JOIN gameplay_battles b ON b.battle_id=s.battle_id WHERE v.vote_id=?'
 ).bind(voteId).first();
 if(!row)return null;
 const previous=await db.prepare('SELECT ordinary_npc_id FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot').bind(voteId).all();
 let roster=fixture.namedJudgeRoster;
 if(fixture.paidPersonal){
  if(inputs.missing!==7||inputs.usedSlots.size!==0||previous.results?.length)return {error:'paid personal fixture requires seven fresh NPCs'};
  const funded=(await db.prepare("SELECT actor_id FROM ordinary_draft_progress WHERE role='crowd' AND points>0").all()).results;
  const ids=new Set(funded.map(x=>x.actor_id));roster=roster.filter(p=>ids.has(p.id));
 }
 return planNamedFixtureNpcVotes({...inputs,roster,state:JSON.parse(row.state_json),existingNpcIds:(previous.results||[]).map(x=>x.ordinary_npc_id)});
}
export function registerOrdinaryJointFixture(db,config){fixtures.set(db,createOrdinaryBattlePersistence(db,config));}
export async function runJointFixtureTransition(db,statement,state){
 const persistence=fixtures.get(db);
 return persistence?persistence.runNativeTransition(statement,state):statement.run();
}
export async function runJointFixtureVoteClose(db,nativeStatements,voteId,winner,namedRows=null){
 const persistence=fixtures.get(db);
 return persistence?persistence.runNativeVoteClose(nativeStatements,voteId,winner,namedRows):db.batch(nativeStatements);
}
