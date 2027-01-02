/* Isolated local tutorial checkpoint schema. Not a signed/network authority. */
(function(root){
  "use strict";
  const ID="npc_light_onboarding_rayhan";
  const NAME="Райхан";
  const PHASES=Object.freeze(["greeting","challenge","choosing","done"]);
  const index=x=>Number.isInteger(x)&&x>=0&&x<3;
  const nat=x=>Number.isSafeInteger(x)&&x>=0;
  const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
  function create(now,startNpc) {
    if(!nat(now)||!nat(startNpc)||!Number.isSafeInteger(now+10000))return null;
    return {version:1,phase:"greeting",reminderAt:0,chatExpandedAt:null,reminded:false,
      attack:null,defense:null,battleId:null,receipt:null,historyVerified:false,sceneClosed:false,
      guide:{id:ID,name:NAME,npc:true,role:"crowd",sex:"m",points:startNpc,wins:0,influence:1}};
  }
  function validGuide(g,startNpc,done){
    if(!g||!exact(g,["id","name","npc","role","sex","points","wins","influence"])||
       g.id!==ID||g.name!==NAME||g.npc!==true||g.role!=="crowd"||g.sex!=="m"||
       g.wins!==0||g.influence!==1||!nat(g.points)||!nat(startNpc))return false;
    return done?g.points<=startNpc:g.points===startNpc;
  }
  function validRecord(r,battles,startNpc){
    const keys=["version","phase","reminderAt","reminded","attack","defense","battleId","receipt","historyVerified","sceneClosed","guide"];
    // Legacy checkpoints had no expansion receipt; retain their established
    // completed progress while new greeting checkpoints persist the actual gate.
    if(r&&Object.hasOwn(r,"chatExpandedAt")){
      keys.push("chatExpandedAt");
      if(r.chatExpandedAt===null){
        if(r.phase!=="greeting"||r.reminded!==false||r.reminderAt!==0)return false;
      }else if(!nat(r.chatExpandedAt)||!Number.isSafeInteger(r.chatExpandedAt+10000)||r.reminderAt!==r.chatExpandedAt+10000)return false;
    }
    if(!exact(r,keys)||
      r.version!==1||!PHASES.includes(r.phase)||!nat(r.reminderAt)||typeof r.reminded!=="boolean"||typeof r.historyVerified!=="boolean"||typeof r.sceneClosed!=="boolean"||
      !Array.isArray(battles)||!validGuide(r.guide,startNpc,r.phase==="done"))return false;
    const guideBattles=battles.filter(b=>b?.opponentId===ID);
    if(r.phase!=="done"){
      if(r.battleId!==null||r.receipt!==null||r.historyVerified!==false||r.sceneClosed!==false||guideBattles.length!==0)return false;
      if(r.phase==="choosing")return (r.attack===null||index(r.attack))&&(r.defense===null||index(r.defense));
      return r.attack===null&&r.defense===null;
    }
    if(typeof r.battleId!=="string"||!r.battleId||!index(r.attack)||!index(r.defense)||guideBattles.length>1)return false;
    if(r.sceneClosed&&!r.historyVerified)return false;
    const receipt=r.receipt;
    if(!exact(receipt,["battleId","npcAttack","npcDefense","guidePoints","rulesVersion","outcome","economy","lines"])||
      receipt.battleId!==r.battleId||!index(receipt.npcAttack)||!index(receipt.npcDefense)||
      receipt.guidePoints!==r.guide.points||receipt.rulesVersion!=="tactical_v1"||receipt.outcome!=="win"||receipt.economy!=="win")return false;
    const canonical=root?.Game?.LocalDraftDuel?.reveal(r.attack,r.defense,false,undefined,{me:"y",npc:"y"},{attack:receipt.npcAttack,defense:receipt.npcDefense});
    if(canonical?.verdict!=="win"||canonical.rulesVersion!=="tactical_v1"||JSON.stringify(canonical.sequence)!==JSON.stringify(receipt.lines))return false;
    // Ordinary players may dismiss the finished card. The durable receipt
    // remains, so the tutorial is never reopened after dismissal.
    return !guideBattles.length?r.historyVerified===true:matchesBattle(r,guideBattles[0]);
  }
  function matchesBattle(r,b){
    const x=b?.localDraftExchange;
    return b?.id===r.battleId&&b.opponentId===ID&&b.finished===true&&b.resolved===true&&b.status==="finished"&&
      b.fromThem===false&&b.localDraftMode==="two-role-v1"&&b.result==="win"&&b.startCostApplied===true&&b._economyOutcomeApplied==="win"&&
      x?.rulesVersion==="tactical_v1"&&x.verdict==="win"&&x.authoredText===false&&
      x.attack===r.attack&&x.defense===r.defense&&x.actorRanks?.me==="y"&&x.actorRanks?.npc==="y"&&
      x.npcAttack===r.receipt?.npcAttack&&x.npcDefense===r.receipt?.npcDefense&&JSON.stringify(x.sequence)===JSON.stringify(r.receipt?.lines);
  }
  function complete(r,b,startNpc){
    if(r?.phase!=="choosing"||!index(r.attack)||!index(r.defense)||!b?.id)return null;
    const x=b.localDraftExchange;
    const next={...r,phase:"done",battleId:b.id,receipt:{battleId:b.id,npcAttack:x?.npcAttack,
      npcDefense:x?.npcDefense,guidePoints:r.guide.points,rulesVersion:"tactical_v1",outcome:"win",economy:b._economyOutcomeApplied,lines:x?.sequence}};
    return matchesBattle(next,b)&&validRecord(next,[b],startNpc)?next:null;
  }
  function historyRow(r){
    if(r?.phase!=="done"||!r.receipt)return null;
    return {id:r.battleId,npcName:NAME,result:"win",lines:r.receipt.lines};
  }
  // No credits or game mutations. The native owner decides when to persist.
  function transition(r,event,value){
    if(!r||!PHASES.includes(r.phase))return null;
    if(r.phase==="greeting"&&event==="chatExpanded"&&!r.reminded&&(!Object.hasOwn(r,"chatExpandedAt")||r.chatExpandedAt===null)&&nat(value)&&Number.isSafeInteger(value+10000))return {...r,chatExpandedAt:value,reminderAt:value+10000};
    // New records explicitly wait for the persisted expansion. Historical
    // records with no field retain their original owner transition contract.
    if(r.phase==="greeting"&&r.chatExpandedAt===null&&["reply","reminder"].includes(event))return null;
    if(r.phase==="greeting"&&event==="reminder"&&nat(value)&&value>=r.reminderAt&&!r.reminded)return {...r,reminded:true};
    if(r.phase==="greeting"&&event==="reply"&&typeof value==="string"&&value.trim())return {...r,phase:"challenge"};
    if(r.phase==="challenge"&&event==="challenge"&&value===ID)return {...r,phase:"choosing"};
    if(r.phase==="choosing"&&(event==="attack"||event==="defense")&&index(value))return {...r,[event]:value};
    return null;
  }
  const api=Object.freeze({ID,NAME,create,validRecord,transition,complete,historyRow});
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root?.Game)root.Game.LightOnboardingState=api;
})(typeof window!=="undefined"?window:null);
