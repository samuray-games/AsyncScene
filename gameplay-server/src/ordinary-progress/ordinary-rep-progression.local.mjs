// Disposable ordinary game draft, same pure REP/weekly helpers as the
// approved participant code. No storage, identity, route or payment.
import {calculateInfluenceRepNeed,applyInfluenceConversionLoop} from './conversion_core.mjs';
import {rollInfluenceWeek} from './weekly_roll.mjs';
export function convertOrdinaryRep(player,{repConfig,progV2,nowMs}){
 if(Number.isSafeInteger(nowMs)){
  const week=rollInfluenceWeek({weekStartAt:player.weekStart,weeklyInfluenceGained:player.weekly},nowMs);
  player.weekStart=week.weekStartAt;player.weekly=week.weeklyInfluenceGained;
 }
 applyInfluenceConversionLoop(()=>player.rep,()=>calculateInfluenceRepNeed(player.influence,player.weekly,repConfig,progV2),need=>{player.rep-=need;player.influence++;player.weekly++;});
}
export function planOrdinaryVotingRep(before,delta,config){
 if(!before||[before.rep,before.influence,before.weekly,before.weekStart].some(x=>!Number.isSafeInteger(x)||x<0)||![1,2,-2].includes(delta)||!Number.isSafeInteger(config?.nowMs))return null;
 const after={...before,rep:Math.max(0,before.rep+delta)};
 convertOrdinaryRep(after,config);
 if([after.rep,after.influence,after.weekly,after.weekStart].some(x=>!Number.isSafeInteger(x)||x<0))return null;
 return Object.freeze(after);
}
