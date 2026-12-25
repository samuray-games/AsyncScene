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
