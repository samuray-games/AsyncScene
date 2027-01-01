// Disposable one-citizen + NPC parity candidate. No live flag or wider human allocation.
import {planDailyRep} from './ordinary-daily-rep-plan.local.mjs';
import {convertOrdinaryRep} from './ordinary-rep-progression.local.mjs';
export function eligibleDailyRep(state,config){
 const a=state?.participants?.A,b=state?.participants?.B;
 return config?.dailyRepUtcDraft===true && a?.role==='citizen' && b?.role==='crowd';
}
export function applyDailyRepToPlan(state,recorded,previous,config,plan){
 if(plan.kind!=='planned'||!eligibleDailyRep(state,config))return plan;
 const actorId=state.participants.A.id, result=plan.result;
 const at=config.nowMs;
 if(!Number.isSafeInteger(at)||at<0||at>8640000000000000)throw Error('Daily REP canonical completion time unavailable');
 const dayKey=new Date(at).toISOString().slice(0,10);
 const pool=previous.players.filter(p=>p.actorId==='daily_pool'&&p.role==='pool');
 const actor=result.nativeProgress.filter(p=>p.actorId===actorId&&p.role==='citizen');
 if(pool.length!==1||actor.length!==1||!Array.isArray(previous.dailyRepAttempts))throw Error('Daily REP snapshot unavailable');
 const last=previous.dailyRepAttempts.filter(a=>a.actorId===actorId).map(a=>a.dayKey).sort().at(-1)??null;
 const outcome=recorded?.recognizedOutcome??state.recognizedOutcome;
 const decision=planDailyRep({dayKey,lastAttemptDay:last,completionAlreadyApplied:false,completedPersonal:true,
  outcome:outcome==='A_WIN'?'win':outcome==='B_WIN'?'lose':'draw',poolRep:pool[0].rep,transferAllowed:true});
 if(decision.kind==='uncomputed')throw Error('Daily REP plan unavailable');
 if(decision.kind!=='attempt')return plan;
 if(decision.amount){
  const p=actor[0], progression={rep:p.rep+1,influence:p.influence,weekly:result.localWeekly[actorId],weekStart:result.localWeekStart?.[actorId]};
  if(Object.values(progression).some(x=>!Number.isSafeInteger(x)||x<0))throw Error('Daily REP progression unavailable');
  convertOrdinaryRep(progression,config);
  Object.assign(p,{rep:progression.rep,influence:progression.influence});
  result.localWeekly[actorId]=progression.weekly; result.localWeekStart[actorId]=progression.weekStart;
  result.nativeLog.push({battleId:state.battleId,sourceId:'daily_pool',targetId:actorId,amount:1,reason:'rep_daily_bonus',currency:'rep'});
 }
 return {...plan,result:{...result,dailyRepAttempt:{actorId,dayKey,battleId:state.battleId,completedAt:at,grossRep:decision.amount}}};
}
