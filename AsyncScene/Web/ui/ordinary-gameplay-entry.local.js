// Local draft: choice of gameplay mode only. Never a session, account, wallet
// import or profile admission. Without backend binding network stays unavailable.
(function(root){
"use strict";
const G=root.Game=root.Game||{}, key="AsyncScene_ordinary_gameplay_mode_preference_v1";
let choice=null;
try{choice=root.localStorage.getItem(key);}catch(_){}
const blocked=choice==="server-owned";
let boundSessionId=null, target=null, reportBoundFailure=null;
// A departed document must never finish an earlier asynchronous entry.
let entryDeparted=false, entryComplete=false;
if(blocked)root.addEventListener("pagehide",()=>{
 entryDeparted=true;
 if(!entryComplete&&target){
  target.hidden=true;target.inert=true;target=null;
  // A spectator can already be awaiting its first poll while entry is
  // incomplete. Dispose the native controller so late replies cannot paint.
  try{G.SocialSpectator?.getActive?.()?.dispose?.();}catch(_){}
 }
},{once:true});
if(blocked){
 G.OrdinaryProgressMode="server-owned";
 // Blocking script runs before ordinary markup or any deferred game render.
 root.document.documentElement.classList.add("ordinary-network-entry-blocked");
 const style=root.document.createElement("style");
 style.textContent=`html.ordinary-network-entry-blocked #startScreen,
 html.ordinary-network-entry-blocked #left,
 html.ordinary-network-entry-blocked #mobilePanelShell,
 html.ordinary-network-entry-blocked #btnMenu,
 html.ordinary-network-entry-blocked #mobilePanelTabs {display:none!important}
 html.ordinary-network-entry-blocked #app{display:block!important;height:auto!important}
 html.ordinary-network-entry-blocked #right,html.ordinary-network-entry-blocked #topBar,html.ordinary-network-entry-blocked #balance{display:flex!important}
 html.ordinary-network-entry-blocked:not(.ordinary-network-entry-ready) #balance{visibility:hidden!important}
 #ordinaryNetworkUnavailable.ordinary-network-connected{position:relative;left:auto;right:auto;bottom:auto;margin:12px auto;max-width:40em}
 #ordinaryNetworkUnavailable{position:fixed;left:12px;right:12px;bottom:24px;padding:1em;max-width:40em;margin:auto;background:var(--surface,var(--bg,#fff));color:var(--text,#111);border:1px solid var(--line,#aaa);z-index:1000}`;
 root.document.head.appendChild(style);
}
function chooseNetwork(state,status){
 // Only the existing settled ordinary local profile offers this preference.
 // History.forState is existing eligibility for this menu, not mode inference.
 if(blocked||!G.OrdinaryHistory?.forState?.(state))return;
 if(G.OrdinaryWorld?.captureConfirmed?.()?.kind!=="saved"){
  status.textContent="Сначала заверши текущие действия и сохрани локальную игру.";return;
 }
 try{root.localStorage.setItem(key,"server-owned");}catch(_){status.textContent="Не удалось сохранить выбор режима.";return;}
 // Current page remains local until pagehide closes the existing checkpoint.
 root.location.reload();
}
function returnLocal(status){
 try{root.localStorage.removeItem(key);}catch(_){status.textContent="Не удалось сохранить выбор режима.";return;}
 if(boundSessionId&&G.SocialConfig?.canOpenLocalPlay?.()){G.SocialConfig.openLocalPlay();return;}
 root.location.reload();
}
function showUnavailable(UI){
 if(!blocked)return false;
 const d=root.document,app=d.getElementById("app");
 if(app)app.inert=true; // visible balance only; no local interaction
 UI?.renderOrdinaryEntryUnavailable?.();
 if(["mePoints","meRep","meWins","meInfluence"].every(id=>d.getElementById(id)?.textContent==="—"))
  d.documentElement.classList.add("ordinary-network-entry-ready");
 if(d.getElementById("ordinaryNetworkUnavailable"))return true;
 const panel=d.createElement("section");panel.id="ordinaryNetworkUnavailable";panel.setAttribute("aria-labelledby","ordinaryNetworkTitle");
 const title=d.createElement("h2");title.id="ordinaryNetworkTitle";title.textContent="Сетевой режим пока недоступен";
 const info=d.createElement("p");info.textContent="Локальная игра не запущена. Серверные показатели появятся только после подключения отдельного сетевого профиля.";
 const status=d.createElement("p");status.setAttribute("role","status");
 const b=d.createElement("button");b.type="button";b.className="btn";b.textContent="Вернуться в локальную игру";b.addEventListener("click",()=>returnLocal(status));
 const retry=d.createElement("button");retry.type="button";retry.className="btn";retry.id="ordinaryNetworkRetry";
 retry.textContent="Повторить подключение";retry.hidden=true;retry.addEventListener("click",()=>{
  if(entryDeparted){try{if(root.localStorage.getItem(key)!=="server-owned"){status.textContent="Режим изменился. Выбери локальную игру явно.";return;}}catch(_){status.textContent="Не удалось проверить режим.";return;}}
  root.location.reload();
 });
 const unavailable=text=>{status.textContent=text;retry.hidden=false;};
 reportBoundFailure=unavailable;
 // No second automatic boot from a retained document. An interrupted
 // initial connection must be retried through the normal entry path.
 root.addEventListener("pageshow",event=>{if(event.persisted&&entryDeparted&&!entryComplete){unavailable("Подключение было прервано. Повтори подключение.");}});
 const sessionChanged=()=>unavailable("Сетевой вход изменился. Повтори подключение.");
 panel.append(title,info,b,retry,status);d.body.appendChild(panel);b.focus();
 // Existing session and native own-profile read are mandatory. No signup,
 // key allocation, admission, local-wallet import, or production requests.
 const connect=()=>void (async()=>{
  if(entryDeparted)return;
  const cfg=G.SocialConfig?.ordinaryDraftConfig?.();
  if(!cfg?.enabled)return;
  status.textContent="Подключаем сетевой профиль…";
  const session=await G.SocialSession?.getSession(cfg.apiOrigin);
  if(entryDeparted)return;
  if(!session?.sessionId){unavailable("Сетевой вход не подтверждён. Войди штатным способом.");return;}
  const api=G.SocialApi?.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
  let me;
  try{me=await api?.me();}catch(error){
   if(entryDeparted)return;
   unavailable(error?.code==="NETWORK_ERROR"||error?.status>=500
     ?"Нет связи с сервером. Попробуй подключиться снова."
     :error?.status===401||error?.status===403
      ?"Сетевой вход не подтверждён. Войди штатным способом."
      :"Не удалось подтвердить сетевой профиль. Попробуй подключиться снова.");return;
  }
  if(entryDeparted)return;
  if(me?.role!=="citizen"||me?.ranklessFirstBattle===true||me?.ordinaryProgressMode!=="server-owned"||
     me?.ordinaryProgress?.kind!=="available"){unavailable("Сетевой профиль пока не подтверждён.");return;}
  const current=await G.SocialSession.getSession(cfg.apiOrigin);
  if(entryDeparted)return;
  if(current?.sessionId!==session.sessionId){unavailable("Сетевой вход изменился. Повтори подключение.");return;}
  status.textContent="";retry.hidden=true;
  boundSessionId=session.sessionId;target=d.createElement("div");
  target.id="ordinaryNetworkBattleMount";
  panel.classList.add("ordinary-network-connected");title.textContent="Сетевой режим";
  info.textContent="Отдельный сетевой профиль. Локальная игра не запущена.";
  panel.append(target);await G.SocialBattles?.boot?.();
  if(entryDeparted)return;
  const territorySession=await G.SocialSession.getSession(cfg.apiOrigin);
  if(entryDeparted)return;
  if(territorySession?.sessionId!==session.sessionId){sessionChanged();return;}
  const zones=G.OrdinaryTerritory?.zones;
  if(zones&&Object.hasOwn(zones,me.ordinaryTerritoryId)&&typeof api.moveOrdinaryTerritory==="function"){
   const section=d.createElement("section"),label=d.createElement("label"),select=d.createElement("select"),notice=d.createElement("p");
   select.id="ordinaryNetworkTerritorySelect";label.htmlFor=select.id;label.textContent="Территория";select.className="input";
   for(const [id,z] of Object.entries(zones)){const opt=d.createElement("option");opt.value=id;opt.textContent=z.name+" · "+z.label;select.append(opt);}
   let confirmed=me.ordinaryTerritoryId,disposed=false;select.value=confirmed;notice.setAttribute("role","status");
   const dispose=()=>{disposed=true;confirmed="";select.disabled=true;select.replaceChildren();section.remove();root.removeEventListener(G.SocialSession.SESSION_EVENT,dispose);};
   root.addEventListener(G.SocialSession.SESSION_EVENT,dispose);root.addEventListener("pagehide",dispose,{once:true});
   select.addEventListener("change",async()=>{
    if(disposed||select.disabled)return;
    const requested=select.value;select.disabled=true;select.value=confirmed;
    try{
     const before=await G.SocialSession.getSession(cfg.apiOrigin);if(disposed||before?.sessionId!==session.sessionId){dispose();return;}
     let result;try{result=await api.moveOrdinaryTerritory(requested);}catch(_){result=await api.me();}
     const fresh=await G.SocialSession.getSession(cfg.apiOrigin);if(disposed||fresh?.sessionId!==session.sessionId){dispose();return;}
     if(result?.actorId!==me.actorId||result.ordinaryProgressMode!=="server-owned"||!Object.hasOwn(zones,result.ordinaryTerritoryId))throw Error("unconfirmed territory");
     confirmed=result.ordinaryTerritoryId;select.value=confirmed;
     notice.textContent=confirmed===requested?"Переход сохранён.":"Сначала заверши текущий спор.";
     await G.SocialBattles?.controller?.start?.();
    }catch(_){notice.textContent="Не удалось подтвердить переход.";}
    finally{if(!disposed){select.value=confirmed;select.disabled=false;}}
   });
   section.append(label,select,notice);panel.insertBefore(section,target);
  }
  await G.SocialSpectator?.boot?.();
  if(entryDeparted)return;
  if(cfg.publicChat===true){
   const module=await import("../social/ordinary-public-chat.local.mjs");
   if(entryDeparted)return;
   const privateModule=cfg.privateChat===true?await import("../social/ordinary-private-chat.local.mjs"):null;
   if(entryDeparted)return;
   const fresh=await G.SocialSession.getSession(cfg.apiOrigin);
   if(entryDeparted)return;
   if(fresh?.sessionId!==session.sessionId){sessionChanged();return;}
   {
    let privateUI=null,panelUI=null;
    if(cfg.networkPanels===true){
     const layout=await import("../social/ordinary-network-panels.local.mjs");
     if(entryDeparted)return;
     const latest=await G.SocialSession.getSession(cfg.apiOrigin);
     if(entryDeparted)return;
     if(latest?.sessionId!==session.sessionId){sessionChanged();return;}
     panelUI=layout.mountOrdinaryNetworkPanels(target,panel,{privateChat:!!privateModule});
    }
    const ownActorId="ordinary-network-"+me.actorId;
    const publicUI=module.mountOrdinaryPublicChat(target,cfg,session.sessionId,{ownActorId,
      onRecipient:privateModule?(id,name)=>{panelUI?.select("dm");privateUI?.selectRecipient(id,name);}:null});
    if(privateModule&&publicUI)privateUI=privateModule.mountOrdinaryPrivateChat(target,cfg,session.sessionId,ownActorId,publicUI);
   }
  }
  entryComplete=true;
 })().catch(()=>{if(!entryDeparted)unavailable(boundSessionId
   ?"Не удалось завершить подключение. Повтори подключение."
   :"Не удалось подтвердить сетевой профиль. Попробуй подключиться снова.");});
 // ui-boot is deferred before the social session/API/renderer scripts.
 // At readyState "interactive" they may not have executed yet.
 if(G.SocialSession&&G.SocialApi&&G.SocialBattles&&G.SocialSpectator)connect();
 else d.addEventListener("DOMContentLoaded",connect,{once:true});
 return true;
}
function renderMenu(state){
 const d=root.document,body=d.getElementById("menuBody"),existing=d.getElementById("ordinaryNetworkChoice");
 if(!body||blocked||!G.OrdinaryHistory?.forState?.(state)){existing?.remove();return;}
 const label=G.SocialConfig?.ordinaryDraftConfig?.()?.enabled?"Сетевой режим":"Сетевой режим (пока недоступен)";
 if(existing){const button=existing.querySelector("button");if(button)button.textContent=label;return;}
 const row=d.createElement("div");row.id="ordinaryNetworkChoice";
 const b=d.createElement("button");b.type="button";b.className="btn";b.textContent=label;
 const status=d.createElement("p");status.setAttribute("role","status");b.addEventListener("click",()=>chooseNetwork(state,status));row.append(b,status);body.appendChild(row);
}
G.OrdinaryGameplayEntry=Object.freeze({blocked:()=>blocked,showUnavailable,renderMenu,networkMount:()=>target,acceptsSession:id=>!(entryDeparted&&!entryComplete)&&!!boundSessionId&&id===boundSessionId,
 notifyOwnPresentationFailure(id,source){
  if(!blocked||!boundSessionId||id!==boundSessionId||!source||G.OrdinaryProgressTopbar!==source||!reportBoundFailure)return false;
  reportBoundFailure("Не удалось показать сетевые показатели. Повтори подключение.");return true;
 }});
})(window);
