// Disposable ordinary personal-battle fixture only. The local personal
// owner charges the existing price into sink, refunds winning voters from
// the crowd pool, then applies the existing remainder/loser-penalty rules.
// The NPC-vs-NPC event rules are intentionally separate.
import {planOrdinaryClosedVoteProgress} from './ordinary-progress-plan.mjs';
import {planOrdinaryVotingRep} from './ordinary-rep-progression.local.mjs';
import {npcSoftCapP90,npcTaxAmount} from './ordinary-tax-core.local.mjs';
export function planOrdinaryPersonalPaidVote(state,recorded,previous,config,votes){
 const unavailable=()=>({kind:'unavailable'});
 const mixed=!Array.isArray(votes),named=mixed?votes?.namedRows:votes,viewers=mixed?votes?.viewerRows:[];
 if(!Array.isArray(named)||!Array.isArray(viewers)||named.length+viewers.length!==7||mixed&&viewers.length!==1||!['A_WIN','B_WIN'].includes(recorded?.recognizedOutcome)||state.participants.A.role!=='citizen'||!(state.participants.B.role==='citizen'||!mixed&&state.participants.B.role==='crowd'))return unavailable();
 const a=state.participants.A.id,b=state.participants.B.id,w=recorded.recognizedOutcome==='A_WIN'?'A':'B',seen=new Set();
 if([...named,...viewers].filter(v=>v.choice===w).length<4)return unavailable();
 const pool=`crowd:${state.battleId}`,rows=new Map(previous.players.map(p=>[p.actorId,{...p}]));
 if(rows.get(a)?.role!==state.participants.A.role||rows.get(b)?.role!==state.participants.B.role||rows.has(pool)||rows.get('sink')?.role!=='fixture-pool'||rows.get('worldBank')?.role!=='fixture-pool'||rows.size!==previous.players.length)return unavailable();
 const log=[];
 const transfer=(from,to,amount,reason)=>{
  const f=rows.get(from),t=rows.get(to);if(!f||!t||!Number.isSafeInteger(amount)||amount<0||!Number.isSafeInteger(f.points)||!Number.isSafeInteger(t.points)||f.points<amount)return false;
  if(!amount)return true;f.points-=amount;t.points+=amount;
  log.push({battleId:state.battleId,sourceId:from,targetId:to,amount,reason,currency:'points'});return true;
 };
 // Existing native signed ballot charge has already moved coins and +1 REP.
 // Its receipt is immutable; record both effects in the final canonical
 // journal without applying a second balance change.
 for(const v of viewers){
  const p=rows.get(v.viewerId);
  if(!p||p.role!=='citizen'||(v.planVersion!=='rep-v1'&&(p.rep!==1||p.influence!==0||previous.localWeekly[v.viewerId]!==0||previous.localWeekStart?.[v.viewerId]!==0))||v.viewerId!=='ordinary-network-'+v.personId||
     seen.has(v.viewerId)||[a,b].includes(v.viewerId)||!['A','B'].includes(v.choice)||
     ![1,2].includes(v.gross)||v.participationRep!==1)return unavailable();
  seen.add(v.viewerId);
  log.push({battleId:state.battleId,sourceId:v.viewerId,targetId:'sink',amount:v.gross,reason:'crowd_vote_cost',currency:'points',alreadyApplied:true});
  log.push({battleId:state.battleId,sourceId:'rep_emitter',targetId:v.viewerId,amount:1,reason:'rep_crowd_vote_participation',currency:'rep',alreadyApplied:true});
 }
 for(const v of named){
  const p=rows.get(v.npcId);if(!p||p.role!=='crowd'||seen.has(v.npcId)||[a,b].includes(v.npcId)||!['A','B'].includes(v.choice))return unavailable();
  seen.add(v.npcId);const cost=p.points>20?2:1;
  if(!transfer(v.npcId,'sink',cost,'crowd_vote_cost'))return unavailable();
 }
 // Existing battle result and tax logic consumes the world after the paid votes.
 const base=planOrdinaryClosedVoteProgress(state,recorded,{...previous,players:[...rows.values()]},config);
 if(base.kind!=='planned')return base;
 for(const p of base.result.nativeProgress)Object.assign(rows.get(p.actorId),p);
 log.push(...base.result.nativeLog);
 rows.set(pool,{actorId:pool,role:'fixture-pool',points:0,rep:0,wins:0,influence:0});
 if(!transfer('sink',pool,named.length+viewers.length,'crowd_vote_pool_init'))return unavailable();
 const payout=(id,amount,reason)=>{
  const p=rows.get(id),before=p?.points;
  const cap=npcSoftCapP90([...rows.values()].filter(p=>p.actorId.startsWith('npc_')).map(p=>p.points),config.taxRules.fallback);
  if(!transfer(pool,id,amount,reason))return false;
  const tax=amount>0&&p.role==='crowd'?npcTaxAmount(before,cap,config.taxRules.rate):0;
  return !tax||transfer(id,'worldBank',tax,'npc_activity_tax');
 };
 for(const v of named)if(v.choice===w&&!payout(v.npcId,1,'crowd_vote_refund_majority'))return unavailable();
 for(const v of viewers){
  if(v.choice===w&&!payout(v.viewerId,1,'crowd_vote_refund_majority'))return unavailable();
  const p=rows.get(v.viewerId),delta=v.choice===w?2:-2;
  if(v.planVersion==='rep-v1'){
   const progress=planOrdinaryVotingRep({rep:p.rep,influence:p.influence,weekly:previous.localWeekly[v.viewerId],weekStart:previous.localWeekStart?.[v.viewerId]},delta,config);
   if(!progress)return unavailable();
   Object.assign(p,{rep:progress.rep,influence:progress.influence});
   base.result.localWeekly[v.viewerId]=progress.weekly;
   if(base.result.localWeekStart)base.result.localWeekStart[v.viewerId]=progress.weekStart;
   base.result.nativeProgress.push({actorId:v.viewerId,role:p.role,points:p.points,rep:p.rep,wins:p.wins,influence:p.influence});
  }else p.rep=Math.max(0,p.rep+delta);
  log.push({battleId:state.battleId,sourceId:'rep_emitter',targetId:v.viewerId,amount:delta,reason:delta>0?'rep_crowd_vote_majority':'rep_crowd_vote_minority',currency:'rep'});
 }
 const remainder=rows.get(pool).points;
 // The signed citizen is always native A; the existing create receipt
 // marks an incoming NPC as the actual attacker for the local game rule.
 const incoming=state.ordinaryIncomingNpc===true;
 if(incoming&&state.participants.B.role!=='crowd')return unavailable();
 const attacker=incoming?b:a,defender=incoming?a:b;
 const loser=w==='A'?b:a,winner=w==='A'?a:b;
 if(winner===attacker){
  if(!payout(attacker,remainder,'crowd_vote_remainder_win'))return unavailable();
 }else{
  const hi=Math.ceil(remainder/2),lo=remainder-hi;
  if(!payout(defender,hi,'crowd_vote_remainder_split_defender')||!payout(attacker,lo,'crowd_vote_remainder_split_attacker'))return unavailable();
 }
 if(rows.get(loser).points>=2&&!transfer(loser,winner,2,'crowd_vote_loser_penalty'))return unavailable();
 if(rows.get(pool).points!==0)return unavailable();
 return {kind:'planned',result:{...base.result,nativeLog:log,nativeProgress:base.result.nativeProgress.map(p=>({...p,points:rows.get(p.actorId).points})),newCrowdPool:pool}};
}
