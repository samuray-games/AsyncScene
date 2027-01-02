(function(){
/* Standalone prototype; no browser hooks, outbound requests, storage, or live player data. */
const LAYERS = new Set(["ui","client","server","test"]);
const DOMAINS = new Set(["BOOT","IDENTITY","NET","UI","BATTLE","NPC","ECON","OB","WORLD","TIMER","ERROR"]);
const PHASES = new Set(["START","END","RETRY","SKIP","OBSERVE"]);
const OUTCOMES = new Set(["OK","FAIL","TIMEOUT","DENIED","PENDING","SKIPPED","UNKNOWN"]);
const REASONS = new Set(["NONE","UNAVAILABLE","INVALID_STATE","INVALID_INPUT","SESSION_REJECTED","ACCESS_DENIED","NETWORK_ERROR","DEADLINE","SAVE_FAILED","CONFLICT","DUPLICATE","NOT_APPLICABLE","NO_EVIDENCE","INTERNAL","RESOURCE_ERROR"]);
const KNOWN_EVENTS = new Set([
 "BOOT.LOAD","BOOT.RESOURCE","BOOT.READY","IDENTITY.ENTRY","IDENTITY.SESSION","IDENTITY.EXIT",
 "NET.REQUEST","NET.RESPONSE","NET.RETRY","UI.ACTION","UI.PANEL","UI.VISIBLE","UI.CLICK","UI.FOCUS","UI.BACKGROUND","UI.FOREGROUND","UI.PAGE_HIDE","UI.OWN_PUBLIC_APPEND","UI.OWN_DM_APPEND","WORLD.BFCACHE_RETURN","WORLD.CHECKPOINT_READBACK",
 "BATTLE.INVITE","BATTLE.ADMIT","BATTLE.COMMIT","BATTLE.REVEAL","BATTLE.VOTE","BATTLE.SETTLE","BATTLE.ARCHIVE","BATTLE.REMATCH",
 "NPC.SELECT","NPC.REPLY","NPC.DELIVER","NPC.CONTACT","ECON.TRANSFER","ECON.REP","ECON.INFLUENCE",
 "OB.TRIGGER","OB.SAVE","OB.SHOW","OB.DISMISS","WORLD.CHECKPOINT","WORLD.RESTORE","TIMER.ARM","TIMER.FIRE","TIMER.CANCEL","ERROR.EXCEPTION","ERROR.RESOURCE","ERROR.UNHANDLED_REJECTION"
]);
const FIELDS=new Set(["schema","mode","runId","build","layer","sequence","elapsedMs","eventCode","operationId","phase","outcome","reason","durationMs","currency","amount","before","after","actionCode","resourceClass"]);
const id=(v,prefix)=>typeof v==="string"&&new RegExp("^"+prefix+"-[0-9a-f]{8,32}$").test(v);
const int=v=>Number.isSafeInteger(v)&&v>=0;
const MAX=20000;
function validate(event){
 if(!event||typeof event!=="object"||Array.isArray(event))return "SHAPE";
 if(Object.keys(event).some(k=>!FIELDS.has(k)))return "UNKNOWN_FIELD";
 if(event.schema!==1||event.mode!=="owner_test"||!id(event.runId,"run")||!id(event.operationId,"op")||
   typeof event.build!=="string"||!/^([0-9a-f]{40}|fixture-[0-9a-f]{8})$/.test(event.build)||
   !LAYERS.has(event.layer)||!int(event.sequence)||!int(event.elapsedMs)||!KNOWN_EVENTS.has(event.eventCode)||
   !PHASES.has(event.phase)||!OUTCOMES.has(event.outcome)||!REASONS.has(event.reason))return "INVALID_FIELD";
 if(event.phase==="START"&&event.outcome!=="PENDING")return "START_NOT_PENDING";
 if(event.phase==="END"&&event.outcome==="PENDING")return "END_PENDING";
 if(event.durationMs!==undefined&&!int(event.durationMs))return "INVALID_DURATION";
 if(event.actionCode!==undefined&&(event.eventCode!=="UI.CLICK"||!["START","CHAT_SEND","LIGHT_OB_REVEAL","DM_TAB","BATTLES_TAB","EVENTS_TAB","CHAT_STICKER","DM_STICKER","UNMAPPED"].includes(event.actionCode)))return "INVALID_ACTION";
 if(event.resourceClass!==undefined&&(!["BOOT.RESOURCE","ERROR.RESOURCE"].includes(event.eventCode)||!["SCRIPT","STYLE","LINK","IMAGE","FONT","FETCH","OTHER"].includes(event.resourceClass)))return "INVALID_RESOURCE";
 const moneyFields=["currency","amount","before","after"].some(k=>Object.hasOwn(event,k));
 if(moneyFields&&(!event.eventCode.startsWith("ECON.")||!["POINTS","REP","INFLUENCE"].includes(event.currency)||
  !int(event.amount)||!int(event.before)||!int(event.after)))return "INVALID_ECON_FIELDS";
 return null;
}
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
function parseTrace(events){
 if(!Array.isArray(events)||events.length>MAX)throw Error("TRACE_LIMIT");
 const accepted=[],rejected=[],seen=new Map(),layers=new Map(),ops=new Map();let run=null,build=null,duplicates=0;
 for(let i=0;i<events.length;i++){
  const e=events[i],err=validate(e);
  if(err){rejected.push({index:i,reason:err});continue;}
  if(run!==null&&(run!==e.runId||build!==e.build)){rejected.push({index:i,reason:"MIXED_RUN_OR_BUILD"});continue;}
  run=e.runId;build=e.build;
  const key=e.layer+":"+e.sequence,fingerprint=canonical(e);
  if(seen.has(key)){if(seen.get(key)===fingerprint)duplicates++;else rejected.push({index:i,reason:"CONFLICTING_SEQUENCE"});continue;}
  seen.set(key,fingerprint);accepted.push(e);
  (layers.get(e.layer)??(layers.set(e.layer,[]),layers.get(e.layer))).push(e);
  (ops.get(e.operationId)??(ops.set(e.operationId,[]),ops.get(e.operationId))).push(e);
 }
 const gaps=[],firstFailures=[];
 for(const [layer,rows] of layers){
  rows.sort((a,b)=>a.sequence-b.sequence);
  for(let i=1;i<rows.length;i++){const prev=rows[i-1],cur=rows[i];if(cur.sequence!==prev.sequence+1)gaps.push({layer,after:prev.sequence,before:cur.sequence,reason:"SEQUENCE_GAP"});if(cur.elapsedMs<prev.elapsedMs)gaps.push({layer,after:prev.sequence,before:cur.sequence,reason:"MONOTONIC_REGRESSION"});}
  const failure=rows.find(e=>["FAIL","DENIED","TIMEOUT"].includes(e.outcome));
  if(failure)firstFailures.push({layer,sequence:failure.sequence,eventCode:failure.eventCode,operationId:failure.operationId,outcome:failure.outcome,reason:failure.reason});
 }
 const operations=[];
 for(const [operationId,rows] of ops){
  const tracks=[];
  for(const layer of new Set(rows.map(r=>r.layer))){
   const local=rows.filter(r=>r.layer===layer).sort((a,b)=>a.sequence-b.sequence);
   const byKind=new Map();
   for(const e of local){const track=byKind.get(e.eventCode)??{pending:0,ends:0,errors:0,last:"UNKNOWN"};if(e.phase==="START")track.pending++;if(e.phase==="END"){track.ends++;if(track.pending>0)track.pending--;else track.errors++;track.last=e.outcome;}byKind.set(e.eventCode,track);}
   tracks.push({layer,steps:[...byKind].map(([eventCode,t])=>({eventCode,closed:t.ends,pending:t.pending,orphanEnds:t.errors,status:t.pending||t.errors?"NO_EVIDENCE":t.ends?t.last:"OBSERVED"}))});
  }
  operations.push({operationId,tracks});
 }
 const observedDomains=[...new Set(accepted.map(e=>e.eventCode.split(".")[0]))];
 return {runId:run,build,counts:{accepted:accepted.length,duplicates,rejected:rejected.length},rejected,gaps,firstFailures,operations,coverage:[...DOMAINS].map(domain=>({domain,status:observedDomains.includes(domain)?"OBSERVED":"NO_EVIDENCE"})),timelineByLayer:Object.fromEntries(layers)};
}
const CI_FAILURES=Object.freeze({
 "page.evaluate: Error: direct win unavailable":"FIXTURE_DIRECT_WIN_UNAVAILABLE",
 "page.evaluate: Error: direct decisive outcome unavailable":"FIXTURE_DIRECT_DECISIVE_UNAVAILABLE"
});
const CI_MARKER=/^(?:[0-9TZ:.+-]+\s+)?(docs|AsyncScene\/Web)\s+(MINI_OB_[A-Z0-9_]+_PASS)$/;
function parseCi(log,expected=[]){
 if(typeof log!=="string"||log.length>10_000_000)throw Error("LOG_LIMIT");
 const seen=[],failures=[];
 for(const line of log.split(/\r?\n/)){
  const marker=line.match(CI_MARKER);if(marker)seen.push({tree:marker[1],stage:marker[2]});
  const tail=line.replace(/^[0-9TZ:.+-]+\s+/,"");
  if(Object.hasOwn(CI_FAILURES,tail))failures.push({code:CI_FAILURES[tail]});
  else if(/^docs PAGE_ERROR_PHASE |^AsyncScene\/Web PAGE_ERROR_PHASE /.test(tail)&&tail.includes("/v1/me")&&tail.includes("access control checks"))failures.push({code:"RELOAD_ACCESS_CONTROL"});
 }
 return {observed:seen,expected:expected.map(x=>({...x,status:seen.some(s=>s.tree===x.tree&&s.stage===x.stage)?"PASS_EVIDENCE":"NO_EVIDENCE"})),firstFailure:failures[0]??null,failures,limitations:"Markers prove only the stated step; whole-job conclusion is separate."};
}
/* The expected contract is supplied independently by the test, never by an
 event itself. A denied forbidden action can therefore be a successful test. */
function compareExpected(report,requirements){
 if(!Array.isArray(requirements)||requirements.length>MAX)throw Error("EXPECTATION_LIMIT");
 const assertions=[],matchedNegative=new Set();
 for(const r of requirements){
  if(!LAYERS.has(r.layer)||!KNOWN_EVENTS.has(r.eventCode)||!id(r.operationId,"op")||
     !Number.isSafeInteger(r.occurrence)||r.occurrence<1||!OUTCOMES.has(r.outcome))throw Error("INVALID_EXPECTATION");
  const events=(report.timelineByLayer[r.layer]??[]).filter(e=>e.operationId===r.operationId&&e.eventCode===r.eventCode&&e.phase==="END");
  const actual=events[r.occurrence-1];
  const status=!actual?"NO_EVIDENCE":actual.outcome===r.outcome?"PASS":"FAIL";
  if(status==="PASS"&&["DENIED","FAIL","TIMEOUT"].includes(actual.outcome))matchedNegative.add(r.layer+":"+actual.sequence);
  assertions.push({layer:r.layer,eventCode:r.eventCode,operationId:r.operationId,occurrence:r.occurrence,expected:r.outcome,actual:actual?.outcome??null,status});
 }
 const unexpectedNegatives=[];
 for(const [layer,events] of Object.entries(report.timelineByLayer)){
  for(const e of events){if(["DENIED","FAIL","TIMEOUT"].includes(e.outcome)&&!matchedNegative.has(layer+":"+e.sequence))unexpectedNegatives.push({layer,sequence:e.sequence,eventCode:e.eventCode,outcome:e.outcome,reason:e.reason});}
 }
 return {assertions,unexpectedNegatives};
}


/* Explicit owner-test only, in-memory and bounded; no transport or global hooks. */
function createRecorder({mode,runId,build,now,maxEvents=20000}){
 if(mode!=="owner_test")throw Error("RECORDER_DISABLED");
 if(typeof now!=="function"||!Number.isSafeInteger(maxEvents)||maxEvents<1||maxEvents>20000)throw Error("RECORDER_CONFIG");
 let operationCounter=0,dropped=0,rejected=0;const rows=[],sequences=new Map(),lastTime=new Map();
 function newOperation(){if(operationCounter>=0xffffffff)throw Error("OP_LIMIT");return "op-"+(++operationCounter).toString(16).padStart(8,"0");}
 function record(layer,eventCode,operationId,{phase,outcome,reason="NONE",durationMs,currency,amount,before,after,actionCode,resourceClass}){
  try{
   const elapsedMs=Math.max(0,Math.floor(now()));
   if(!Number.isSafeInteger(elapsedMs)||elapsedMs<(lastTime.get(layer)??0)){rejected++;return false;}
   const sequence=(sequences.get(layer)??0)+1;
   const row={schema:1,mode,runId,build,layer,sequence,elapsedMs,eventCode,operationId,phase,outcome,reason};
   if(durationMs!==undefined)row.durationMs=durationMs;
   if(actionCode!==undefined)row.actionCode=actionCode;
   if(resourceClass!==undefined)row.resourceClass=resourceClass;
   if(currency!==undefined){row.currency=currency;row.amount=amount;row.before=before;row.after=after;}
   if(validate(row)){rejected++;return false;}
   sequences.set(layer,sequence);lastTime.set(layer,elapsedMs);
   if(rows.length>=maxEvents){dropped++;return false;}
   rows.push(Object.freeze(row));return true;
  }catch(_){rejected++;return false;}
 }
 return Object.freeze({newOperation,record,snapshot(){return {schema:1,mode,runId,build,dropped,rejected,events:rows.map(x=>({...x}))};}});
}

/* Explicit closed owner test caller only. Not auto-installed, no DOM text,
   input values, URLs, stack, cookies, storage reads, or network transmission. */
const ACTIONS=Object.freeze({btnStart:"START",btnSend:"CHAT_SEND",lightObReveal:"LIGHT_OB_REVEAL",mobileTabDm:"DM_TAB",mobileTabBattles:"BATTLES_TAB",mobileTabEvents:"EVENTS_TAB",ordinaryChatStickerBtn:"CHAT_STICKER",ordinaryDmStickerBtn:"DM_STICKER"});
const TYPES=Object.freeze({script:"SCRIPT",link:"LINK",css:"STYLE",img:"IMAGE",image:"IMAGE",font:"FONT",fetch:"FETCH",xmlhttprequest:"FETCH"});
const installed=new WeakMap();
function attachBrowserObservers({window,recorder,mode}){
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

/* Closed local test build only. No destination or account authorization. */
(function bootLocalOwnerFlightRecorder(window) {
 "use strict";
 const document=window.document;
 if(document?.currentScript?.getAttribute("data-owner-flight-recorder")!=="closed-local-v1"||
   !["localhost","127.0.0.1"].includes(window.location?.hostname))return;
 const MODE="owner_test",BUILD="014869c335ccfaaebeead1610e8b82a52c57f487";
 const OPT="polemia.ownerFlight.test.v1.enabled",PREFIX="polemia.ownerFlight.test.v1.slot.";
 const MAX_EVENTS=1000,MAX_BYTES=400000,SLOTS=4,TTL=30*24*60*60*1000;
 let session=null,observer=null,flushTimer=null,entry=null,ownReady=false,disabledReason="",toggle=null,status=null,maintenanceTimer=null,pausedForMode=false,manualStop=false,localScopeProof=null;
 let controlBox=null,observedStart=null,startVisibilityObserver=null;
 const storage=()=>window.localStorage;
 const opted=()=>{try{return storage().getItem(OPT)==="on";}catch(_){return false;}};
 function update(){if(!toggle||!status)return;toggle.textContent=opted()?"Выключить запись теста":"Включить запись теста";status.textContent=disabledReason||(!session?"Запись выключена":ownReady?"Запись включена: локальная игра":"Запись включена: запуск");}
 function dispose(){if(flushTimer!==null){window.clearTimeout(flushTimer);flushTimer=null;}observer?.dispose();observer=null;session=null;entry=null;ownReady=false;}
 function unavailable(){dispose();manualStop=true;disabledReason="Запись остановлена: локальное хранилище недоступно";update();}
 function nowRetention(){const n=window.Date.now();if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(n+TTL))throw Error("RETENTION_CLOCK");return n;}
 function expiryOf(row,at){return Number.isSafeInteger(row?.retentionStartedAt)&&row.retentionStartedAt>=0&&row.retentionStartedAt<=at&&row.retentionStartedAt+TTL>at?row.retentionStartedAt+TTL:0;}
 function purgeExpired(){
  const at=nowRetention();let next=Infinity;
  for(let i=0;i<SLOTS;i++){const key=PREFIX+i,raw=storage().getItem(key);if(raw===null)continue;let row=null;try{row=JSON.parse(raw);}catch(_){}const expiry=expiryOf(row,at);
   if(expiry===0){if(session?.key===key)dispose();storage().removeItem(key);if(storage().getItem(key)!==null)throw Error("RETENTION_REMOVE");}
   else next=Math.min(next,expiry);
  }return next;
 }
 function otherMode(){try{const G=window.Game,cfg=G?.SocialConfig?.read?.();return cfg?.enabled===true||G?.__S?.flags?.stage715Demo===true||(G?.OrdinaryProgressMode!=null&&G.OrdinaryProgressMode!=="ordinary-local");}catch(_){return true;}}
 function pauseMode(){dispose();pausedForMode=true;disabledReason="Запись приостановлена: другой режим";update();}
 function active(){
  if(!session)return false;
  if(!opted()){dispose();update();return false;}
  if(manualStop)return false;
  if(otherMode()){pauseMode();return false;}
  try{if(expiryOf(session,nowRetention())===0){dispose();purgeExpired();if(opted())start();return false;}}catch(_){unavailable();return false;}
  return true;
 }
 function ownScope(){
  try{
   const G=window.Game,cfg=G?.SocialConfig?.read?.();
   return cfg?.enabled===false&&cfg.reason==="FLAG_OFF"&&G.__S?.flags?.stage715Demo!==true&&
    (G.OrdinaryProgressMode==null||G.OrdinaryProgressMode==="ordinary-local");
  }catch(_){return false;}
 }
 function ownLocalSession(){try{return ownScope()&&typeof localScopeProof==="function"&&localScopeProof()===true;}catch(_){return false;}}
 function flush(){
  if(!active())return false;
  try{
   const previous=JSON.parse(storage().getItem(session.key)||"null");
   // Concurrent replacement of a bounded slot is not permission to overwrite it.
   if(previous?.runId!==session.runId){unavailable();return false;}
   const next=JSON.stringify({...session.recorder.snapshot(),retentionOrder:session.retentionOrder,retentionStartedAt:session.retentionStartedAt});
   if(next.length>MAX_BYTES){unavailable();return false;}
   storage().setItem(session.key,next);
   if(storage().getItem(session.key)!==next){unavailable();return false;}
   return true;
  }catch(_){unavailable();return false;}
 }
 function later(){if(flushTimer===null)flushTimer=window.setTimeout(()=>{flushTimer=null;flush();},250);}
 function rotate(){
  try{
   if(session&&!flush())return false;
   if(!opted()||manualStop)return false;
   purgeExpired();
   const slots=Array.from({length:SLOTS},(_,i)=>{
    const key=PREFIX+i;let row=null;try{const value=storage().getItem(key);if(value!==null)row=JSON.parse(value);}catch(_){}
    return {key,order:Number.isSafeInteger(row?.retentionOrder)&&row.retentionOrder>=0?row.retentionOrder:0};
   }).sort((a,b)=>a.order-b.order);
   const retentionOrder=Math.max(...slots.map(s=>s.order))+1;if(!Number.isSafeInteger(retentionOrder))throw Error("RETENTION_LIMIT");
   const random=new Uint8Array(16);window.crypto.getRandomValues(random);
   const runId="run-"+Array.from(random,n=>n.toString(16).padStart(2,"0")).join("");
   const start=window.performance.now();
   const recorder=createRecorder({mode:MODE,runId,build:BUILD,now:()=>window.performance.now()-start,maxEvents:MAX_EVENTS});
   const retentionStartedAt=nowRetention(),key=slots[0].key,next=JSON.stringify({...recorder.snapshot(),retentionOrder,retentionStartedAt});
   storage().setItem(key,next);if(storage().getItem(key)!==next)throw Error("STORAGE_VERIFY");
   session={key,runId,retentionOrder,retentionStartedAt,recorder,count:0};return true;
  }catch(_){unavailable();return false;}
 }
 function operation(){
  if(!active())return null;
  if(session.count>=MAX_EVENTS&&!rotate())return null;
  return {runId:session.runId,id:session.recorder.newOperation()};
 }
 function record(layer,code,token,data){
  if(!active()||!token||token.runId!==session.runId||typeof token.id!=="string")return false;
  const ok=session.recorder.record(layer,code,token.id,data);
  if(ok){session.count++;later();}return ok;
 }
 function observe(code,outcome="UNKNOWN",reason="NONE"){return record("client",code,operation(),{phase:"OBSERVE",outcome,reason});}
 // Canonical browser observers cannot record other profiles' contents. Generic
 // resource/boot/lifecycle errors only; non-start clicks need confirmed own local session (not a writer lease).
 const safeObserver={
  newOperation:()=>operation(),
  record(layer,code,token,data){
   if(!active())return false;
   if(ownReady&&!ownLocalSession()){ownReady=false;update();}
   if(code==="UI.CLICK"&&data?.actionCode!=="START"&&(!ownReady||!ownLocalSession()))return false;
   const ok=record(layer,code,token,data);
   if(ok&&["UI.PAGE_HIDE","UI.BACKGROUND"].includes(code))flush();
   return ok;
  }
 };
 function start(){
  if(session||!opted()||manualStop)return;
  if(otherMode()||(pausedForMode&&!ownScope())){pauseMode();return;}
  pausedForMode=false;disabledReason="";
  if(!rotate())return;
  observer=attachBrowserObservers({window,recorder:safeObserver,mode:MODE});ownReady=ownLocalSession()&&window.Game?.__S?.flags?.started===true;update();
 }
 function stopByUser(){
  if(active())flush();manualStop=true;pausedForMode=false;dispose();
  try{storage().setItem(OPT,"off");if(storage().getItem(OPT)!=="off")throw Error("OPTOUT_NOT_SAVED");disabledReason="";}
  catch(_){disabledReason="Запись остановлена здесь; отключение не сохранено, повтори";}
  update();scheduleMaintenance();
 }
 function enableByUser(){
  try{storage().setItem(OPT,"on");if(!opted())throw Error("OPTIN_NOT_SAVED");manualStop=false;start();scheduleMaintenance();}
  catch(_){unavailable();}
 }
 // One bounded local maintenance tick. Even when OFF it only removes
 // expired trace slots (no capture); a closed browser cannot run it.
 function scheduleMaintenance(){
  if(maintenanceTimer!==null){window.clearTimeout(maintenanceTimer);maintenanceTimer=null;}
  let expiry;try{expiry=purgeExpired();}catch(_){if(!manualStop)unavailable();return;}
  if(!manualStop&&opted()){
   if(session&&otherMode())pauseMode();
   if(!session&&(!pausedForMode||ownScope()))start();
  }
  const on=!manualStop&&opted();let delay;try{delay=on?1000:Math.min(2147483647,Math.max(1,expiry-nowRetention()));}catch(_){if(!manualStop)unavailable();return;}
  if(on||Number.isFinite(expiry))maintenanceTimer=window.setTimeout(()=>{maintenanceTimer=null;scheduleMaintenance();},delay);
 }
 // #659 start modal is a maximum-z-index stacking context. Keep the
 // same real button inside its own context while the modal is visible,
 // without changing any modal, card, input, or Start control.
 function placeControl(){
  if(!controlBox||!document.body)return;
  try{
   const screen=document.getElementById?.("startScreen")||null;
   if(screen!==observedStart){
    startVisibilityObserver?.disconnect();startVisibilityObserver=null;observedStart=screen;
    if(screen&&typeof window.MutationObserver==="function"){
     startVisibilityObserver=new window.MutationObserver(placeControl);
     startVisibilityObserver.observe(screen,{attributes:true,attributeFilter:["hidden","class","style","aria-hidden"]});
    }
   }
   const styles=screen?window.getComputedStyle?.(screen):null;
   const modal=!!screen&&!screen.hidden&&!screen.classList?.contains("hidden")&&
     styles?.display!=="none"&&styles?.visibility!=="hidden"&&screen.getAttribute?.("aria-hidden")!=="true";
   const target=modal?screen:document.body;
   const base="right:8px;top:max(8px,env(safe-area-inset-top));padding:4px;background:#222;color:#fff;font:12px sans-serif;max-width:min(200px,calc(100vw - 16px));box-sizing:border-box;pointer-events:auto;text-align:left";
   const style=(modal?"position:absolute;z-index:3;":"position:fixed;z-index:2147483646;")+base;
   if(controlBox.parentNode!==target)target.appendChild(controlBox);
   if(controlBox.style.cssText!==style)controlBox.style.cssText=style;
  }catch(_){}
 }
 function mount(){
  if(toggle||!document.body)return;
  const box=document.createElement("div");box.id="ownerFlightTestControl";controlBox=box;
  box.setAttribute("role","group");box.setAttribute("aria-label","Локальная запись теста");
  toggle=document.createElement("button");toggle.type="button";toggle.style.cssText="min-height:44px;pointer-events:auto";toggle.addEventListener("click",event=>{if(event.isTrusted!==true)return;opted()?stopByUser():enableByUser();});
  status=document.createElement("div");status.setAttribute("role","status");box.append(toggle,status);
  placeControl();update();
  // Native hidden/entered lifecycle and direct modal recreation only, never
  // reading or observing arbitrary player content.
  window.addEventListener("stage7:player-entered-game",placeControl);
  if(typeof window.MutationObserver==="function"){
   const bodyObserver=new window.MutationObserver(placeControl);
   bodyObserver.observe(document.body,{childList:true});
  }
 }
 // Each synthetic operation is tracked privately; no game object, identifier,
 // outcome winner, authored text, amount, role, or vote data reaches this layer.
 const battleOperations=new WeakMap();
 function beginBattle(code){
  if(!active()||!ownLocalSession())return null;
  const token=operation();if(!token)return null;
  const state={code,phase:"started",settle:false,archive:false,checkpoint:false};
  if(!record("client",code,token,{phase:"START",outcome:"PENDING",reason:"NONE"}))return null;
  battleOperations.set(token,state);return token;
 }
 function endBattle(token,code,result){
  if(!active())return false;
  if(!ownLocalSession()&&result==="ok")result="unknown";
  const state=battleOperations.get(token);if(!state||state.code!==code||state.phase!=="started")return false;
  const map={ok:["OK","NONE"],denied:["DENIED","INVALID_STATE"],error:["FAIL","INTERNAL"],skip:["SKIPPED","NOT_APPLICABLE"],unknown:["UNKNOWN","NO_EVIDENCE"]};
  if(!Object.hasOwn(map,result))return false;
  state.phase=result;if(result!=="ok"||code==="BATTLE.ADMIT")battleOperations.delete(token);
  return record("client",code,token,{phase:"END",outcome:map[result][0],reason:map[result][1]});
 }
 function startSettlement(token){
  if(!active()||!ownLocalSession())return false;
  const state=battleOperations.get(token);if(!state||state.code!=="BATTLE.COMMIT"||state.phase!=="ok"||state.settle)return false;
  state.settle=true;return record("client","BATTLE.SETTLE",token,{phase:"START",outcome:"PENDING",reason:"NONE"});
 }
 function beginTerminalPart(token,part,code){
  if(!active()||!ownLocalSession())return false;
  const state=battleOperations.get(token);if(!state?.settle||state[part]!==false)return false;
  state[part]="started";return record("client",code,token,{phase:"START",outcome:"PENDING",reason:"NONE"});
 }
 function endTerminalPart(token,part,code,result){
  if(!active())return false;
  if(!ownLocalSession()&&result==="saved")result="unknown";
  const state=battleOperations.get(token);if(!state?.settle||state[part]!=="started")return false;
  const map={saved:["OK","NONE"],pending:["UNKNOWN","NO_EVIDENCE"],conflict:["FAIL","CONFLICT"],unavailable:["FAIL","UNAVAILABLE"],error:["FAIL","INTERNAL"],unknown:["UNKNOWN","NO_EVIDENCE"]};
  if(!Object.hasOwn(map,result))return false;
  state[part]=result;return record("client",code,token,{phase:"END",outcome:map[result][0],reason:map[result][1]});
 }
 function endSettlement(token){
  if(!active())return false;
  const state=battleOperations.get(token);if(!state?.settle)return false;
  const outcome=ownLocalSession()&&state.archive==="saved"&&state.checkpoint==="saved"?"OK":[state.archive,state.checkpoint].some(x=>["conflict","unavailable","error"].includes(x))?"FAIL":"UNKNOWN";
  const reason=outcome==="OK"?"NONE":outcome==="FAIL"?"SAVE_FAILED":"NO_EVIDENCE";
  battleOperations.delete(token);return record("client","BATTLE.SETTLE",token,{phase:"END",outcome,reason});
 }
 // Own composer stages share this recorder and operation sequence. Native
 // message rows/IDs are never passed here; only opaque tokens and coarse enums.
 const ownMessageOperations=new WeakMap();
 const ownMessageCodes=Object.freeze({public:"UI.OWN_PUBLIC_APPEND",dm:"UI.OWN_DM_APPEND"});
 function ownMessageScope(){
  try{return window.location?.protocol==="http:"&&!!window.location?.port&&
   window.Game?.__S?.me?.id==="me"&&window.Game.__S.me.name==="Fictional_owner_trace"&&
   window.Game?.LightOnboardingUI?.active?.()!==true&&ownLocalSession();}catch(_){return false;}
 }
 function beginOwnMessage(channel){
  if(!active()||!ownMessageScope()||!Object.hasOwn(ownMessageCodes,channel))return null;
  const token=operation();if(!token)return null;
  const state={code:ownMessageCodes[channel],append:"started",capture:false,readback:false};
  if(!record("client",state.code,token,{phase:"START",outcome:"PENDING",reason:"NONE"}))return null;
  ownMessageOperations.set(token,state);return token;
 }
 function endOwnAppend(token,result){
  if(!active())return false;
  const state=ownMessageOperations.get(token);if(!state||state.append!=="started"||!["ok","unknown"].includes(result))return false;
  if(result==="ok"&&!ownMessageScope())result="unknown";
  state.append=result;
  const recorded=record("client",state.code,token,{phase:"END",outcome:result==="ok"?"OK":"UNKNOWN",reason:result==="ok"?"NONE":"NO_EVIDENCE"});
  return recorded&&result==="ok";
 }
 function ownMessageMissingReadback(token){return record("client","WORLD.CHECKPOINT_READBACK",token,{phase:"OBSERVE",outcome:"UNKNOWN",reason:"NO_EVIDENCE"});}
 function noOwnCapture(token){
  const state=ownMessageOperations.get(token);if(!state||state.capture!==false)return false;
  ownMessageOperations.delete(token);
  if(!active()||!ownMessageScope())return false;
  const recorded=record("client","WORLD.CHECKPOINT",token,{phase:"SKIP",outcome:"SKIPPED",reason:"NOT_APPLICABLE"});
  if(recorded)ownMessageMissingReadback(token);return recorded;
 }
 function beginOwnCapture(token){
  const state=ownMessageOperations.get(token);if(!state||state.append!=="ok"||state.capture!==false)return false;
  if(!active()||!ownMessageScope()){ownMessageOperations.delete(token);return false;}
  if(!record("client","WORLD.CHECKPOINT",token,{phase:"START",outcome:"PENDING",reason:"NONE"})){ownMessageOperations.delete(token);return false;}
  state.capture="started";return true;
 }
 function beginOwnReadback(token){
  const state=ownMessageOperations.get(token);if(!active()||!ownMessageScope()||state?.capture!=="started"||state.readback!==false)return false;
  if(!record("client","WORLD.CHECKPOINT_READBACK",token,{phase:"START",outcome:"PENDING",reason:"NONE"}))return false;
  state.readback="started";return true;
 }
 function endOwnReadback(token,result){
  if(!active())return false;
  const state=ownMessageOperations.get(token);if(!state||state.readback!=="started"||!["ok","fail","unknown"].includes(result))return false;
  if(result==="ok"&&!ownMessageScope())result="unknown";
  state.readback=result;
  const map={ok:["OK","NONE"],fail:["FAIL","INVALID_STATE"],unknown:["UNKNOWN","NO_EVIDENCE"]};
  return record("client","WORLD.CHECKPOINT_READBACK",token,{phase:"END",outcome:map[result][0],reason:map[result][1]});
 }
 function endOwnCapture(token,result){
  if(!active())return false;
  const state=ownMessageOperations.get(token);if(!state||state.capture!=="started")return false;
  const map={saved:["OK","NONE"],pending:["UNKNOWN","NO_EVIDENCE"],conflict:["FAIL","CONFLICT"],unavailable:["FAIL","SAVE_FAILED"],error:["FAIL","INTERNAL"],unknown:["UNKNOWN","NO_EVIDENCE"]};
  if(!Object.hasOwn(map,result))return false;
  if(state.readback==="started")endOwnReadback(token,"unknown");
  const stillOwn=ownMessageScope();if(result==="saved"&&!stillOwn)result="unknown";
  ownMessageOperations.delete(token);
  const recorded=record("client","WORLD.CHECKPOINT",token,{phase:"END",outcome:map[result][0],reason:map[result][1]});
  if(recorded&&state.readback===false&&stillOwn)ownMessageMissingReadback(token);return recorded;
 }
 // No generic event API. Only actual closed ordinary boot, short-dispute and own composer callsites are bound.
 const hooks=Object.freeze({
  bindOwnLocalScope(proof){if(localScopeProof===null&&typeof proof==="function")localScopeProof=proof;},
  localSessionConfirmed:()=>ownLocalSession(),
  ownMessageBegin:beginOwnMessage,
  ownMessageAppend:endOwnAppend,
  ownMessageNoCapture:noOwnCapture,
  ownMessageCaptureBegin:beginOwnCapture,
  ownMessageReadbackBegin:beginOwnReadback,
  ownMessageReadbackEnd:endOwnReadback,
  ownMessageCaptureEnd:endOwnCapture,
  admitBegin:()=>beginBattle("BATTLE.ADMIT"),
  admitEnd:(token,result)=>endBattle(token,"BATTLE.ADMIT",result),
  commitBegin:()=>beginBattle("BATTLE.COMMIT"),
  commitEnd:(token,result)=>endBattle(token,"BATTLE.COMMIT",result),
  settleBegin:startSettlement,
  archiveBegin:token=>beginTerminalPart(token,"archive","BATTLE.ARCHIVE"),
  archiveEnd:(token,result)=>endTerminalPart(token,"archive","BATTLE.ARCHIVE",result),
  checkpointBegin:token=>beginTerminalPart(token,"checkpoint","WORLD.CHECKPOINT"),
  checkpointEnd:(token,result)=>endTerminalPart(token,"checkpoint","WORLD.CHECKPOINT",result),
  settleEnd:endSettlement,
  entryBegin(){try{if(!active()||!ownScope())return;ownReady=false;entry=operation();record("client","IDENTITY.ENTRY",entry,{phase:"START",outcome:"PENDING",reason:"NONE"});update();}catch(_){}},
  restore(kind){try{if(!active()||!ownScope())return;const result=kind==="ready"?["OK","NONE"]:kind==="missing"?["UNKNOWN","NO_EVIDENCE"]:["unavailable","recovery","new-recovery"].includes(kind)?["FAIL","UNAVAILABLE"]:["UNKNOWN","NO_EVIDENCE"];observe("WORLD.RESTORE",...result);}catch(_){}},
  entryEnd(result){try{
   if(!active()||!ownScope())return;
   const okay=result===true&&ownLocalSession(),outcome=okay?"OK":"FAIL",reason=okay?"NONE":"UNAVAILABLE";
   if(entry?.runId===session.runId)record("client","IDENTITY.ENTRY",entry,{phase:"END",outcome,reason});
   else observe("IDENTITY.ENTRY",outcome,reason);
   entry=null;ownReady=okay;if(okay)observe("BOOT.READY","OK");update();flush();
  }catch(_){}}
 });
 if(Object.hasOwn(window,"__closedOwnerFlightHooksV1"))return;
 Object.defineProperty(window,"__closedOwnerFlightHooksV1",{value:hooks,writable:false,configurable:false});
 window.addEventListener("storage",event=>{if(event.key===OPT||event.key===null){if(!opted()){dispose();update();}scheduleMaintenance();}});
 window.addEventListener("pagehide",()=>{if(active())flush();});
 document.addEventListener("DOMContentLoaded",mount,{once:true});
 if(document.readyState!=="loading")mount();
 scheduleMaintenance();
})(window);

})();
