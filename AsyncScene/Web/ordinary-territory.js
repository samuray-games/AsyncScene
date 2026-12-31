// Ordinary local practice-world territory rules. Not server authority.
// Existing locations and the common chat remain independent.
(function(root){
"use strict";
const Game=root.Game=root.Game||{};
const zones=Object.freeze({
 pond:Object.freeze({name:"Лягушатник",pairs:Object.freeze(["yy"]),label:"Жёлтые"}),
 yard:Object.freeze({name:"Двор",pairs:Object.freeze(["yy","oo","yo"]),label:"Жёлтые и оранжевые"}),
 district:Object.freeze({name:"Район",pairs:Object.freeze(["oo","rr","or"]),label:"Оранжевые и красные"}),
 center:Object.freeze({name:"Центр",pairs:Object.freeze(["rr"]),label:"Красные"})
});
const order=Object.freeze({y:0,o:1,r:2});
const known=id=>typeof id==="string"&&Object.hasOwn(zones,id);
const normalRank=r=>typeof r==="string"&&Object.hasOwn(order,r);
const deny=reason=>({ok:false,reason});
const permit=()=>({ok:true});
const reasons=Object.freeze({
 territory_unknown:"Территория не определена. Выбери её в меню.",
 territory_rank:"На этой территории такой бой недоступен.",
 territory_gap:"Слишком большая разница в силе.",
 territory_weaker:"Слабейший соперник должен сам согласиться на бой.",
 territory_invitation:"Для неравного боя нужно явное приглашение и согласие.",
 territory_busy:"Сначала заверши свой текущий бой или реванш.",
 territory_unavailable:"Не удалось сохранить территорию."
});
function rank(actor){
 if(!actor||!Number.isSafeInteger(actor.influence)||actor.influence<0)return null;
 const ranks=Game.Data?.allowedColorsByInfluence?.(actor.influence,actor.role);
 return Array.isArray(ranks)&&ranks.length===1&&normalRank(ranks[0])?ranks[0]:null;
}
function active(){
 const s=Game.__S;
 return !!s&&(s.flags?.started===true||s.isStarted===true)&&s.flags?.stage715Demo!==true&&
   Game.SocialConfig?.read?.()?.reason==="FLAG_OFF"&&Game.Stage715Demo?.isActive?.({state:s,UI:Game.UI})!==true&&(typeof Game.Stage7FirstExperience?.isActivePending==="function"?Game.Stage7FirstExperience.isActivePending():Game.Stage7FirstExperience?.isPending?.())!==true;
}
function defaultZone(r){return ({y:"pond",o:"yard",r:"district"})[r]||null;}
function ensureInitial(){
 if(!active())return null;
 const me=Game.__S.me;
 if(!Object.hasOwn(me,"territoryId")){const id=defaultZone(rank(me));if(id)me.territoryId=id;}
 return current();
}
function current(){
 const me=Game.__S?.me;if(!me)return null;
 return Object.hasOwn(me,"territoryId")?(known(me.territoryId)?me.territoryId:null):defaultZone(rank(me));
}
// Shared matrix: the new ordinary local flow only admits adjacent mismatches
// when the weaker participant initiates and the other side already accepts.
// Current practice NPCs accept outgoing ordinary challenges. An incoming
// mixed-rank offer requires a distinct affirmative response from the player.
function checkPair(zone,a,b,initiator,accepted,weakConfirmed=false){
 if(!known(zone))return deny("territory_unknown");
 if(!normalRank(a)||!normalRank(b)||!["player","npc"].includes(initiator))return deny("territory_rank");
 if(Math.abs(order[a]-order[b])>1)return deny("territory_gap");
 const pair=order[a]<=order[b]?a+b:b+a;
 if(!zones[zone].pairs.includes(pair))return deny("territory_rank");
 if(a!==b){
  const weaker=order[a]<order[b]?"player":"npc";
  if(initiator!==weaker&&weakConfirmed!==true)return deny("territory_weaker");
  if(accepted!==true)return deny("territory_invitation");
 }
 return permit();
}
function busy(){
 const s=Game.__S;
 return (s?.battles||[]).some(b=>!(b?.finished===true&&b?.resolved===true)||b?.rematch?.requestedAt&&b.rematch.decided!==true);
}
function checkPersonal(id,source,accepted=false){
 if(!active())return permit();
 const s=Game.__S,op=s.players?.[id];
 if(op?.npc!==true)return permit(); // network and other legacy paths are separate
 if(op.role!=="crowd")return permit(); // all special legacy routes remain unchanged
 // Existing local personal battles occupy the player, not unrelated NPC events.
 if((s.battles||[]).some(b=>b?.opponentId===id&&!(b.finished===true&&b.resolved===true)))return deny("territory_busy");
 const fromOffer=source==="npc"&&acceptingId===id;
 return checkPair(current(),rank(s.me),rank(op),source,fromOffer||accepted,fromOffer);
}
// One transient ordinary NPC offer. No battle, payment, new timer, or
// durable invitation record exists until the player explicitly accepts.
let offer=null,offerSeq=0,acceptingId=null;
const recentOffers=new Map();
const OFFER_LIFETIME=60000, OFFER_REPEAT=180000;
function offerFacts(id){
 if(!active()||busy())return null;
 const s=Game.__S,op=s.players?.[id],a=rank(s.me),b=rank(op),zone=current();
 if(op?.npc!==true||op.role!=="crowd"||!(op.points>0)||a===b||!checkPair(zone,a,b,"npc",true,true).ok)return null;
 if(Number.isFinite(op.balance)&&op.balance<=0||Game.__A?.isNpcJailed?.(id)===true)return null;
 const last=s.battleCooldowns?.[id]||0;if(last&&Date.now()-last<180000)return null;
 return {id,zone,a,b,name:op.name};
}
function currentOffer(){
 if(!offer)return null;
 const f=offerFacts(offer.opponentId);
 if(!f||Date.now()>=offer.expiresAt||f.zone!==offer.zone||f.a!==offer.a||f.b!==offer.b){offer=null;return null;}
 return offer;
}
function canOffer(id){
 if(currentOffer())return false;
 const last=recentOffers.get(id);
 return !!offerFacts(id)&&!(last!=null&&Date.now()-last<OFFER_REPEAT);
}
function propose(id){
 if(!canOffer(id))return deny("territory_invitation");
 const f=offerFacts(id),now=Date.now();
 if(!f)return deny("territory_invitation");
 offer=Object.freeze({id:"territory-offer-"+(++offerSeq),opponentId:id,zone:f.zone,a:f.a,b:f.b,name:f.name,expiresAt:now+OFFER_LIFETIME});
 recentOffers.set(id,now);renderOffer();
 return {ok:true,offer};
}
function decline(id){
 const o=currentOffer();if(!o||o.id!==id)return deny("territory_invitation");
 offer=null;renderOffer();return permit();
}
function accept(id){
 const o=currentOffer();
 if(!o||o.id!==id){renderOffer();return deny("territory_invitation");}
 offer=null;acceptingId=o.opponentId;
 try{
  // A consensual offer uses the ordinary paid path, never the low-economy
  // exception for zero-balance NPCs or bypassing cooldown.
  const result=Game.Conflict?.incoming?.(o.opponentId,{pinned:false,inlineDraftExchange:true});
  if(result?.ok===true&&result.battle){
    const p=Game.__S.players[o.opponentId];Game.UI?.showIncomingLocalDraftDuelInChat?.(result.battle,p);
  }
  return result||deny("territory_unavailable");
 }finally{acceptingId=null;renderOffer();}
}
function renderOffer(){
 if(typeof document==="undefined")return;
 const el=document.getElementById("ordinaryTerritoryOffer");if(!el)return;
 const o=currentOffer();el.hidden=!o;el.style.display=o?"flex":"none";
 const label=document.getElementById("ordinaryTerritoryOfferLabel"),yes=document.getElementById("ordinaryTerritoryOfferAccept"),no=document.getElementById("ordinaryTerritoryOfferDecline");
 if(!o||!label||!yes||!no)return;
 label.textContent=o.name+" предлагает неравный спор. Начать?";
 yes.onclick=()=>{const result=accept(o.id);if(!result?.ok)Game.UI?.showStatToast?.("points",reasons[result?.reason]||"Спор больше недоступен.");};
 no.onclick=()=>decline(o.id);
}
function move(id){
 if(!active()||!known(id))return deny("territory_unknown");
 const me=Game.__S.me,previous=me.territoryId,had=Object.hasOwn(me,"territoryId");
 if(current()===id&&had)return permit();
 if(busy())return deny("territory_busy");
 me.territoryId=id;
 const checkpoint=Game.OrdinaryWorld?.captureConfirmed?.();
 if(checkpoint?.kind==="saved"||checkpoint?.kind==="pending"){renderOffer();return {ok:true,pending:checkpoint.kind==="pending"};}
 if(had)me.territoryId=previous;else delete me.territoryId;
 return deny("territory_unavailable");
}
function render(){
 if(typeof document==="undefined")return;
 const body=document.getElementById("menuBody");if(!body)return;
 let el=document.getElementById("ordinaryTerritoryMenu");
 if(!active()){el?.remove();return;}
 if(!el){
  el=document.createElement("section");el.id="ordinaryTerritoryMenu";el.style.cssText="padding:8px 0;display:flex;flex-direction:column;gap:6px";
  const label=document.createElement("label");label.htmlFor="ordinaryTerritorySelect";label.textContent="Территория";
  const select=document.createElement("select");select.id="ordinaryTerritorySelect";select.className="input";select.style.cssText="width:100%;min-height:44px";
  for(const [id,z] of Object.entries(zones)){const o=document.createElement("option");o.value=id;o.textContent=z.name+" · "+z.label;select.append(o);}
  const status=document.createElement("div");status.id="ordinaryTerritoryStatus";status.setAttribute("role","status");status.style.cssText="font-size:12px;white-space:normal";
  select.addEventListener("change",()=>{const result=move(select.value);select.value=current()||"";status.textContent=result.ok?(result.pending?"Переход выполнен. Сохранится после завершения текущих событий.":"Переход сохранён."):(reasons[result.reason]||"Переход недоступен.");});
  el.append(label,select,status);body.prepend(el);
 }
 const select=document.getElementById("ordinaryTerritorySelect");select.value=ensureInitial()||"";
 // Do not silently change an already stored territory when influence changes.
}
Game.OrdinaryTerritory=Object.freeze({zones,known,defaultZone,rank,current,ensureInitial,active,checkPair,checkPersonal,canOffer,propose,currentOffer,accept,decline,renderOffer,move,render,reason:code=>reasons[code]||""});
})(window);
