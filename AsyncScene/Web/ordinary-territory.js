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
   Game.SocialConfig?.read?.()?.reason==="FLAG_OFF"&&Game.Stage715Demo?.isActive?.({state:s,UI:Game.UI})!==true&&Game.Stage7FirstExperience?.isPending?.()!==true;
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
// Current practice NPCs accept outgoing ordinary challenges; there is no
// separate incoming mixed-rank invitation UI yet.
function checkPair(zone,a,b,initiator,accepted){
 if(!known(zone))return deny("territory_unknown");
 if(!normalRank(a)||!normalRank(b)||!["player","npc"].includes(initiator))return deny("territory_rank");
 if(Math.abs(order[a]-order[b])>1)return deny("territory_gap");
 const pair=order[a]<=order[b]?a+b:b+a;
 if(!zones[zone].pairs.includes(pair))return deny("territory_rank");
 if(a!==b){
  const weaker=order[a]<order[b]?"player":"npc";
  if(initiator!==weaker)return deny("territory_weaker");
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
 return checkPair(current(),rank(s.me),rank(op),source,accepted);
}
function move(id){
 if(!active()||!known(id))return deny("territory_unknown");
 const me=Game.__S.me,previous=me.territoryId,had=Object.hasOwn(me,"territoryId");
 if(current()===id&&had)return permit();
 if(busy())return deny("territory_busy");
 me.territoryId=id;
 const checkpoint=Game.OrdinaryWorld?.captureConfirmed?.();
 if(checkpoint?.kind==="saved"||checkpoint?.kind==="pending")return {ok:true,pending:checkpoint.kind==="pending"};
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
Game.OrdinaryTerritory=Object.freeze({zones,known,defaultZone,rank,current,ensureInitial,active,checkPair,checkPersonal,move,render,reason:code=>reasons[code]||""});
})(window);
