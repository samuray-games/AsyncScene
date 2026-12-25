// Isolated ordinary network text UI; existing signed API, ordinary mode and
// chat bubble/composer classes. Never binds or modifies the local world.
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
 let disposed=false,after=0,sending=false,polling=false,timer=null,pending=null;
 const seen=new Set();
 const current=()=>!disposed&&entry.acceptsSession(sessionId)&&entry.networkMount()===target;
 function put(m){
  if(!m||typeof m.messageId!=="string"||seen.has(m.messageId)||m.channel!=="public"||m.kind!=="text"||m.state!=="active"||
    typeof m.authorDisplayName!=="string"||typeof m.content?.text!=="string")return;
  seen.add(m.messageId);const bubble=el("article","bubble");bubble.dataset.messageId=m.messageId;
  const meta=el("div","meta");meta.append(el("strong","name",m.authorDisplayName));
  if(onRecipient&&typeof m.authorActorId==="string"&&m.authorActorId!==ownActorId){
   const actions=el("span");
   const dm=el("button","btn","✉ ЛС");dm.type="button";dm.style.pointerEvents="auto";
   dm.setAttribute("aria-label","Личное сообщение: "+m.authorDisplayName);dm.addEventListener("click",()=>onRecipient(m.authorActorId,m.authorDisplayName));
   const mention=el("button","btn","@");mention.type="button";mention.style.pointerEvents="auto";
   mention.setAttribute("aria-label","Упомянуть: "+m.authorDisplayName);mention.addEventListener("click",()=>{input.value+=(input.value&&!input.value.endsWith(" ")?" ":"")+"@"+m.authorDisplayName+" ";input.focus();});
   actions.append(dm,mention);meta.append(actions);
  }
  // Existing .bubble * intentionally disables pointer events for old chat
  // bubbles; only these explicit ordinary network controls override it.
  bubble.append(meta,el("div","txt",m.content.text));log.append(bubble);
  // Same bounded recent history convention as the existing ordinary local chat.
  while(log.children.length>200)log.firstElementChild.remove();
  log.scrollTop=log.scrollHeight;
 }
 function dispose(){
  if(disposed)return;disposed=true;if(timer)clearTimeout(timer);api.dispose();log.replaceChildren();privatePreview.replaceChildren();privatePreview.hidden=true;seen.clear();pending=null;input.value="";input.disabled=true;button.disabled=true;status.textContent="Сессия изменилась. Обнови страницу.";
  window.removeEventListener(G.SocialSession.SESSION_EVENT,dispose);
 }
 window.addEventListener(G.SocialSession.SESSION_EVENT,dispose);
 window.addEventListener("pagehide",dispose,{once:true});
 async function poll(){
  if(!current()||polling)return;
  polling=true;if(timer)clearTimeout(timer);
  try{
   for(let i=0;i<4;i++){
    const result=await api.listOrdinaryPublicMessages(after);
    if(!current())return;
    if(!Array.isArray(result?.messages)||!Number.isSafeInteger(result.nextAfter)||result.nextAfter<after||typeof result.hasMore!=="boolean"||
      (result.hasMore&&result.nextAfter===after))throw Error("CHAT_HISTORY_INVALID");
    result.messages.forEach(put);after=result.nextAfter;
    if(status.textContent==="История чата пока недоступна.")status.textContent="";
    if(!result.hasMore)break;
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
