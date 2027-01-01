// A bounded fictional rehearsal entry for an explicitly configured disposable
// dataset. No scheduler registration, arbitrary command, live resource or HTTP
// route. The deployed operator would separately authorize exact timer slots.
export const NPC_REHEARSAL_IDS=Object.freeze({
 direct:'b2000000-0000-4000-8000-000000000001',
 draw:'b2000000-0000-4000-8000-000000000002'
});
const timestamp=s=>typeof s==='string'&&/^\d{13}$/.test(s)?Number(s):null;
export function readNpcRehearsalWindow(env){
 if(env?.ORDINARY_STAGING_NPC_REHEARSAL!=='fictional-one-rehearsal-v2')return null;
 const start=timestamp(env.ORDINARY_STAGING_NPC_START_MS),close=timestamp(env.ORDINARY_STAGING_NPC_CLOSE_MS);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(close)||close-start<180000||close-start>3600000)return null;
 return {start,close};
}
export async function runNpcRehearsalSlot(worker,event,env,now){
 const window=readNpcRehearsalWindow(env);
 if(!window||!Number.isSafeInteger(event?.scheduledTime)||![window.start,window.close].includes(event.scheduledTime))return {kind:'not_fixture_slot'};
 const at=now();
 if(!Number.isSafeInteger(at)||at<event.scheduledTime||at-event.scheduledTime>120000)return {kind:'outside_fixture_window'};
 if(event.scheduledTime===window.close){
  return {kind:'close',draw:await worker.closeOrdinaryNpcEvent(NPC_REHEARSAL_IDS.draw)};
 }
 const pickPair=ids=>()=>ids.shift();
 // One known native direct exchange and a genuine same-color draw, to test
 // both ordinary paths. The existing cycle runner chooses/validates actors.
 const direct=await worker.runOrdinaryNpcCycleOnce({battleId:NPC_REHEARSAL_IDS.direct,pickPair:pickPair(['npc_veteran','npc_weak']),pickMove:()=>0});
 const draw=await worker.runOrdinaryNpcCycleOnce({battleId:NPC_REHEARSAL_IDS.draw,pickPair:pickPair(['npc_rin','npc_sad']),pickMove:()=>0});
 return {kind:'start',direct,draw};
}
