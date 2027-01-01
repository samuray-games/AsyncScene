// Isolated ordinary network text UI; existing signed API, ordinary mode and
// chat bubble/composer classes. Never binds or modifies the local world.
import {ordinaryStickerKnown,renderOrdinarySticker,mountNetworkStickerPicker} from "./ordinary-network-stickers.local.mjs";
import {bindOrdinaryMessageActions} from "./ordinary-message-actions.local.mjs";
export function mountOrdinaryPublicChat(target,config,sessionId,{ownActorId=null,onRecipient=null}={}){
 const G=window.Game,entry=G.OrdinaryGameplayEntry;
 if(!target||target!==entry?.networkMount?.()||!entry.acceptsSession(sessionId)||
    G.SocialConfig?.ordinaryDraftConfig?.()?.publicChat!==true)return;
 if(target.querySelector("#ordinaryNetworkPublicChat"))return;
 const api=G.SocialApi.create({apiOrigin:config.apiOrigin,sessionId});
 const d=window.document,el=(tag,cls="",text="")=>{const e=d.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 const panel=el("section");panel.id="ordinaryNetworkPublicChat";panel.setAttribute("aria-label","Общий сетевой чат");
 const heading=el("h3","","Площадь");
 const log=el("div","chatLog");log.id="ordinaryNetworkPublicChatLog";log.setAttribute("role","log");log.style.minHeight="100px";log.style.maxHeight="300px";log.style.overflowY="auto";
 const form=el("form","chatInputRow");const input=el("input","input");input.type="text";input.placeholder="Пиши по теме.";input.maxLength=2000;input.setAttribute("aria-label","Сообщение в общий сетевой чат");
 const button=el("button","btn","Заслать");button.type="submit";const status=el("p");status.setAttribute("role","status");form.append(input,button);
 const privatePreview=el("div");privatePreview.id="ordinaryNetworkPrivatePreview";privatePreview.hidden=true;
 panel.append(heading,log,privatePreview,form,status);target.prepend(panel);
 // The signed battle controller owns this one existing block. Place it inside
 // the square above the composer; do not duplicate its cards or handlers.
 const battleBlock=target.querySelector(":scope > #socialBattlesBlock");
 if(battleBlock)panel.insertBefore(battleBlock,form);
 let disposed=false,after=0,revisionAfter=0,sending=false,polling=false,timer=null,pending=null;
 const seen=new Map(), recipients=new Map();
 const current=()=>!disposed&&entry.acceptsSession(sessionId)&&entry.networkMount()===target;
 function put(m,{change=false}={}){
  const trophy=config.trophyChat===true?G.OrdinaryTrophies?.publicMessageSummary?.(m):null;
  if(!m||typeof m.messageId!=="string"||m.channel!=="public"||!(m.kind==="text"||config.stickerChat===true&&m.kind==="sticker"&&m.state==="active"&&ordinaryStickerKnown(m.content?.stickerId)||!!trophy)||!["active","deleted"].includes(m.state)||
    typeof m.authorDisplayName!=="string"||m.kind==="text"&&m.state==="active"&&typeof m.content?.text!=="string"||
    !Number.isSafeInteger(m.revision)||m.revision<1)return;
  if(m.state==="active"&&m.authorActorId!==ownActorId&&typeof m.authorActorId==="string")recipients.set(m.authorActorId,m.authorDisplayName);
  const old=seen.get(m.messageId);
  if(old&&old.revision>=m.revision||change&&!old)return;
  if(old&&!old.node?.isConnected){old.revision=m.revision;return;}
  const bubble=el("article","bubble");bubble.dataset.messageId=m.messageId;bubble.dataset.revision=String(m.revision);
  const meta=el("div","meta");meta.append(el("strong","name",m.authorDisplayName));
  if(m.state==="active"&&onRecipient&&typeof m.authorActorId==="string"&&m.authorActorId!==ownActorId){
   const actions=el("span");
   const dm=el("button","btn","✉ ЛС");dm.type="button";dm.style.pointerEvents="auto";
   dm.setAttribute("aria-label","Личное сообщение: "+m.authorDisplayName);dm.addEventListener("click",()=>onRecipient(m.authorActorId,m.authorDisplayName));
   const mention=el("button","btn","@");mention.type="button";mention.style.pointerEvents="auto";
   mention.setAttribute("aria-label","Упомянуть: "+m.authorDisplayName);mention.addEventListener("click",()=>{input.value+=(input.value&&!input.value.endsWith(" ")?" ":"")+"@"+m.authorDisplayName+" ";input.focus();});
   actions.append(dm,mention);meta.append(actions);
  }
  // Existing .bubble * intentionally disables pointer events for old chat
  // bubbles; only these explicit ordinary network controls override it.
  bubble.append(meta,trophy?G.OrdinaryTrophies.renderPublishedSummary(d,trophy):m.kind==="sticker"?renderOrdinarySticker(d,m.content.stickerId):el("div","txt",m.state==="deleted"?"Сообщение удалено":m.content.text));
  if(config.revisionChat===true&&m.kind==="text")bindOrdinaryMessageActions(bubble,m,{api,ownActorId,current,refresh:poll,status,moveRecipients:config.moveChat===true&&config.privateChat===true?()=>[...recipients.entries()]:null});
  if(old)old.node.replaceWith(bubble);else log.append(bubble);
  seen.set(m.messageId,{revision:m.revision,node:bubble});
  // Same bounded recent history convention as the existing ordinary local chat.
  while(log.children.length>200){const first=log.firstElementChild;const item=seen.get(first.dataset.messageId);if(item)item.node=null;first.remove();}
  if(!old)log.scrollTop=log.scrollHeight;
 }
 const stickers=config.stickerChat===true?mountNetworkStickerPicker(form,{api,channel:"public",current,refresh:poll,status}):null;
 function dispose(event){
  if(disposed)return;disposed=true;stickers?.dispose();if(timer)clearTimeout(timer);api.dispose({abortReads:event?.type!=="pagehide"});log.replaceChildren();privatePreview.replaceChildren();privatePreview.hidden=true;seen.clear();recipients.clear();pending=null;input.value="";input.disabled=true;button.disabled=true;status.textContent="Сессия изменилась. Обнови страницу.";
  window.removeEventListener(G.SocialSession.SESSION_EVENT,dispose);
 }
 window.addEventListener(G.SocialSession.SESSION_EVENT,dispose);
 window.addEventListener("pagehide",dispose,{once:true});
 async function poll(){
  if(!current()||polling)return;
  polling=true;if(timer)clearTimeout(timer);
  try{
   for(let i=0;i<4;i++){
    const result=await api.listOrdinaryPublicMessages(after,config.revisionChat===true?revisionAfter:null);
    if(!current())return;
    if(!Array.isArray(result?.messages)||!Number.isSafeInteger(result.nextAfter)||result.nextAfter<after||typeof result.hasMore!=="boolean"||
      (result.hasMore&&result.nextAfter===after))throw Error("CHAT_HISTORY_INVALID");
    result.messages.forEach(m=>put(m));after=result.nextAfter;
    if(config.revisionChat===true){
     if(!Array.isArray(result.changes)||!Number.isSafeInteger(result.nextRevisionAfter)||result.nextRevisionAfter<revisionAfter||typeof result.hasMoreChanges!=="boolean"||(result.hasMoreChanges&&result.nextRevisionAfter===revisionAfter))throw Error("CHAT_REVISION_INVALID");
     result.changes.forEach(m=>put(m,{change:true}));revisionAfter=result.nextRevisionAfter;
    }
    if(status.textContent==="История чата пока недоступна.")status.textContent="";
    if(!result.hasMore&&!result.hasMoreChanges)break;
   }
  }catch(e){
   if(e?.status===401||e?.status===403){dispose();return;}
   if(current())status.textContent="История чата пока недоступна.";
  }finally{polling=false;if(current())timer=setTimeout(poll,2000);}
 }
 form.addEventListener("submit",async ev=>{
  ev.preventDefault();if(sending||!current())return;
  const text=input.value;if(!text.trim()||text.length>2000)return;
  if(!pending||pending.text!==text)pending={text,key:crypto.randomUUID()};
  const operation=pending;sending=true;button.disabled=true;
  try{
   const ack=await api.sendOrdinaryPublicMessage(operation.key,operation.text);
   if(!current())return;
   if(ack?.ok!==true||ack.clientOperationId!==operation.key||ack.message?.content?.text!==operation.text)throw Error("CHAT_ACK_INVALID");
   // Only server-ordered history appends messages; an ack may arrive ahead
   // of an earlier unseen message from another profile.
   if(input.value===operation.text)input.value="";
   pending=null;status.textContent="";void poll();
  }catch(e){
   if(e?.status===401){dispose();return;}
   if(current())status.textContent="Не удалось подтвердить отправку. Повтори.";
  }finally{sending=false;if(current())button.disabled=false;}
 });
 void poll();
 return {dispose,panel,privatePreview};
}
