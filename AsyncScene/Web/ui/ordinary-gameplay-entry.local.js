// Local draft: choice of gameplay mode only. Never a session, account, wallet
// import or profile admission. Without backend binding network stays unavailable.
(function(root){
"use strict";
const G=root.Game=root.Game||{}, key="AsyncScene_ordinary_gameplay_mode_preference_v1";
let choice=null;
try{choice=root.localStorage.getItem(key);}catch(_){}
const blocked=choice==="server-owned";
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
 panel.append(title,info,b,status);d.body.appendChild(panel);b.focus();return true;
}
function renderMenu(state){
 const d=root.document,body=d.getElementById("menuBody"),existing=d.getElementById("ordinaryNetworkChoice");
 if(!body||blocked||!G.OrdinaryHistory?.forState?.(state)){existing?.remove();return;}
 if(existing)return;
 const row=d.createElement("div");row.id="ordinaryNetworkChoice";
 const b=d.createElement("button");b.type="button";b.className="btn";b.textContent="Сетевой режим (пока недоступен)";
 const status=d.createElement("p");status.setAttribute("role","status");b.addEventListener("click",()=>chooseNetwork(state,status));row.append(b,status);body.appendChild(row);
}
G.OrdinaryGameplayEntry=Object.freeze({blocked:()=>blocked,showUnavailable,renderMenu});
})(window);
