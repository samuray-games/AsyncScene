// Isolated presentation edge; not loaded by the game. The official ordinary
// server-owned gameplay source/mode is not yet delivered to the topbar.
// No reads of global State, transport, DOM writes, or mode inference.
const counters=Object.freeze({mePoints:'points',meRep:'rep',meWins:'wins',meInfluence:'influence'});
const known=value=>Number.isSafeInteger(value)&&value>=0;

export function ordinaryTopbarPresentation(mode,canonical){
 // In the established ordinary local mode, the original renderer remains
 // authoritative (including current cap/weekly/delta behavior).
 if(mode==='ordinary-local')return {kind:'delegate_local'};
 // Never interpret a flag for the rankless social pilot as full ordinary
 // server-owned gameplay. The future owner must explicitly supply the mode.
 if(mode!=='server-owned')return {kind:'mode_unavailable'};
 const data=canonical?.kind==='available'?canonical.progress:null;
 const complete=!!data&&Object.values(counters).every(field=>known(data[field]));
 return {
  kind:complete?'canonical':'canonical_unavailable',
  textById:Object.fromEntries(Object.entries(counters).map(([id,field])=>[id,complete?String(data[field]):'—'])),
  // Existing local hints/deltas must not be called or retained in the
  // canonical mode. Actual canonical weekly/cap display is a subsequent
  // business binding, never a read of local state in this branch.
  useLocalDerived:false
 };
}
