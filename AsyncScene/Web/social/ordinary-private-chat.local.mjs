// Isolated ordinary private text view. Server membership is authoritative;
// the same allowed messageId appears here and in the actor's private preview
// within the shared chat area. No private row enters the public feed/API.
import {ordinaryStickerKnown,renderOrdinarySticker,mountNetworkStickerPicker} from "./ordinary-network-stickers.local.mjs";
import {bindOrdinaryMessageActions} from "./ordinary-message-actions.local.mjs";
export function mountOrdinaryPrivateChat(target,config,sessionId,ownActorId,publicUI){
 const G=window.Game,entry=G.OrdinaryGameplayEntry;
 if(!target||target!==entry?.networkMount?.()||!entry.acceptsSession(sessionId)||
    G.SocialConfig?.ordinaryDraftConfig?.()?.privateChat!==true||!publicUI?.panel||!publicUI.privatePreview)return;
 const api=G.SocialApi.create({apiOrigin:config.apiOrigin,sessionId});
 const d=window.document,el=(tag,cls="",text="")=>{const e=d.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 const panel=el("section");panel.id="ordinaryNetworkPrivateChat";panel.setAttribute("aria-label","Сетевая личка");
 const heading=el("h3","","Личка"),contacts=el("div");contacts.id="ordinaryNetworkPrivateContacts";
 const log=el("div","chatLog");log.id="ordinaryNetworkPrivateChatLog";log.setAttribute("role","log");log.style.minHeight="80px";log.style.maxHeight="250px";log.style.overflowY="auto";
 const form=el("form","chatInputRow"),input=el("input","input");input.type="text";input.maxLength=2000;input.disabled=true;input.placeholder="Выбери имя в чате";input.setAttribute("aria-label","Личное сетевое сообщение");
 const button=el("button","btn","Заслать");button.type="submit";button.disabled=true;const status=el("p");status.setAttribute("role","status");form.append(input,button);
 const npcForm=el("div","chatInputRow");npcForm.hidden=true;
 panel.append(heading,contacts,log,form,npcForm,status);publicUI.panel.after(panel);
 const messages=new Map(),people=new Map(),npcReplies=new Map(),npcStickers=new Map(),contactKeys=new WeakMap();let selected=null,npcSelected=null,after=0,revisionAfter=0,disposed=false,timer=null,polling=false,sending=false,pending=null,trophyOpen=false,trophyEpoch=0,knownNpcContacts=null;
 const current=()=>!disposed&&entry.acceptsSession(sessionId)&&entry.networkMount()===target;
 function other(m){return m.authorActorId===ownActorId?{id:m.recipientActorId,name:m.recipientDisplayName}:{id:m.authorActorId,name:m.authorDisplayName};}
 function bubble(m){const b=el("article","bubble");b.dataset.messageId=m.messageId;b.dataset.revision=String(m.revision);b.append(el("strong","",m.authorDisplayName+" → "+m.recipientDisplayName),m.kind==="sticker"?renderOrdinarySticker(d,m.content.stickerId):el("div","",m.state==="deleted"?"Сообщение удалено":m.content.text));
  if(config.revisionChat===true&&m.kind==="text")bindOrdinaryMessageActions(b,m,{api,ownActorId,current,refresh:poll,status});return b;}
 const stickers=config.stickerChat===true?mountNetworkStickerPicker(form,{api,channel:"private",current,recipient:()=>selected,refresh:poll,status}):null;
 let npcPicker=null;
 function syncNpcPicker(rows){
  const enabled=config.npcPrivateStickers===true&&Array.isArray(rows)&&typeof api.sendOrdinaryNpcPrivateSticker==="function";
  if(enabled===!!npcPicker)return false;
  if(!enabled){npcPicker?.dispose();npcPicker=null;}
  else{let mounted=null;mounted=mountNetworkStickerPicker(npcForm,{api,channel:"npc-private",current:()=>current()&&npcPicker===mounted,recipient:()=>trophyOpen?null:npcSelected,recipientName:()=>{const name=npcSelected?npcContacts().get(npcSelected):null;return typeof name==="string"&&name.trim()?name:null;},refresh:poll,status});npcPicker=mounted;}
  return true;
 }
 const npcContacts=()=>knownNpcContacts??new Map([...npcReplies.values(),...npcStickers.values()].map(r=>[r.npcId,r.npcDisplayName]));
 function setKnownNpcContacts(rows,present){
  if(!present){const changed=knownNpcContacts!==null;knownNpcContacts=null;return changed;}
  const next=new Map(),roster=Array.isArray(G.NPC?.PLAYERS)?G.NPC.PLAYERS:[];
  // Present projection owns selection; malformed present values fail closed.
  // Only an absent field means legacy recent-row contacts.
  for(const r of Array.isArray(rows)?rows.slice(0,roster.length):[]){
   if(r&&typeof r.npcId==="string"&&typeof r.npcDisplayName==="string"&&roster.some(n=>n.role==="crowd"&&n.id===r.npcId&&n.name===r.npcDisplayName))next.set(r.npcId,r.npcDisplayName);
  }
  if(knownNpcContacts!==null&&JSON.stringify([...knownNpcContacts])===JSON.stringify([...next]))return false;
  knownNpcContacts=next;return true;
 }
 function setNpcReplies(rows){
  const next=new Map(),roster=Array.isArray(G.NPC?.PLAYERS)?G.NPC.PLAYERS:[];
  for(const r of Array.isArray(rows)?rows.slice(0,50):[]){
   if(!r||r.kind!=="npc-private-reaction"||typeof r.messageId!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.messageId)||
      !roster.some(n=>n.role==="crowd"&&n.id===r.npcId&&n.name===r.npcDisplayName)||typeof r.text!=="string"||!r.text.trim()||r.text.length>1000||
      typeof r.createdAtServer!=="string"||!Number.isFinite(Date.parse(r.createdAtServer))||next.has(r.messageId))continue;
   next.set(r.messageId,{messageId:r.messageId,npcId:r.npcId,npcDisplayName:r.npcDisplayName,text:r.text,createdAtServer:r.createdAtServer});
  }
  if(JSON.stringify([...npcReplies.values()])===JSON.stringify([...next.values()]))return false;
  npcReplies.clear();for(const [id,r] of next)npcReplies.set(id,r);
  return true;
 }
 function setNpcStickers(rows){
  const next=new Map(),roster=Array.isArray(G.NPC?.PLAYERS)?G.NPC.PLAYERS:[];
  for(const r of config.npcPrivateStickers===true&&Array.isArray(rows)?rows.slice(0,50):[]){
   if(!r||r.kind!=="npc-private-sticker"||typeof r.messageId!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.messageId)||!roster.some(n=>n.role==="crowd"&&n.id===r.npcId&&n.name===r.npcDisplayName)||!ordinaryStickerKnown(r.content?.stickerId)||typeof r.createdAtServer!=="string"||!Number.isFinite(Date.parse(r.createdAtServer))||next.has(r.messageId))continue;
   next.set(r.messageId,{messageId:r.messageId,npcId:r.npcId,npcDisplayName:r.npcDisplayName,content:{stickerId:r.content.stickerId},createdAtServer:r.createdAtServer});
  }
  if(JSON.stringify([...npcStickers.values()])===JSON.stringify([...next.values()]))return false;
  npcStickers.clear();for(const [id,r] of next)npcStickers.set(id,r);return true;
 }
 function selectNpc(npcId){
  if(!current()||sending||!npcContacts().has(npcId))return;
  stickers?.close();npcPicker?.close();selected=null;pending=null;input.value="";trophyOpen=false;trophyEpoch++;npcSelected=npcId;render();
 }
 let renderedNpcHistory=null;
 function render(preserveContactFocus=false){
  // Polling is not an intentional contact selection. Keep only the exact same
  // logical contact if its currently focused DOM button is replaced.
  const prior=preserveContactFocus&&current()&&!d.hidden&&d.hasFocus()&&contacts.contains(d.activeElement)?contactKeys.get(d.activeElement):undefined;
  let restore=null;
  const appendContact=(button,key)=>{contactKeys.set(button,key);contacts.append(button);if(prior===key)restore=button;};
  contacts.replaceChildren();const trophies=el("button","btn","🏆 Трофеи");trophies.type="button";trophies.setAttribute("aria-pressed",String(trophyOpen));trophies.addEventListener("click",openTrophies);appendContact(trophies,"trophy");for(const [id,name] of people){const btn=el("button","btn",name);btn.type="button";btn.setAttribute("aria-pressed",String(!trophyOpen&&id===selected));btn.addEventListener("click",()=>selectRecipient(id,name));appendContact(btn,"human:"+id);}
  for(const [id,name] of npcContacts()){
   const contact=el("button","btn",name+" · NPC");contact.type="button";contact.dataset.npcContact=id;
   contact.setAttribute("aria-pressed",String(npcSelected===id));contact.addEventListener("click",()=>selectNpc(id));appendContact(contact,"npc:"+id);
  }
  if(restore&&d.activeElement===d.body&&current()&&!d.hidden&&d.hasFocus()&&restore.isConnected&&!restore.disabled&&restore.getClientRects().length>0&&d.defaultView.getComputedStyle(restore).visibility==="visible")restore.focus({preventScroll:true});
  form.style.display=trophyOpen||npcSelected?"none":"";npcForm.hidden=!npcPicker||trophyOpen||!npcSelected;npcForm.style.display=npcForm.hidden?"none":"";npcPicker?.update();
  if(!npcSelected||trophyOpen)renderedNpcHistory=null;
  if(trophyOpen){heading.textContent="Личка: Трофеи · Система";return;}
  if(npcSelected){
   const replies=[...npcReplies.values()].filter(r=>r.npcId===npcSelected),outgoing=[...npcStickers.values()].filter(r=>r.npcId===npcSelected);
   heading.textContent="Личка: "+npcContacts().get(npcSelected)+" · NPC";
   const rows=outgoing.length?[...replies,...outgoing].sort((a,b)=>Date.parse(a.createdAtServer)-Date.parse(b.createdAtServer)||a.messageId.localeCompare(b.messageId)):replies.slice().reverse();
   const snapshot=JSON.stringify([npcSelected,rows]);
   input.disabled=true;button.disabled=true;
   // A background change elsewhere must not displace a reader of unchanged history.
   if(preserveContactFocus&&snapshot===renderedNpcHistory)return;
   log.replaceChildren();
   for(const r of rows){const entry=el("article","bubble");
    if(r.content){entry.dataset.npcStickerId=r.messageId;entry.append(el("strong","","Ты → "+r.npcDisplayName+" · NPC"),renderOrdinarySticker(d,r.content.stickerId));}
    else{entry.dataset.npcReactionId=r.messageId;entry.append(el("strong","",r.npcDisplayName+" · NPC"),el("div","",r.text));}log.append(entry);}
   if(!rows.length)log.append(el("p","","В этой части истории пока нет сообщений."));
   renderedNpcHistory=snapshot;log.scrollTop=log.scrollHeight;return;
  }
  heading.textContent="Личка";
  log.replaceChildren();for(const m of messages.values())if(other(m).id===selected)log.append(bubble(m));log.scrollTop=log.scrollHeight;
  input.disabled=!selected;button.disabled=!selected||sending;input.placeholder=selected?"Сообщение для "+people.get(selected):"Выбери имя в чате";stickers?.update();
 }
 async function openTrophies(){
  if(!current()||sending)return;
  const T=G.OrdinaryTrophies;if(!T?.fromNetworkView||!T?.renderNetworkCard)return;
  stickers?.close();npcPicker?.close();npcSelected=null;trophyOpen=true;const epoch=++trophyEpoch;render();log.replaceChildren(el("p","","Загружаем трофеи…"));
  const still=()=>current()&&trophyOpen&&epoch===trophyEpoch;
  try{
   const data=await api.listBattles();if(!still())return;
   if(!Array.isArray(data?.battles))throw Error("TROPHY_HISTORY_INVALID");
   const own=ownActorId.startsWith("ordinary-network-")?ownActorId.slice("ordinary-network-".length):null;
   if(!own)throw Error("TROPHY_ACTOR_INVALID");
   const ids=[...new Set(data.battles.filter(b=>["final","revealed"].includes(b?.phase)&&typeof b.battleId==="string").map(b=>b.battleId))].slice(0,50);
   const cards=[];
   for(const id of ids){
    const view=await api.getBattle(id);if(!still())return;
    const trophy=T.fromNetworkView(view,id,own);if(trophy){const publish=config.trophyChat===true?async summary=>{
      if(!still()||typeof api.sendOrdinaryPublicTrophy!=="function")return false;
      const key="trophy-"+summary.id,ack=await api.sendOrdinaryPublicTrophy(key,summary.id);
      const received=T.publicMessageSummary?.(ack?.message);
      return still()&&ack?.ok===true&&ack.clientOperationId===key&&!!received&&received.id===summary.id&&received.me===summary.me&&received.opponent===summary.opponent&&received.result===summary.result;
    }:null;const card=T.renderNetworkCard(d,trophy,still,publish);if(card)cards.push(card);}
   }
   if(!still())return;log.replaceChildren(...cards);
   if(!cards.length)log.append(el("p","","Здесь появятся карточки твоих завершённых споров."));
  }catch(e){if(!still())return;if(e?.status===401||e?.status===403){dispose();return;}log.replaceChildren(el("p","","Не удалось обновить трофеи. Нажми «Трофеи» ещё раз."));}
 }
 function selectRecipient(id,name){
  if(!current()||sending||typeof id!=="string"||!id.startsWith("ordinary-network-")||id===ownActorId||typeof name!=="string")return;
  npcPicker?.close();npcSelected=null;trophyOpen=false;trophyEpoch++;if(selected!==id){stickers?.close();selected=id;input.value="";pending=null;}people.set(id,name);render();input.focus();
 }
 function put(m,{change=false}={}){
  if(!m||m.channel!=="private"||!(m.kind==="text"||config.stickerChat===true&&m.kind==="sticker"&&m.state==="active"&&ordinaryStickerKnown(m.content?.stickerId))||!["active","deleted"].includes(m.state)||typeof m.messageId!=="string"||
    typeof m.authorDisplayName!=="string"||typeof m.recipientDisplayName!=="string"||m.kind==="text"&&m.state==="active"&&typeof m.content?.text!=="string"||
    !Number.isSafeInteger(m.revision)||m.revision<1||![m.authorActorId,m.recipientActorId].includes(ownActorId))return false;
  const old=messages.get(m.messageId);if(old&&old.revision>=m.revision||change&&!old)return false;
  const peer=other(m);if(typeof peer.id!=="string"||peer.id===ownActorId)return false;
  messages.set(m.messageId,m);people.set(peer.id,peer.name);
  const preview=bubble(m);preview.style.borderColor="rgba(120,180,255,.85)";preview.prepend(el("span","","✉ ЛС "));const prior=Array.from(publicUI.privatePreview.children).find(x=>x.dataset.messageId===m.messageId);
  if(prior)prior.replaceWith(preview);else if(!old)publicUI.privatePreview.append(preview);publicUI.privatePreview.hidden=false;
  while(publicUI.privatePreview.children.length>200)publicUI.privatePreview.firstElementChild.remove();
  return true;
 }
 function dispose(event){
  if(disposed)return;disposed=true;renderedNpcHistory=null;stickers?.dispose();npcPicker?.dispose();if(timer)clearTimeout(timer);api.dispose({abortReads:event?.type!=="pagehide"});messages.clear();people.clear();npcReplies.clear();npcStickers.clear();knownNpcContacts=null;npcForm.hidden=true;npcForm.style.display="none";pending=null;selected=null;npcSelected=null;trophyOpen=false;trophyEpoch++;form.style.display="";heading.textContent="Личка";delete panel.dataset.historyReady;contacts.replaceChildren();log.replaceChildren();input.value="";input.disabled=true;button.disabled=true;publicUI.privatePreview.replaceChildren();publicUI.privatePreview.hidden=true;status.textContent="Сессия изменилась. Обнови страницу.";window.removeEventListener(G.SocialSession.SESSION_EVENT,dispose);
 }
 window.addEventListener(G.SocialSession.SESSION_EVENT,dispose);window.addEventListener("pagehide",dispose,{once:true});
 async function poll(){
  if(!current()||polling)return;polling=true;if(timer)clearTimeout(timer);
  try{
   let changed=false;
   for(let i=0;i<4;i++){
    const result=await api.listOrdinaryPrivateMessages(after,config.revisionChat===true?revisionAfter:null);
    if(!current())return;
    if(!Array.isArray(result?.messages)||!Number.isSafeInteger(result.nextAfter)||result.nextAfter<after||typeof result.hasMore!=="boolean"||(result.hasMore&&result.nextAfter===after))throw Error("DM_HISTORY_INVALID");
    result.messages.forEach(m=>{changed=put(m)||changed;});after=result.nextAfter;
    if(config.revisionChat===true){
     if(!Array.isArray(result.changes)||!Number.isSafeInteger(result.nextRevisionAfter)||result.nextRevisionAfter<revisionAfter||typeof result.hasMoreChanges!=="boolean"||(result.hasMoreChanges&&result.nextRevisionAfter===revisionAfter))throw Error("DM_REVISION_INVALID");
     result.changes.forEach(m=>{changed=put(m,{change:true})||changed;});revisionAfter=result.nextRevisionAfter;
    }
    // Apply a validated page atomically with its display, even if a later page fails.
    const changedReplies=setNpcReplies(result.npcReplies),changedStickers=setNpcStickers(result.npcStickers),changedPicker=syncNpcPicker(result.npcStickers),changedContacts=setKnownNpcContacts(result.npcContacts,Object.hasOwn(result,"npcContacts"));
    if(npcSelected&&!npcContacts().has(npcSelected))npcSelected=null;
    if(changedReplies||changedStickers||changedPicker||changedContacts)render(true);
    if(!result.hasMore&&!result.hasMoreChanges)break;
   }
   panel.dataset.historyReady="true";
   if(changed)render(true);
   if(status.textContent==="История лички пока недоступна.")status.textContent="";
  }catch(e){if(e?.status===401||e?.status===403){dispose();return;}if(current())status.textContent="История лички пока недоступна.";}
  finally{polling=false;if(current())timer=setTimeout(poll,2000);}
 }
 form.addEventListener("submit",async ev=>{
  ev.preventDefault();if(!current()||sending||!selected||trophyOpen||npcSelected)return;const text=input.value;if(!text.trim()||text.length>2000)return;
  if(!pending||pending.text!==text||pending.recipient!==selected)pending={text,recipient:selected,key:crypto.randomUUID()};
  const op=pending;sending=true;button.disabled=true;
  try{
   const ack=await api.sendOrdinaryPrivateMessage(op.key,op.recipient,op.text);
   if(!current())return;
   if(ack?.ok!==true||ack.clientOperationId!==op.key||ack.message?.content?.text!==op.text||ack.message?.recipientActorId!==op.recipient)throw Error("DM_ACK_INVALID");
   if(input.value===op.text)input.value="";pending=null;status.textContent="";void poll();
  }catch(e){if(e?.status===401){dispose();return;}if(current())status.textContent="Не удалось подтвердить отправку.";}
  finally{sending=false;if(current())button.disabled=!selected;}
 });
 render();void poll();return {dispose,selectRecipient};
}
