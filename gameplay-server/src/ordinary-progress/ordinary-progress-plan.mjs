// Repository-ready pure ordinary product draft; not a Worker route, storage,
// migration or live transaction. It consumes an already completed game fact.
import { calculateLocalNpcResult } from './ordinary-npc-calc.local.mjs';

// Same source-only REP emission rule as the existing state.js transferRep.
// Daily pool and all points accounts remain finite. Incoming transfers to
// crowd_pool remain ordinary credits; the ledger retains the emission row.
export function isOrdinaryRepEmitter(sourceId,currency){
 return currency==='rep'&&(sourceId==='rep_emitter'||sourceId==='crowd_pool');
}

// Extracted from the reviewed offline settlement adapter. The fixture's
// persistence belongs to its caller, not to this portable calculator.
export function planOrdinaryFinishedProgress(state,previous,config){
  if(state.phase!=='final'||!['A_WIN','B_WIN','DRAW'].includes(state.recognizedOutcome))return {kind:'not_final'};
  const final=state.events.find(e=>e.type==='battle.finalized');
  if(!final||final.eventId!==state.battleId+':final')return {kind:'not_final'};
  return buildProgressPlan(state,state.recognizedOutcome,previous,config);
}
export function planOrdinaryClosedVoteProgress(state,recorded,previous,config){
  if(state.phase!=='revealed'||state.socialOutcome!=='PENDING')return {kind:'not_final'};
  if(!recorded||recorded.phase!=='final'||recorded.battleId!==state.battleId||recorded.version!==state.version||
    !['A_WIN','B_WIN','DRAW'].includes(recorded.recognizedOutcome))return {kind:'not_final'};
  return buildProgressPlan(state,recorded.recognizedOutcome,previous,config);
}
function buildProgressPlan(state,recognizedOutcome,previous,config){
  const participants=[state.participants.A,state.participants.B];
  const selections=[state.commits.A.selection,state.commits.B.selection];
  if(!participants.every(p=>['crowd','citizen'].includes(p.role))||
     !selections.every(s=>['y','o','r'].includes(s.attackColor)&&['y','o','r'].includes(s.defenseColor)))return {kind:'outside_ordinary_draft'};
  if(previous.settled.includes(state.battleId))return {kind:'replayed'};
  const actorIds=participants.map(p=>p.id);
  const actors=actorIds.map(id=>{
    const row=previous.players.find(p=>p.actorId===id);
    if(!row)throw Error('Ordinary participant progress not available');
    const {actorId,role,...p}=row;
    return {id,...p,role,weekly:previous.localWeekly[id]||0,weekStart:previous.localWeekStart?.[id]||0,...(role==='citizen'?{winAwards:previous.localWinAwards?.[id]||[],confirmedWins:Object.values(previous.localRecognizedWins||{}).filter(winnerId=>winnerId===id).length}:{} )};
  });
  const worldNpcPoints=Object.fromEntries(previous.players.filter(p=>p.role==='crowd').map(p=>[p.actorId,p.points]));
  const computed=calculateLocalNpcResult({battleId:state.battleId,recognizedOutcome,actors,selections,worldNpcPoints,...config});
  const nativeProgress=computed.players.map(({id,weekly,weekStart,winAwards,confirmedWins,...p})=>({actorId:id,...p}));
  return {kind:'planned',result:{version:'ordinary-local-native-v1',battleId:state.battleId,
    nativeLog:computed.log.map(([sourceId,targetId,amount,reason,currency])=>({battleId:state.battleId,sourceId,targetId,amount,reason,currency})),
    nativeProgress,localWeekly:Object.fromEntries(computed.players.map(p=>[p.id,p.weekly])),
    ...(Number.isSafeInteger(config?.nowMs)?{localWeekStart:Object.fromEntries(computed.players.map(p=>[p.id,p.weekStart||0]))}:{}),
    localWinAwards:Object.fromEntries(computed.players.filter(p=>p.role==='citizen').map(p=>[p.id,p.winAwards||[]])),
    localRecognizedWins:recognizedOutcome==='A_WIN'&&actors[0].role==='citizen'?{[state.battleId]:actors[0].id}:recognizedOutcome==='B_WIN'&&actors[1].role==='citizen'?{[state.battleId]:actors[1].id}:{}}};
}
