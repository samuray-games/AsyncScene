// Isolated business preparation for canonical NPC-vs-NPC event votes only.
// The actual personal-battle owner uses a different payment path. The NPC-event game already charges base 1,
// doubles prices above 20 points, and moves up to one point to the existing
// world bank until its soft cap. No vote, receipt, or balance is written here.
import {npcSoftCapP90,npcTaxAmount} from './ordinary-tax-core.local.mjs';
const nativeMoney=n=>Number.isInteger(n)&&n>=0&&n<=0x7fffffff;
export function planOrdinaryNpcVotePayment(points,worldBankPoints) {
  if(!nativeMoney(points)||!nativeMoney(worldBankPoints))
    return {kind:'unavailable'};
  const gross=points>20?2:1;
  if(points<gross)return {kind:'insufficient'};
  const tax=worldBankPoints<20?1:0;
  return {kind:'planned',gross,tax,net:gross-tax};
}

// One canonical NPC-event crowd settlement plan, consuming *only* the owner’s
// already paid and counted ordinary vote receipts and confirmed outcome.
// Payment uses the balance at each vote; the live world can change between
// votes. Closing never re-charges or recalculates these prior payments.
// Personal-battle crowd settlement intentionally does not use this plan.
export function planOrdinaryNpcEventCrowd({battleId,participants,npcs,worldBankPoints,poolPoints,votes,outcome,taxRules}) {
  const invalid=()=>({kind:'unavailable'});
  if(typeof battleId!=='string'||!battleId||!Array.isArray(participants)||participants.length!==2||participants[0]===participants[1]||
     !Array.isArray(npcs)||!Array.isArray(votes)||votes.length!==7||!nativeMoney(worldBankPoints)||!nativeMoney(poolPoints)||
     !['A_WIN','B_WIN','DRAW'].includes(outcome)||!nativeMoney(taxRules?.fallback)||!Number.isFinite(taxRules?.rate)||taxRules.rate<0)return invalid();
  const world=new Map();
  for(const row of npcs){
    if(typeof row?.id!=='string'||!row.id||world.has(row.id)||!nativeMoney(row.points)||!nativeMoney(row.rep))return invalid();
    world.set(row.id,{...row});
  }
  if(participants.some(id=>world.get(id)?.role!=='crowd'))return invalid();
  const poolId=`crowd:${battleId}`,bankId='worldBank',ledger=[],receipts=[];let bank=worldBankPoints,pool=poolPoints;
  const seen=new Set();
  const log=(from,to,amount,reason,currency='points')=>ledger.push({from,to,amount,reason,currency});
  for(const v of votes){
    const p=world.get(v?.npcId);
    if(!p||p.role!=='crowd'||participants.includes(p.id)||seen.has(p.id)||!['A','B'].includes(v.side)||
       ![1,2].includes(v.gross)||![0,1].includes(v.tax)||v.net!==v.gross-v.tax)return invalid();
    seen.add(p.id);
    receipts.push({npcId:p.id,side:v.side,gross:v.gross,tax:v.tax,net:v.net});
  }
  if(receipts.reduce((sum,r)=>sum+r.net,0)!==pool)return invalid();
  const fromPool=(id,n,reason)=>{
    if(n<=0)return;
    const p=world.get(id),before=p.points;
    const cap=npcSoftCapP90([...world.values()].map(p=>p.points),taxRules.fallback);
    pool-=n;p.points+=n;log(poolId,id,n,reason);
    const activityTax=npcTaxAmount(before,cap,taxRules.rate);
    if(activityTax){p.points-=activityTax;bank+=activityTax;log(id,bankId,activityTax,'npc_activity_tax');}
  };
  const winner=outcome==='A_WIN'?'A':outcome==='B_WIN'?'B':null;
  for(const v of receipts)if(!winner||v.side===winner)
    fromPool(v.npcId,Math.min(1,v.net,pool),winner?'crowd_vote_refund_majority':'crowd_vote_refund');
  const half=Math.floor(pool/2),odd=pool%2;
  fromPool(participants[0],half+(winner!=='B'?odd:0),'crowd_vote_remainder_split_a');
  fromPool(participants[1],half+(winner==='B'?odd:0),'crowd_vote_remainder_split_b');
  if(winner)for(const v of receipts){
    const p=world.get(v.npcId),delta=v.side===winner?2:-2;
    p.rep=Math.max(0,p.rep+delta);
    log('rep_emitter',p.id,delta,delta>0?'rep_crowd_vote_majority':'rep_crowd_vote_minority','rep');
  }
  if(pool!==0||!nativeMoney(bank)||[...world.values()].some(p=>!nativeMoney(p.points)||!nativeMoney(p.rep)))return invalid();
  return {kind:'planned',receipts,ledger,players:[...world.values()],worldBankPoints:bank,poolBalance:pool};
}
