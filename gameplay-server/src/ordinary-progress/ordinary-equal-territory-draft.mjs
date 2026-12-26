// Pure equal-rank ordinary territory rule for the disposable network draft.
// The current rank comes from the saved profile; the existing matrix is the
// authority for the territory. Unequal invitations remain outside this slice.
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
export function ordinaryEqualTerritoryNpc(citizen,npc,checkPair){
 if(!citizen||!npc||citizen.role!=='citizen'||npc.role!=='crowd'||typeof checkPair!=='function')return null;
 let a,b;try{a=ordinaryAllowedColorsByInfluence(citizen.influence)[0];b=ordinaryAllowedColorsByInfluence(npc.influence)[0];}catch{return null;}
 if(a!==b||checkPair(citizen.territory_id,a,b,'player',false,false)?.ok!==true)return null;
 return Object.freeze({territoryId:citizen.territory_id,color:a});
}
