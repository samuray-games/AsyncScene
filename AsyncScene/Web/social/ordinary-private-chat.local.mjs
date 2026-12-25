// Isolated ordinary private text view. Server membership is authoritative;
// the same allowed messageId appears here and in the actor's private preview
// within the shared chat area. No private row enters the public feed/API.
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
 panel.append(heading,contacts,log,form,status);publicUI.panel.after(panel);
 const messages=new Map(),people=new Map();let selected=null,after=0,disposed=false,timer=null,polling=false,sending=false,pending=null;
 const current=()=>!disposed&&entry.acceptsSession(sessionId)&&entry.networkMount()===target;
 function other(m){return m.authorActorId===ownActorId?{id:m.recipientActorId,name:m.recipientDisplayName}:{id:m.authorActorId,name:m.authorDisplayName};}
 function bubble(m){const b=el("article","bubble");b.dataset.messageId=m.messageId;b.append(el("strong","",m.authorDisplayName+" → "+m.recipientDisplayName),el("div","",m.content.text));return b;}
 function render(){
  contacts.replaceChildren();for(const [id,name] of people){const btn=el("button","btn",name);btn.type="button";btn.setAttribute("aria-pressed",String(id===selected));btn.addEventListener("click",()=>selectRecipient(id,name));contacts.append(btn);}
  log.replaceChildren();for(const m of messages.values())if(other(m).id===selected)log.append(bubble(m));log.scrollTop=log.scrollHeight;
  input.disabled=!selected;button.disabled=!selected||sending;input.placeholder=selected?"Сообщение для "+people.get(selected):"Выбери имя в чате";
 }
 function selectRecipient(id,name){
  if(!current()||sending||typeof id!=="string"||!id.startsWith("ordinary-network-")||id===ownActorId||typeof name!=="string")return;
  if(selected!==id){selected=id;input.value="";pending=null;}people.set(id,name);render();input.focus();
 }
 function put(m){
  if(!m||m.channel!=="private"||m.kind!=="text"||m.state!=="active"||typeof m.messageId!=="string"||messages.has(m.messageId)||
    typeof m.authorDisplayName!=="string"||typeof m.recipientDisplayName!=="string"||typeof m.content?.text!=="string"||
    ![m.authorActorId,m.recipientActorId].includes(ownActorId))return;
  const peer=other(m);if(typeof peer.id!=="string"||peer.id===ownActorId)return;
  messages.set(m.messageId,m);people.set(peer.id,peer.name);
  const preview=bubble(m);preview.style.borderColor="rgba(120,180,255,.85)";preview.prepend(el("span","","✉ ЛС "));publicUI.privatePreview.append(preview);publicUI.privatePreview.hidden=false;
  while(publicUI.privatePreview.children.length>200)publicUI.privatePreview.firstElementChild.remove();
 }
 function dispose(){
  if(disposed)return;disposed=true;if(timer)clearTimeout(timer);api.dispose();messages.clear();people.clear();pending=null;selected=null;delete panel.dataset.historyReady;contacts.replaceChildren();log.replaceChildren();input.value="";input.disabled=true;button.disabled=true;publicUI.privatePreview.replaceChildren();publicUI.privatePreview.hidden=true;status.textContent="Сессия изменилась. Обнови страницу.";window.removeEventListener(G.SocialSession.SESSION_EVENT,dispose);
 }
 window.addEventListener(G.SocialSession.SESSION_EVENT,dispose);window.addEventListener("pagehide",dispose,{once:true});
 async function poll(){
  if(!current()||polling)return;polling=true;if(timer)clearTimeout(timer);
  try{
   const oldCount=messages.size;
   for(let i=0;i<4;i++){
    const result=await api.listOrdinaryPrivateMessages(after);
    if(!current())return;
    if(!Array.isArray(result?.messages)||!Number.isSafeInteger(result.nextAfter)||result.nextAfter<after||typeof result.hasMore!=="boolean"||(result.hasMore&&result.nextAfter===after))throw Error("DM_HISTORY_INVALID");
    result.messages.forEach(put);after=result.nextAfter;if(!result.hasMore)break;
   }
   panel.dataset.historyReady="true";
   if(messages.size!==oldCount)render();
   if(status.textContent==="История лички пока недоступна.")status.textContent="";
  }catch(e){if(e?.status===401||e?.status===403){dispose();return;}if(current())status.textContent="История лички пока недоступна.";}
  finally{polling=false;if(current())timer=setTimeout(poll,2000);}
 }
 form.addEventListener("submit",async ev=>{
  ev.preventDefault();if(!current()||sending||!selected)return;const text=input.value;if(!text.trim()||text.length>2000)return;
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
