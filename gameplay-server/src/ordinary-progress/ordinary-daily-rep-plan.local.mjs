// Pure offline parity plan; caller owns canonical receipt, day, funding and accounting.
export function planDailyRep({dayKey,lastAttemptDay,completionAlreadyApplied,completedPersonal,outcome,poolRep,transferAllowed}={}) {
 const key=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const [y,m,d]=v.split('-').map(Number);const days=[31,(y%4===0&&(y%100!==0||y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31];return y>0&&m>=1&&m<=12&&d>=1&&d<=days[m-1];};
 if(completionAlreadyApplied===true) return {kind:'none',reason:'already_applied',amount:0};
 if(completionAlreadyApplied!==false||typeof completedPersonal!=='boolean') return {kind:'uncomputed'};
 if(!completedPersonal) return {kind:'none',reason:'not_completed_personal',amount:0};
 if(!['win','lose','draw'].includes(outcome)||!key(dayKey)||!(lastAttemptDay===null||key(lastAttemptDay))) return {kind:'uncomputed'};
 if(lastAttemptDay===dayKey) return {kind:'none',reason:'same_day',amount:0};
 // A reversed clock / reordered day is not given a novel rule.
 if(lastAttemptDay!==null&&lastAttemptDay>dayKey) return {kind:'uncomputed'};
 if(!Number.isSafeInteger(poolRep)||poolRep<0) return {kind:'uncomputed'};
 if(transferAllowed!==true) return {kind:'uncomputed'};
 if(poolRep===0) return {kind:'attempt',dayKey,amount:0,poolAfter:0,reason:'insufficient_rep'};
 return {kind:'attempt',dayKey,amount:1,poolAfter:poolRep-1,reason:'rep_daily_bonus'};
}
