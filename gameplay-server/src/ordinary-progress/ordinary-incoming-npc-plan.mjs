// Pure policy for one ordinary incoming encounter in the isolated draft.
// Caller supplies an established active session and authoritative current game facts.
// This module never creates a battle, impersonates a player, or writes a ledger.
export const ordinaryIncomingNpcCadence=Object.freeze({minMs:25000,maxMs:55000,opponentCooldownMs:180000});
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const fresh=(now,last,minimum)=>last==null||natural(last)&&last<=now&&now-last>=minimum;
export function planOrdinaryIncomingNpc({activeSession,decisionActive,citizen,npcs,lastGlobalAt,now,lowEconomy,eligibleEqualPair,random=Math.random}={}){
 if(activeSession!==true||decisionActive!==false||!natural(now)||!citizen||citizen.role!=="citizen"||
    !natural(citizen.influence)||!natural(citizen.points)||!Array.isArray(npcs)||typeof eligibleEqualPair!=="function"||
    typeof lowEconomy!=="boolean"||typeof random!=="function"||!fresh(now,lastGlobalAt,ordinaryIncomingNpcCadence.minMs))return null;
 const draw=()=>{const x=random();return Number.isFinite(x)&&x>=0&&x<1?x:null;};
 const low=lowEconomy||citizen.points===0;
 if(low){const x=draw();if(x===null||x>0.25)return null;}
 const possible=new Map();
 for(const npc of npcs){
  if(!npc||npc.npc!==true||npc.role!=="crowd"||npc.busy!==false||npc.jailed!==false||
     typeof npc.id!=="string"||!npc.id||!natural(npc.influence)||!natural(npc.points)||
     (npc.balance!=null&&!natural(npc.balance))||
     ((npc.points===0||npc.balance===0)&&citizen.points!==0)||
     !fresh(now,npc.lastAgainstCitizenAt,ordinaryIncomingNpcCadence.opponentCooldownMs))continue;
  const pair=eligibleEqualPair(citizen,npc);
  if(!pair||pair.npcColor!==undefined||!["y","o","r"].includes(pair.color)||pair.territoryId!==citizen.territory_id)continue;
  const diff=citizen.influence-npc.influence,weight=diff>=10?0.1:diff>=6?0.3:diff>=3?0.6:1;
  if(!possible.has(npc.id))possible.set(npc.id,{npcId:npc.id,pair,weight});
 }
 if(!possible.size)return null;
 const choices=[...possible.values()],sample=draw();if(sample===null)return null;
 let ticket=sample*choices.reduce((n,x)=>n+x.weight,0),selected=choices.at(-1);
 for(const row of choices){ticket-=row.weight;if(ticket<0){selected=row;break;}}
 return Object.freeze({direction:"npc_incoming",initiatorNpcId:selected.npcId,territoryId:selected.pair.territoryId,color:selected.pair.color,lowEconomy:low});
}
