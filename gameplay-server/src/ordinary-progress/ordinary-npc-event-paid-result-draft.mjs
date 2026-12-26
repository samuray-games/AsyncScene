// Draft ordinary NPC event calculation: same existing NPC-event payment and
// closing policy, THEN existing decisive battle consequences. It does not
// write a ballot or provide a vote owner, identity, public route, or timer.
import {planOrdinaryNpcVotePayment,planOrdinaryNpcEventCrowd} from './ordinary-npc-vote-payment.local.mjs';
import {planOrdinaryClosedVoteProgress} from './ordinary-progress-plan.mjs';

export function planOrdinaryNpcEventPaidResult(state,recorded,previous,config,named){
 const unavailable=()=>({kind:'unavailable'});
 const a=state?.participants?.A,b=state?.participants?.B;
 if(a?.role!=='crowd'||b?.role!=='crowd'||a.id===b.id||state.phase!=='revealed'||state.mechanicalOutcome!=='DRAW'||
  state.socialVoteTrigger!=='DRAW'||state.socialOutcome!=='PENDING'||!Array.isArray(named)||named.length!==7||
  !Array.isArray(previous?.players)||!Array.isArray(previous.settled))return unavailable();
 if(previous.settled.includes(state.battleId))return {kind:'replayed'};
 const winner=named.filter(r=>r?.choice==='A').length>=4?'A':'B';
 if(recorded?.battleId!==state.battleId||recorded.version!==state.version||recorded.phase!=='final'||recorded.recognizedOutcome!==winner+'_WIN')return unavailable();
 const rows=new Map(previous.players.map(p=>[p.actorId,{...p}])),pool='crowd:'+state.battleId,bank=rows.get('worldBank');
 if(rows.size!==previous.players.length||!bank||rows.has(pool)||rows.get(a.id)?.role!=='crowd'||rows.get(b.id)?.role!=='crowd')return unavailable();
 const seen=new Set(),receipts=[],nativeLog=[];
 let poolPoints=0;
 const log=(from,to,amount,reason,currency='points')=>{if(amount)nativeLog.push({battleId:state.battleId,sourceId:from,targetId:to,amount,reason,currency});};
 // When the existing owner counts the seven NPCs in one closure transaction,
 // these are the payments in its actual ballot order, not personal-battle fees.
 for(const v of named){
  const p=rows.get(v?.npcId);
  if(!p||p.role!=='crowd'||seen.has(v.npcId)||[a.id,b.id].includes(v.npcId)||!['A','B'].includes(v.choice))return unavailable();
  const paid=planOrdinaryNpcVotePayment(p.points,bank.points);
  if(paid.kind!=='planned')return unavailable();
  seen.add(v.npcId);
  receipts.push({npcId:v.npcId,side:v.choice,gross:paid.gross,tax:paid.tax,net:paid.net});
  p.points-=paid.gross;bank.points+=paid.tax;poolPoints+=paid.net;p.rep+=1;
  log(p.actorId,'worldBank',paid.tax,'world_tax_in');
  log(p.actorId,pool,paid.net,'crowd_vote_cost');
  log('rep_emitter',p.actorId,1,'rep_crowd_vote_participation','rep');
 }
 const npcs=[...rows.values()].filter(p=>p.actorId.startsWith('npc_')).map(p=>({...p,id:p.actorId}));
 const crowd=planOrdinaryNpcEventCrowd({battleId:state.battleId,participants:[a.id,b.id],npcs,
  worldBankPoints:bank.points,poolPoints,votes:receipts,outcome:recorded.recognizedOutcome,taxRules:config?.taxRules});
 if(crowd.kind!=='planned'||crowd.poolBalance!==0)return unavailable();
 for(const p of crowd.players){const row=rows.get(p.id);row.points=p.points;row.rep=p.rep;}
 bank.points=crowd.worldBankPoints;
 for(const l of crowd.ledger)log(l.from,l.to,l.amount,l.reason,l.currency);
 // The local event owner applies crowd payout/REP before the actual ordinary
 // winner/loser calculation. Use the now-updated world, not the original cash.
 const base=planOrdinaryClosedVoteProgress(state,recorded,{...previous,players:[...rows.values()]},config);
 if(base.kind!=='planned')return base;
 return {kind:'planned',receipts,result:{...base.result,newCrowdPool:pool,nativeLog:[...nativeLog,...base.result.nativeLog]}};
}
