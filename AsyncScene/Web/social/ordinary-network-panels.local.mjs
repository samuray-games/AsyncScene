// Presentation only for the isolated ordinary signed network game. Existing
// controllers remain owners of data, input, and card navigation; no local
// world, profile, request or timer is started by the panel switch.
export function mountOrdinaryNetworkPanels(target,panel,{privateChat=false}={}){
 if(!target||!panel||target.parentNode!==panel||target.dataset.networkPanel)return null;
 const d=target.ownerDocument,win=d.defaultView;
 const style=d.createElement("style");
 style.textContent=`
 #ordinaryNetworkUnavailable.ordinary-network-panel-mode{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;position:fixed;left:0;right:0;top:var(--ordinary-network-panel-top,0px);bottom:0;max-width:100%;width:auto;margin:0;padding:8px;overflow:hidden}
 .ordinary-network-panel-mode>#ordinaryNetworkBattleMount{flex:1;min-height:0;overflow:auto;position:relative}
 .ordinary-network-panel-mode>.ordinary-network-tabs{display:flex;flex:none;gap:4px;justify-content:stretch}
 .ordinary-network-panel-mode>.ordinary-network-tabs>button{flex:1;min-height:44px}
 .ordinary-network-panel-mode>.ordinary-network-tabs>button[aria-pressed="true"]{outline:2px solid currentColor;outline-offset:-2px;font-weight:bold}
 #ordinaryNetworkBattleMount[data-network-panel="square"]>.sb-ordinary-links,
 #ordinaryNetworkBattleMount[data-network-panel="square"]>.sp-ordinary-events,
 #ordinaryNetworkBattleMount[data-network-panel="square"]>#ordinaryNetworkPrivateChat{display:none}
 #ordinaryNetworkBattleMount[data-network-panel="dm"]>:not(#ordinaryNetworkPrivateChat),
 #ordinaryNetworkBattleMount[data-network-panel="battles"]>:not(.sb-ordinary-links),
 #ordinaryNetworkBattleMount[data-network-panel="events"]>:not(.sp-ordinary-events){display:none}
 #ordinaryNetworkBattleMount[data-network-panel="square"]>#ordinaryNetworkPublicChat,
 #ordinaryNetworkBattleMount[data-network-panel="dm"]>#ordinaryNetworkPrivateChat{min-height:0}
 #ordinaryNetworkBattleMount[data-network-panel="square"]>#ordinaryNetworkPublicChat>.chatLog,
 #ordinaryNetworkBattleMount[data-network-panel="dm"]>#ordinaryNetworkPrivateChat>.chatLog{max-height:65dvh!important}
 `;
 d.head.append(style);panel.classList.add("ordinary-network-panel-mode");
 const top=d.getElementById("topBar");
 const fit=()=>panel.style.setProperty("--ordinary-network-panel-top",Math.max(0,top?.getBoundingClientRect().bottom??0)+"px");
 fit();win.addEventListener("resize",fit);
 const observer=top&&typeof win.ResizeObserver==="function"?new win.ResizeObserver(fit):null;observer?.observe(top);
 const nav=d.createElement("nav");nav.className="ordinary-network-tabs";nav.setAttribute("aria-label","Игровые панели");
 const buttons=new Map(), labels=[["square","Площадь"],...(privateChat?[["dm","Личка"]]:[]),["battles","Споры"],["events","События"]];
 let disposed=false;
 function select(name,{toggle=false}={}){
  if(disposed||!buttons.has(name))return false;
  const next=toggle&&target.dataset.networkPanel===name?"square":name;
  target.dataset.networkPanel=next;
  for(const [id,b] of buttons)b.setAttribute("aria-pressed",String(id===next));
  target.scrollTop=0;return true;
 }
 for(const [id,label] of labels){
  const b=d.createElement("button");b.className="btn";b.type="button";b.dataset.networkTab=id;b.textContent=label;
  b.addEventListener("click",()=>select(id,{toggle:true}));buttons.set(id,b);nav.append(b);
 }
 panel.append(nav);select("square");
 // Existing links open the same actual cards in the square. Reveal the
 // original target before their own handlers scroll/focus it.
 function jump(e){if(e.target?.closest?.("button.sb-jump,button.sp-jump"))select("square");}
 target.addEventListener("click",jump,true);
 const dispose=()=>{if(disposed)return;disposed=true;observer?.disconnect();win.removeEventListener("resize",fit);target.removeEventListener("click",jump,true);for(const b of buttons.values())b.disabled=true;win.removeEventListener("pagehide",dispose);win.removeEventListener(win.Game.SocialSession.SESSION_EVENT,dispose);};
 win.addEventListener("pagehide",dispose,{once:true});
 win.addEventListener(win.Game.SocialSession.SESSION_EVENT,dispose);
 return Object.freeze({select});
}
