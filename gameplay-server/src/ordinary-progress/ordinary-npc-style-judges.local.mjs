// Ordinary gameplay draft: named style preferences only.
// The application owns the actual crowd, voter eligibility, seven-vote
// selection, timeline, and native ballot persistence. This module does not
// create voters, select a quorum, submit votes, or decide a winner.
const PROFILES=Object.freeze({
  npc_hot:Object.freeze([2,-1]),
  npc_meme:Object.freeze([0,2]),
  npc_rin:Object.freeze([0,-2]), // serious: dislikes mockery
  npc_troll:Object.freeze([1,2]),
  npc_weak:Object.freeze([-2,0]),
  npc_sad:Object.freeze([-1,0]),
  npc_veteran:Object.freeze([-1,-1])
});
const score=(profile,moves)=>{
  const a=["N","P","T"].indexOf(moves?.attackType);
  const d=["S","C","G"].indexOf(moves?.defenseType);
  if(a<0||d<0)return null;
  return profile[0]*[2,0,0][a]+profile[0]*[-2,0,2][d]+profile[1]*[0,0,2][a];
};
// null means use the already existing vote rule; it is not an abstention,
// a stored ballot, or permission to invent a replacement judge.
export function ordinaryNpcStyleChoice(npc,a,b){
  if(npc?.npc!==true||npc.role!=="crowd"||!Object.hasOwn(PROFILES,npc.id))return null;
  const profile=PROFILES[npc.id],x=score(profile,a),y=score(profile,b);
  return x==null||y==null||x===y?null:x>y?"A":"B";
}
export const ordinaryCharacterJudgeIds=Object.freeze(Object.keys(PROFILES));

// Only used by the explicit disposable ordinary fixture registration. The
// existing native close owner still counts, writes, and settles its own rows.
export async function planNamedFixtureNpcVotes({roster,state,quorum,missing,usedSlots,existingNpcIds,fallbackChoice}){
  if(quorum!==7||!Array.isArray(roster)||!Array.isArray(existingNpcIds)||existingNpcIds.some(x=>typeof x!=="string"||!x))return {error:"ordinary named fixture requires seven and named prior rows"};
  const a=state?.participants?.A?.id,b=state?.participants?.B?.id;
  const moveA=state?.commits?.A?.selection,moveB=state?.commits?.B?.selection;
  const validMove=x=>["N","P","T"].includes(x?.attackType)&&["S","C","G"].includes(x?.defenseType);
  if(!a||!b||a===b||!validMove(moveA)||!validMove(moveB))return {error:"ordinary named fixture requires the actual saved revealed moves"};
  const seen=new Set(),eligible=[];
  for(const p of roster){
    if(p?.npc!==true||p.role!=="crowd"||typeof p.id!=="string"||!p.id||p.id===a||p.id===b)continue;
    if(seen.has(p.id))return {error:"ordinary named fixture roster duplicate"};
    seen.add(p.id);eligible.push(p);
  }
  const usedIds=new Set(existingNpcIds);
  if(usedSlots.size!==existingNpcIds.length||usedIds.size!==existingNpcIds.length||existingNpcIds.some(id=>!seen.has(id)))return {error:"ordinary named fixture prior roster invalid"};
  const available=eligible.filter(p=>!usedIds.has(p.id)).sort((a,b)=>Number(Object.hasOwn(PROFILES,b.id))-Number(Object.hasOwn(PROFILES,a.id)));
  if(!Number.isInteger(missing)||missing<0||missing>available.length)return {error:"ordinary named fixture has insufficient distinct voters"};
  const rows=[];
  for(let slot=1;slot<=quorum&&rows.length<missing;slot++){
    if(usedSlots.has(slot))continue;
    const p=available[rows.length];
    const choice=ordinaryNpcStyleChoice(p,moveA,moveB)??await fallbackChoice(slot);
    if(choice!=="A"&&choice!=="B")return {error:"ordinary named fixture fallback invalid"};
    rows.push({slot,choice,npcId:p.id});
  }
  return rows.length===missing?{rows}:{error:"ordinary named fixture slot mismatch"};
}
