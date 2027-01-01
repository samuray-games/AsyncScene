// Internal ordinary NPC witness memory. The existing canonical result and
// actual named ballot own this fact; there is no second memory/event store.
// The caller is an internal fictional NPC runtime, never an HTTP identity.
import {createOrdinaryNpcWitnessHistoryDraft} from './ordinary-event-history-draft.mjs';

export function createOrdinaryNpcWitnessFactDraft(db,options){
 const history=createOrdinaryNpcWitnessHistoryDraft(db,options);
 return async function readOwnWitnessFact(npcId){
  const [fact]=await history(npcId);
  if(!fact||!fact.voteId||fact.mechanicalOutcome!=='DRAW'||
    !['A','B'].includes(fact.witnessedChoice)||
    !['A_WIN','B_WIN','DRAW'].includes(fact.recognizedOutcome))return null;
  const names=fact.participants;
  if(!names||!['A','B'].every(side=>typeof names[side]==='string'&&names[side].trim()))return null;
  const end=fact.recognizedOutcome==='DRAW'?'спор закончился вничью':
   'итог — победа @'+names[fact.recognizedOutcome==='A_WIN'?'A':'B'];
  return Object.freeze({
   eventId:fact.eventId,messageId:fact.eventId+':witness-reaction:'+npcId,
   speakerId:npcId,completedAt:fact.completedAt,
   statement:'мой голос был за @'+names[fact.witnessedChoice]+', '+end
  });
 };
}
