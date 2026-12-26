// Pure ordinary business projection from the one canonical progress snapshot.
// The caller supplies an already-known actor ID, not a lookup of another profile.
// Offline draft only; this has no routing, identity lookup or state mutation.
const validCounter=value=>Number.isSafeInteger(value)&&value>=0;
const unavailable=()=>({kind:'unavailable'});

export function projectOrdinaryPlayerProgress(snapshot,actorId){
 if(typeof actorId!=='string'||!actorId||!Array.isArray(snapshot?.players))return unavailable();
 const rows=snapshot.players.filter(row=>row?.actorId===actorId);
 if(rows.length!==1)return unavailable();
 const [{role,points,rep,wins,influence}]=rows;
 if(!['citizen','crowd'].includes(role)||![points,rep,wins,influence].every(validCounter))return unavailable();
 const gained=snapshot.localWeekly&&Object.hasOwn(snapshot.localWeekly,actorId)?snapshot.localWeekly[actorId]:null;
 const startAt=snapshot.localWeekStart&&Object.hasOwn(snapshot.localWeekStart,actorId)?snapshot.localWeekStart[actorId]:null;
 // A legacy snapshot can have the four balances without known weekly anchor.
 // Do not infer a weekly reset or birthday from the displayed counters.
 const weekly=validCounter(gained)&&validCounter(startAt)?{gained,startAt}:null;
 return {kind:'available',progress:{points,rep,wins,influence,weekly}};
}
