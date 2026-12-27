// Pure closed ordinary default parity candidate, no state effect, route or RNG.
// 9 ordinary NPCs weight 2 plus three excluded cop slots weight 1 in the
// actual local default picker. Those three slots have no network NPC actor.
// An unsupported roster is uncomputed, never a persisted 'none'.
const ordinary=Object.freeze(['npc_weak','npc_sad','npc_meme','npc_rin','npc_troll','npc_hot','npc_yuna','npc_queen','npc_veteran']);
const fullWeight=21;
const uncomputed=Object.freeze({kind:'uncomputed'});
const none=Object.freeze({kind:'none'});
export function chooseOrdinaryPrivateNpcReactionDefault(rosterIds,sample){
 if(!Array.isArray(rosterIds)||rosterIds.length!==ordinary.length||new Set(rosterIds).size!==ordinary.length||
    !ordinary.every(id=>rosterIds.includes(id))||typeof sample!=='number'||!Number.isFinite(sample)||sample<0||sample>=1)return uncomputed;
 // Same inclusive upper-bound subtraction as the actual local utility.
 let remaining=sample*fullWeight;
 for(const npcId of ordinary){remaining-=2;if(remaining<=0)return Object.freeze({kind:'selected',npcId});}
 return none;
}
