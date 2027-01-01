/* Explicit closed owner test caller only. Not auto-installed, no DOM text,
   input values, URLs, stack, cookies, storage reads, or network transmission. */
const ACTIONS=Object.freeze({btnStart:"START",btnSend:"CHAT_SEND",lightObReveal:"LIGHT_OB_REVEAL",mobileTabDm:"DM_TAB",mobileTabBattles:"BATTLES_TAB",mobileTabEvents:"EVENTS_TAB",ordinaryChatStickerBtn:"CHAT_STICKER",ordinaryDmStickerBtn:"DM_STICKER"});
const TYPES=Object.freeze({script:"SCRIPT",link:"LINK",css:"STYLE",img:"IMAGE",image:"IMAGE",font:"FONT",fetch:"FETCH",xmlhttprequest:"FETCH"});
const installed=new WeakMap();
export function attachBrowserObservers({window,recorder,mode}){
 if(mode!=="owner_test"||!window?.document||!recorder?.record)return {kind:"disabled",dispose(){}};
 if(installed.has(window))return {kind:"already_installed",dispose(){}};
 const d=window.document,remove=[],seenResources=new WeakSet();let active=true;
 function observe(eventCode,reason="NONE",outcome="OK",data={}){
  if(!active)return;try{recorder.record("ui",eventCode,recorder.newOperation(),{phase:"OBSERVE",outcome,reason,...data});}catch(_){}
 }
 function bind(target,name,fn){target.addEventListener(name,fn,true);remove.push(()=>target.removeEventListener(name,fn,true));}
 function resourceClass(kind){const k=typeof kind==="string"?kind.toLowerCase():"";return Object.hasOwn(TYPES,k)?TYPES[k]:"OTHER";}
 function recordResources(entries){
  for(const entry of entries||[]){try{
   if(!entry||typeof entry!=="object"||seenResources.has(entry))continue;
   seenResources.add(entry);
   const duration=Number.isFinite(entry.duration)&&entry.duration>=0?Math.round(entry.duration):undefined;
   observe("BOOT.RESOURCE","NONE","UNKNOWN",{resourceClass:resourceClass(entry.initiatorType),...(Number.isSafeInteger(duration)?{durationMs:duration}:{})});
  }catch(_){}}
 }
 bind(d,"click",event=>{
  try{const element=event.target?.closest?.('button,[role="button"],a[data-action],[data-telemetry-action],[data-action]');
   if(!element)return;
   const candidate=element.getAttribute?.("data-telemetry-action")||element.getAttribute?.("data-action")||element.id;
   const actionCode=typeof candidate==="string"&&Object.hasOwn(ACTIONS,candidate)?ACTIONS[candidate]:"UNMAPPED";
   observe("UI.CLICK","NONE","UNKNOWN",{actionCode});
  }catch(_){}
 });
 bind(d,"visibilitychange",()=>observe(d.hidden?"UI.BACKGROUND":"UI.FOREGROUND","NONE","UNKNOWN"));
 bind(window,"pagehide",()=>observe("UI.PAGE_HIDE","NONE","UNKNOWN"));
 bind(window,"pageshow",e=>{if(e.persisted)observe("WORLD.BFCACHE_RETURN","NONE","UNKNOWN");});
 bind(window,"error",e=>{
  const kind=e.target===window||e.target===d?null:e.target?.tagName;
  if(kind)observe("ERROR.RESOURCE","RESOURCE_ERROR","FAIL",{resourceClass:resourceClass(kind)});
  else observe("ERROR.EXCEPTION","INTERNAL","FAIL");
 });
 bind(window,"unhandledrejection",()=>observe("ERROR.UNHANDLED_REJECTION","INTERNAL","FAIL"));
 let observer=null;
 try{
  if(typeof window.PerformanceObserver==="function"){observer=new window.PerformanceObserver(list=>recordResources(list.getEntries()));observer.observe({type:"resource",buffered:true});}
  else recordResources(window.performance?.getEntriesByType?.("resource"));
 }catch(_){}
 // This event refers only to the observer being installed, not to game readiness.
 observe("BOOT.LOAD","NONE","UNKNOWN");
 const handle={kind:"installed",dispose(){if(installed.get(window)!==handle)return;active=false;try{observer?.disconnect()}catch(_){}for(const off of remove)try{off()}catch(_){}installed.delete(window);}};
 installed.set(window,handle);return handle;
}
