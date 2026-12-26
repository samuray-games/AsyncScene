// Pure equal-rank ordinary territory rule for the disposable network draft.
// The current rank comes from the saved profile; the existing matrix is the
// authority for the territory. Human consent and incoming unequal invitations remain outside this slice.
import {ordinaryAllowedColorsByInfluence} from './ordinary-network-entry.mjs';
export function ordinaryEqualTerritoryPair(a,b,checkPair){
 if(!a||!b||a.role!=='citizen'||b.role!=='citizen'||
    a.territory_id!==b.territory_id||typeof checkPair!=='function')return null;
 let ca,cb;
 try{ca=ordinaryAllowedColorsByInfluence(a.influence)[0];cb=ordinaryAllowedColorsByInfluence(b.influence)[0];}
 catch{return null;}
 if(ca!==cb||checkPair(a.territory_id,ca,cb,'player',false,false)?.ok!==true)return null;
 return Object.freeze({territoryId:a.territory_id,color:ca});
}

// NPCs are common, not a second human territory profile. The citizen's
// existing equal-rank territory rule decides whether this NPC is available.
export function ordinaryEqualTerritoryNpc(citizen,npc,checkPair,allowAdjacentOutgoing=false){
 if(!citizen||!npc||citizen.role!=='citizen'||npc.role!=='crowd'||typeof checkPair!=='function')return null;
 let a,b;try{a=ordinaryAllowedColorsByInfluence(citizen.influence)[0];b=ordinaryAllowedColorsByInfluence(npc.influence)[0];}catch{return null;}
 if(a===b)return checkPair(citizen.territory_id,a,b,'player',false,false)?.ok===true?Object.freeze({territoryId:citizen.territory_id,color:a}):null;
 // Existing local ordinary NPCs accept outgoing challenges from weaker players.
 // Only this explicitly enabled fictional path; never a stronger forced offer.
 if(allowAdjacentOutgoing!==true||!((a==='y'&&b==='o')||(a==='o'&&b==='r'))||
    checkPair(citizen.territory_id,a,b,'player',true,false)?.ok!==true)return null;
 return Object.freeze({territoryId:citizen.territory_id,color:a,npcColor:b});
}
