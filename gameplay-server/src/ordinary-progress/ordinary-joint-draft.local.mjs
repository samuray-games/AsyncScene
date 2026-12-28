// Local composed product fixture ONLY. Explicit registration of a disposable
// fixture DB enables the draft; no configured/live Worker or route uses this.
import { createOrdinaryBattlePersistence } from './ordinary-battle-persistence.mjs';
const fixtures=new WeakMap();
import {planNamedFixtureNpcVotes} from './ordinary-npc-style-judges.local.mjs';
export function registerScopedOrdinaryFixture(db,persistence,now,{namedJudgeRoster,paidPersonal=false,paidViewerMixed=false,combinedPaidVotes=false}={}){
 if(namedJudgeRoster!==undefined&&!Array.isArray(namedJudgeRoster))throw TypeError("named fixture roster must be an array");
 if(paidPersonal&&!Array.isArray(namedJudgeRoster))throw TypeError("paid fixture needs ordinary roster");
 if(paidViewerMixed&&!paidPersonal)throw TypeError("mixed fixture requires paid personal owner");
 if(combinedPaidVotes&&!paidViewerMixed)throw TypeError("combined fixture requires both existing paid game modes");
 const accountingTime=nativeNow=>persistence.dailyRepUtcDraft===true?nativeNow:now();
 fixtures.set(db,{scopedOrdinary:true,runNativeTransition:(stmt,state,nativeNow)=>persistence.runNativeTransition(stmt,state,accountingTime(nativeNow)),
 runNativeVoteClose:async(stmts,id,winner,rows,nativeNow)=>{
   let payment;
   if(combinedPaidVotes){
    const plan=await readCombinedPaidVoteMode(db,id);
    if(!plan||!Array.isArray(rows)||rows.length+plan.viewers.length!==7)throw Error('Combined ordinary paid vote unavailable');
    payment=plan.viewers.length?{namedRows:rows,viewerRows:plan.viewers}:rows;
   }else payment=paidViewerMixed?{namedRows:rows,viewerRows:await readPaidViewers(db,id)}:paidPersonal?rows:null;
   return persistence.runNativeVoteClose(stmts,id,winner,accountingTime(nativeNow),payment);
 },
 paidPersonal,paidViewerMixed,combinedPaidVotes,
 namedJudgeRoster:Array.isArray(namedJudgeRoster)?Object.freeze(namedJudgeRoster.map(p=>Object.freeze({id:p.id,npc:p.npc,role:p.role}))):undefined});
}
async function readPaidViewers(db,voteId){
 const rows=(await db.prepare(
   'SELECT c.person_id AS personId,c.actor_id AS viewerId,c.choice,c.gross,c.participation_rep AS participationRep,c.plan_version AS planVersion FROM ordinary_draft_viewer_vote_charge c JOIN gameplay_social_ballots b ON b.vote_id=c.vote_id AND b.person_id=c.person_id AND b.choice=c.choice WHERE c.vote_id=? ORDER BY c.person_id'
 ).bind(voteId).all()).results;
 return rows;
}
// Opt-in fictional combined game: select the already-existing settlement
// from the actual saved ordinary participants and counted paid viewer receipts.
// Does not add votes or change who may vote.
async function readCombinedPaidVoteMode(db,voteId){
 const row=await db.prepare(`SELECT b.state_json AS state,
  (SELECT COUNT(*) FROM gameplay_social_ballots ballot WHERE ballot.vote_id=v.vote_id) AS humanCount
  FROM gameplay_social_votes v JOIN ordinary_draft_battle_scope s ON s.battle_id=v.battle_id
  JOIN gameplay_battles b ON b.battle_id=s.battle_id WHERE v.vote_id=?`).bind(voteId).first();
 if(!row)return null;
 const state=JSON.parse(row.state),a=state.participants?.A,b=state.participants?.B;
 if(a?.role!=='citizen'||!['citizen','crowd'].includes(b?.role))return null;
 const viewers=await readPaidViewers(db,voteId);
 if(row.humanCount!==viewers.length||viewers.length>1||b.role==='crowd'&&viewers.length!==0)return null;
 return {viewers};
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
  if(inputs.usedSlots.size!==0||previous.results?.length)return {error:'paid personal fixture requires fresh NPCs'};
  if(fixture.combinedPaidVotes){
   const plan=await readCombinedPaidVoteMode(db,voteId);
   if(!plan||inputs.quorum!==7||plan.viewers.length+inputs.missing!==7)return {error:'combined ordinary voter receipts unavailable'};
  }else if(fixture.paidViewerMixed){
   const viewers=await readPaidViewers(db,voteId);
   if(inputs.quorum!==7||viewers.length!==1||viewers.length+inputs.missing!==7)return {error:'paid mixed voter receipts unavailable'};
  }else if(inputs.missing!==7)return {error:'paid personal fixture requires seven fresh NPCs'};
  const funded=(await db.prepare("SELECT actor_id FROM ordinary_draft_progress WHERE role='crowd' AND points>0").all()).results;
  const ids=new Set(funded.map(x=>x.actor_id));roster=roster.filter(p=>ids.has(p.id));
 }
 return planNamedFixtureNpcVotes({...inputs,roster,state:JSON.parse(row.state_json),existingNpcIds:(previous.results||[]).map(x=>x.ordinary_npc_id)});
}
export function registerOrdinaryJointFixture(db,config){fixtures.set(db,createOrdinaryBattlePersistence(db,config));}
export function hasScopedOrdinaryFixture(db){return fixtures.get(db)?.scopedOrdinary===true;}
export async function runJointFixtureTransition(db,statement,state,nativeNow){
 const persistence=fixtures.get(db);
 return persistence?persistence.runNativeTransition(statement,state,nativeNow):statement.run();
}
export async function runJointFixtureVoteClose(db,nativeStatements,voteId,winner,namedRows=null,nativeNow){
 const persistence=fixtures.get(db);
 return persistence?persistence.runNativeVoteClose(nativeStatements,voteId,winner,namedRows,nativeNow):db.batch(nativeStatements);
}
