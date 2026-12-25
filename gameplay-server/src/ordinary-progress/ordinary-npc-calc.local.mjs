// Isolated game-calculation draft for fictional ordinary NPCs only.
// No database, routes or production integration. Shared pure game helpers
// are the only source of the amounts and conversion thresholds.
import battle from './shared_ordinary_battle_calc.mjs';
import {networkRepToneDelta} from './network-rep-color.local.mjs';
import {getWinProgressThreshold,getRepRewardForWinThreshold} from './ordinary-win-progress.local.mjs';
import * as conversion from './conversion_core.mjs';
import { npcSoftCapP90,npcTaxAmount } from './ordinary-tax-core.local.mjs';
import { rollInfluenceWeek } from './weekly_roll.mjs';

export function calculateLocalNpcResult({battleId,recognizedOutcome,actors,colors,selections,pointRules,repConfig,progV2,worldNpcPoints,taxRules,nowMs}) {
  const players=actors.map(p=>({...p}));
  const log=[];
  const world=new Map(Object.entries(worldNpcPoints));
  if(recognizedOutcome==='DRAW') return {players,log};
  if(!['A_WIN','B_WIN'].includes(recognizedOutcome)) return null;
  const wi=recognizedOutcome==='A_WIN'?0:1, li=1-wi;
  const winner=players[wi],loser=players[li];
  const {take,richExtra}=battle.decisivePointsTake(loser.points,pointRules);
  function pointTransfer(amount,reason){
    if(!amount)return;
    const before=winner.points, cap=npcSoftCapP90([...world.values()],taxRules.fallback);
    loser.points-=amount;winner.points+=amount;
    log.push([loser.id,winner.id,amount,reason,'points']);
    const tax=winner.role==='citizen'?0:npcTaxAmount(before,cap,taxRules.rate);
    if(tax){winner.points-=tax;log.push([winner.id,'worldBank',tax,'npc_activity_tax','points']);}
    if(world.has(loser.id))world.set(loser.id,loser.points);if(world.has(winner.id))world.set(winner.id,winner.points);
  }
  pointTransfer(take,'battle_win_take');
  pointTransfer(richExtra,'battle_rich_loss_extra');
  const toneDelta=selections?networkRepToneDelta(selections[wi],selections[li]):battle.toneDelta(colors[wi],colors[li]);
  const {winnerGain,loserDelta}=battle.repFromToneDelta(toneDelta);
  // Follow the existing ordinary effect sequence: REP awards from the existing
  // emitter, conditional penalty, then actual shared conversion helper.
  // Existing rolling week, applied where main applies it: at conversion, with the caller's explicit time.
  function convert(p){if(Number.isSafeInteger(nowMs)){const w=rollInfluenceWeek({weekStartAt:p.weekStart,weeklyInfluenceGained:p.weekly},nowMs);p.weekStart=w.weekStartAt;p.weekly=w.weeklyInfluenceGained;}
    conversion.applyInfluenceConversionLoop(()=>p.rep,()=>conversion.calculateInfluenceRepNeed(p.influence,p.weekly,repConfig,progV2),need=>{p.rep-=need;p.influence++;p.weekly++;});}
  function award(p,amount,reason,source='crowd_pool'){p.rep+=amount;log.push([source,p.id,amount,reason,'rep']);if(p.role==='citizen')convert(p);}
  // Personal-stat progression is scoped to fictional citizen actors. The
  // old ordinary NPC path does not increment wins or earn personal milestones.
  if(winner.role==='citizen'){
    winner.wins++;winner.confirmedWins=(winner.confirmedWins|0)+1;
    const threshold=getWinProgressThreshold(winner.confirmedWins), amount=getRepRewardForWinThreshold(threshold);
    winner.winAwards=[...(winner.winAwards||[])];
    if(amount>0&&!winner.winAwards.includes(threshold)){award(winner,amount,'rep_win_progress_threshold','rep_emitter');winner.winAwards.push(threshold);}
  }
  if(winnerGain>0)award(winner,winnerGain,'rep_battle_win_delta');
  if(loserDelta>0)award(loser,loserDelta,'rep_battle_lose_delta');
  else if(loser.rep>=-loserDelta&&loserDelta<0){loser.rep+=loserDelta;log.push([loser.id,'crowd_pool',-loserDelta,'rep_battle_lose_delta','rep']);if(loser.role==='citizen')convert(loser);}
  for(const p of [winnerGain>0?winner:null,loserDelta>0?loser:null])if(p&&p.role!=='citizen')convert(p);
  return {players,log};
}
