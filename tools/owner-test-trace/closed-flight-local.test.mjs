import fs from "node:fs";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {parseTrace,validate} from "./trace-parser.mjs";
const src=fs.readFileSync(new URL("./closed-flight-bundle.js",import.meta.url),"utf8");
const scopePath=process.env.POLEMIA_TEST_SCOPE_SOURCE;if(!scopePath)throw Error("actual checked ordinary-world overlay required");
const scopeBytes=fs.readFileSync(scopePath);assert.equal(createHash("sha1").update(Buffer.from("blob "+scopeBytes.length+"\0")).update(scopeBytes).digest("hex"),"25f810c67d3fdabfbf633b723d8fdae961cd89dc");const scopeSource=scopeBytes.toString("utf8");
const OPT="polemia.ownerFlight.test.v1.enabled",PREFIX="polemia.ownerFlight.test.v1.slot.";
let nonce=0;
class E{
 constructor(){this.events=new Map();this.children=[];this.style={};this.textContent="";this.attrs={};}
 setAttribute(k,v){this.attrs[k]=v;}
 getAttribute(k){return this.attrs[k]??null;}
 append(...nodes){for(const n of nodes){if(n.parentNode)n.parentNode.children=n.parentNode.children.filter(x=>x!==n);n.parentNode=this;this.children.push(n);}}
 appendChild(node){this.append(node);}
 addEventListener(n,f){if(!this.events.has(n))this.events.set(n,new Set());this.events.get(n).add(f);}
 removeEventListener(n,f){this.events.get(n)?.delete(f);}
 fire(n,e={}){for(const fn of [...(this.events.get(n)||[])])fn(e);}
}
function page({store=new Map(),hostname="localhost",marker="closed-local-v1",accepted=true,wallStart=1700000000000,failOff=false,modal=false}={}){
 const window=new E(),document=new E();document.currentScript=new E();document.currentScript.setAttribute("data-owner-flight-recorder",marker);document.body=new E();document.readyState="loading";document.createElement=()=>new E();window.document=document;window.location={hostname};
 const screen=modal?new E():null,watchers=[];
 if(screen){screen.id="startScreen";screen.hidden=false;screen.classList={contains:()=>false};document.body.appendChild(screen);}
 document.getElementById=id=>id==="startScreen"?screen:null;
 window.getComputedStyle=node=>({display:node.hidden?"none":"flex",visibility:"visible"});
 window.MutationObserver=class{constructor(fn){this.fn=fn;}observe(node,opts){this.node=node;this.opts=opts;watchers.push(this);}disconnect(){this.node=null;}};
 const notify=node=>{for(const watcher of watchers.filter(w=>w.node===node))watcher.fn();};
 let clock=0,wall=wallStart,timer=0;const timers=new Map();window.Date={now:()=>wall};
 window.performance={now:()=>clock,getEntriesByType:()=>[{initiatorType:"script",duration:3,name:"PRIVATE_URL_DO_NOT_CAPTURE"}]};
 const name="PRIVATE_PROFILE_DO_NOT_CAPTURE";window.Game={SocialConfig:{read:()=>({enabled:false,reason:"FLAG_OFF"})},__S:{flags:{started:false},me:{name}},_ConflictEconomy:{sumPointsSnapshot:()=>({total:0})}};
 window.crypto={getRandomValues(a){a.fill(0);a[0]=++nonce;return a;}};
 window.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>{if(k===OPT&&v==="off"&&failOff)throw Error("fictional opt-out write refusal");store.set(k,v);},removeItem:k=>store.delete(k)};
 window.setTimeout=fn=>{timers.set(++timer,fn);return timer;};window.clearTimeout=id=>timers.delete(id);
 const ctx=vm.createContext({window});vm.runInContext(src,ctx);vm.runInContext(scopeSource,ctx);
 const W=window.Game.OrdinaryWorld,key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name);
 // Actual private ordinary-world session owner over synthetic state/economy
 // owners. No writer-proof stub or fake scope boolean.
 W.register("state",{capture:()=>({fixture:true}),prepare:s=>s?.fixture===true?{total:0,apply(){}}:null});
 W.register("economy",{capture:()=>({fixture:true}),prepare:e=>e?.fixture===true?{total:0,apply(){}}:null});
 const establish=()=>{
  store.set("AsyncScene_direct_default_nickname_v1",name);
  assert.ok(["ready","missing"].includes(W.resumeAtBoot(name).kind));assert.equal(W.beginSession(name).kind,"saved");
  assert.equal(window.__closedOwnerFlightHooksV1?.localSessionConfirmed?.()??false,false);
  window.Game.__S.flags.started=true;
 };
 if(accepted)establish();
 document.readyState="complete";document.fire("DOMContentLoaded");
 const control=(screen||document.body).children[0],toggle=control?.children[0],status=control?.children[1];
 return {window,document,store,toggle,status,control,screen,notify,W,key,name,establish,ctx,hooks:window.__closedOwnerFlightHooksV1,advanceWall(dt){wall+=dt;},click(id){document.fire("click",{target:{closest:()=>({id,getAttribute:()=>null,innerText:"PRIVATE_CHAT_DO_NOT_CAPTURE",value:"PRIVATE_INPUT_DO_NOT_CAPTURE"})}});},flush(){clock+=300;for(const [id,fn] of [...timers]){timers.delete(id);fn();}}};
}
function traces(store){return [...store].filter(([k])=>k.startsWith(PREFIX)).map(([,v])=>JSON.parse(v)).sort((a,b)=>a.retentionOrder-b.retentionOrder);}
function verify(store){const rr=traces(store);assert.ok(rr.length<=4);for(const r of rr){assert.ok(JSON.stringify(r).length<=400000);assert.ok(r.events.length<=1000);assert.ok(r.events.every(x=>validate(x)===null));const out=parseTrace(r.events);assert.ok(out);assert.ok(!JSON.stringify(r).includes("PRIVATE_"));}return rr;}
test("default disabled, exact closed local marker only, toggle event simulated",()=>{
 for(const bad of [{hostname:"other.invalid"},{marker:"wrong"}]){const p=page(bad);assert.equal(p.hooks,undefined);assert.equal(p.toggle,undefined);assert.equal(traces(p.store).length,0);assert.equal(p.store.get(OPT),undefined);}
 const p=page();assert.equal(traces(p.store).length,0);assert.equal(p.store.get(OPT),undefined);p.click("btnSend");p.flush();assert.equal(traces(p.store).length,0);assert.equal(p.store.get(OPT),undefined);
 p.toggle.fire("click",{isTrusted:false});assert.equal(traces(p.store).length,0);assert.equal(p.store.get(OPT),undefined);
 p.toggle.fire("click",{isTrusted:true});assert.equal(p.store.get(OPT),"on");
 p.hooks.entryBegin();p.hooks.restore("ready");p.hooks.entryEnd(true);p.click("btnSend");p.window.fire("error",{message:"PRIVATE_ERROR_DO_NOT_CAPTURE",target:p.window});p.document.hidden=true;p.document.fire("visibilitychange");p.flush();
 const rows=verify(p.store)[0].events;assert.ok(rows.some(e=>e.eventCode==="BOOT.LOAD"&&e.outcome==="UNKNOWN"));
 assert.ok(rows.some(e=>e.eventCode==="BOOT.READY"&&e.outcome==="OK"));assert.ok(rows.some(e=>e.eventCode==="UI.CLICK"&&e.actionCode==="CHAT_SEND"));
 const entry=rows.filter(e=>e.eventCode==="IDENTITY.ENTRY");assert.equal(entry.length,2);assert.equal(entry[0].operationId,entry[1].operationId);assert.equal(entry[0].phase,"START");assert.equal(entry[1].phase,"END");assert.equal(entry[1].outcome,"OK");
 assert.ok(rows.some(e=>e.eventCode==="ERROR.EXCEPTION"&&e.reason==="INTERNAL"));assert.ok(rows.some(e=>e.eventCode==="UI.BACKGROUND"));
 console.log("R1012_VM_LOCAL_OPT_IN_ALLOWLIST_PASS");
});
test("persist on reload, failed own admission not ready, immediate pagehide commit and opt-out",()=>{
 const first=page();first.toggle.fire("click",{isTrusted:true});first.window.fire("pagehide");
 const old=verify(first.store)[0];assert.ok(old.events.some(e=>e.eventCode==="UI.PAGE_HIDE"));
 const p=page({store:first.store,accepted:false});assert.equal(p.store.get(OPT),"on");p.hooks.entryBegin();p.hooks.restore("recovery");p.hooks.entryEnd(false);p.click("btnSend");p.flush();
 const rr=verify(p.store);assert.equal(rr.length,2);assert.equal(rr[0].runId,old.runId);assert.equal(rr[1].events.some(e=>e.eventCode==="BOOT.READY"),false);assert.equal(rr[1].events.some(e=>e.eventCode==="UI.CLICK"&&e.actionCode==="CHAT_SEND"),false);
 assert.ok(rr[1].events.some(e=>e.eventCode==="IDENTITY.ENTRY"&&e.phase==="END"&&e.outcome==="FAIL"));
 p.toggle.fire("click",{isTrusted:true});assert.equal(p.store.get(OPT),"off");const before=JSON.stringify(traces(p.store));
 p.window.fire("error",{target:p.window});p.hooks.entryEnd(true);p.click("btnSend");p.flush();assert.equal(JSON.stringify(traces(p.store)),before);
 const after=page({store:p.store});after.flush();assert.equal(after.store.get(OPT),"off");assert.equal(JSON.stringify(traces(after.store)),before);
 console.log("R1012_VM_RELOAD_FAILURE_STOP_PASS");
});
test("bounded rotation and explicit other mode pause",()=>{
 const p=page();p.toggle.fire("click",{isTrusted:true});p.hooks.entryBegin();p.hooks.entryEnd(true);p.window.Game.__S.flags.started=true;
 for(let i=0;i<5200;i++)p.click("btnSend");p.flush();const rr=verify(p.store);assert.equal(rr.length,4);assert.ok(rr[0].retentionOrder>1);
 p.window.Game.OrdinaryProgressMode="server-owned";p.click("btnSend");p.flush();const before=JSON.stringify(traces(p.store));p.hooks.entryEnd(true);p.window.fire("error",{target:p.window});p.flush();assert.equal(JSON.stringify(traces(p.store)),before);assert.equal(p.store.get(OPT),"on");
 p.window.Game.OrdinaryProgressMode="ordinary-local";p.flush();p.click("btnSend");p.flush();const resumed=verify(p.store);assert.notEqual(JSON.stringify(resumed),before);assert.ok(resumed.at(-1).events.some(e=>e.eventCode==="UI.CLICK"&&e.actionCode==="CHAT_SEND"));assert.equal(resumed.at(-1).events.some(e=>e.eventCode==="BOOT.READY"),false);
 console.log("R1012_R2_VM_MODE_PAUSE_RESUME_PASS");
});
test("R2 30-day retention includes OFF reload and exact non-sliding boundary",()=>{
 const TTL=30*24*60*60*1000,start=1700000000000;
 const p=page({wallStart:start});p.toggle.fire("click",{isTrusted:true});p.hooks.entryBegin();p.hooks.entryEnd(true);
 p.advanceWall(TTL-1);p.click("btnStart");p.flush();const one=verify(p.store);assert.equal(one.length,1);assert.equal(one[0].retentionStartedAt,start);
 assert.ok(one[0].events.every(e=>!Object.hasOwn(e,"retentionStartedAt")&&!Object.hasOwn(e,"timestamp")));
 p.toggle.fire("click",{isTrusted:true});assert.equal(p.store.get(OPT),"off");p.window.fire("pagehide");
 const before=page({store:p.store,wallStart:start+TTL-1});assert.equal(traces(before.store).length,1);before.window.fire("pagehide");
 const at=page({store:p.store,wallStart:start+TTL});assert.equal(traces(at.store).length,0);assert.equal(at.store.get(OPT),"off");at.click("btnStart");at.flush();assert.equal(traces(at.store).length,0);
 // Active page rolls over an expired segment, not extends its age.
 const active=page({wallStart:start});active.toggle.fire("click",{isTrusted:true});const old=traces(active.store)[0].runId;
 active.advanceWall(TTL);active.flush();const fresh=verify(active.store);assert.equal(fresh.length,1);assert.notEqual(fresh[0].runId,old);assert.equal(fresh[0].retentionStartedAt,start+TTL);
 console.log("R1012_R2_VM_RETENTION_30_DAYS_PASS");
});
test("R2 failed OFF write stops this page honestly, no automatic resume",()=>{
 const p=page({failOff:true});p.toggle.fire("click",{isTrusted:true});p.hooks.entryBegin();p.hooks.entryEnd(true);
 p.toggle.fire("click",{isTrusted:true});assert.equal(p.store.get(OPT),"on");assert.match(p.status.textContent,/отключение не сохранено/);const before=JSON.stringify(traces(p.store));
 p.window.Game.OrdinaryProgressMode="server-owned";p.flush();p.window.Game.OrdinaryProgressMode="ordinary-local";p.flush();p.window.fire("error",{target:p.window});p.click("btnStart");p.hooks.entryEnd(true);p.flush();assert.equal(JSON.stringify(traces(p.store)),before);
 console.log("R1012_R2_VM_OFF_FAILURE_HONEST_PASS");
});

test("R1013 R2 actual closed ordinary session owner proof fails closed before marker, stale profile and other mode",()=>{
 const p=page({accepted:false});const proof=p.hooks.localSessionConfirmed;assert.equal(proof(),false);
 p.establish();assert.equal(proof(),true);const raw=p.store.get(p.key);assert.ok(raw);assert.equal(JSON.parse(raw).dirty,true);
 p.store.set(p.key,"PRIVATE_STALE_VALUE");assert.equal(proof(),false);p.store.set(p.key,raw);assert.equal(proof(),true);
 p.window.Game.__S.me.name="PRIVATE_DIFFERENT_PROFILE";assert.equal(proof(),false);p.window.Game.__S.me.name=p.name;assert.equal(proof(),true);
 p.window.Game.__S.flags.stage715Demo=true;assert.equal(proof(),false);p.window.Game.__S.flags.stage715Demo=false;assert.equal(proof(),true);
 p.window.Game.OrdinaryProgressMode="server-owned";assert.equal(proof(),false);p.window.Game.OrdinaryProgressMode="ordinary-local";assert.equal(proof(),true);
 p.toggle.fire("click",{isTrusted:true});p.hooks.entryBegin();p.hooks.entryEnd(true);assert.ok(verify(p.store).at(-1).events.some(e=>e.eventCode==="BOOT.READY"));
 console.log("R1013_R2_ACTUAL_LOCAL_SESSION_PROOF_PASS");
});
test("R1017 same real control follows actual start-screen visibility, does not duplicate or alter modal",()=>{
 const p=page({modal:true});assert.equal(p.control.parentNode,p.screen);assert.match(p.control.style.cssText,/position:absolute;z-index:3/);
 assert.equal(p.screen.hidden,false);assert.equal(p.store.get(OPT),undefined);
 p.toggle.fire("click",{isTrusted:false});assert.equal(p.store.get(OPT),undefined);
 p.toggle.fire("click",{isTrusted:true});assert.equal(p.store.get(OPT),"on");
 p.screen.hidden=true;p.window.fire("stage7:player-entered-game");assert.equal(p.control.parentNode,p.document.body);assert.match(p.control.style.cssText,/position:fixed/);
 assert.equal(p.screen.children.length,0);assert.equal(p.document.body.children.filter(n=>n===p.control).length,1);
 p.screen.hidden=false;p.notify(p.screen);assert.equal(p.control.parentNode,p.screen);assert.equal(p.screen.children.filter(n=>n===p.control).length,1);
 p.screen.hidden=true;p.notify(p.screen);assert.equal(p.control.parentNode,p.document.body);
 p.toggle.fire("click",{isTrusted:true});assert.equal(p.store.get(OPT),"off");
 console.log("R1017_VM_MODAL_CONTROL_LIFECYCLE_PASS");
});

const shortRoot=process.env.POLEMIA_TEST_SHORT_SOURCE_ROOT;
function loadPinnedShort(p,tree){
 if(!shortRoot)throw Error("actual short-spor source overlay required");
 const pins={
  "util.js":"eeed3319b9325afa3a14d3c64d120c33704dd3e5",
  "conflict/local-draft-duel.js":"7ea4470c4969834b683823db5f3c2522f7a68987",
  "conflict/tactical-resolver.js":"be66af4ca1075653261d37d7384108a48fe9de1a",
  "ui/ordinary-history.js":"b97b459e262b74b1d2964588acceb24b89cf39c8",
  "conflict/conflict-core.js":"f59aba09dfb50ceef5c1a8b44c416fa7e678f540",
  "conflict/conflict-api.js":tree==="docs"?"904197b7805ed971efd3944c0fbf183652583a65":"87bf9c5403153f71611655ab87bf67786f1e6554"
 };
 const G=p.window.Game,S=G.__S;S.me.id="me";S.me.points=10;S.me.influence=0;S.battles=[];S.players={me:S.me};
 for(const suffix of ["a","b","c","d"]){const id="PRIVATE_NPC_"+suffix;S.players[id]={id,name:"PRIVATE_NAME_"+suffix,npc:true,role:"crowd",influence:0,points:10};}
 G.Stage7FirstExperience={isActivePending:()=>false,isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 // Synthetic rank/account dependencies only; real published short-spor
 // core, API, tactical resolver, history owner and ordinary local session.
 // This does not exercise actual full-game economy or full state validation.
 G.Data={allowedColorsByInfluence:()=>["y"],tierKeyByInfluence:()=>"y1",colorFromTierKey:()=>"y",pick:a=>a[0]};
 G._ConflictEconomy.applyStart=()=>{};G._ConflictEconomy.applyResult=()=>{};
 Object.assign(p.ctx,{Game:G,console:{log(){},warn(){},error(){}},location:{search:""},setTimeout:p.window.setTimeout,clearTimeout:p.window.clearTimeout,setInterval:()=>1,clearInterval:()=>{}});
 for(const [f,hash] of Object.entries(pins)){
  const bytes=fs.readFileSync(shortRoot+"/"+tree+"/"+f);assert.equal(createHash("sha1").update(Buffer.from("blob "+bytes.length+"\0")).update(bytes).digest("hex"),hash,tree+"/"+f);
  vm.runInContext(bytes.toString("utf8"),p.ctx,{filename:f});
 }
 return G;
}
function traceEvents(p){p.flush();return verify(p.store).flatMap(s=>s.events);}
function pairFor(G,b,wanted){
 for(let a=0;a<3;a++)for(let d=0;d<3;d++){
  const verdict=G.LocalDraftDuel.judgeCanonical(a,d,b.localDraftNpcMoves.attack,b.localDraftNpcMoves.defense,{me:"y",npc:"y"})?.verdict;
  if(wanted==="decisive"?["win","lose"].includes(verdict):verdict===wanted)return [a,d];
 }throw Error("actual tactical fixture has no required outcome");
}
for(const tree of ["docs","AsyncScene/Web"])test("R1014 exact actual short-spor source trace boundary "+tree,()=>{
 const p=page(),G=loadPinnedShort(p,tree),S=G.__S;p.toggle.fire("click",{isTrusted:true});
 function start(suffix){const id="PRIVATE_NPC_"+suffix,r=G.Conflict.startWith(id,{inlineDraftExchange:true});assert.equal(r.ok,true);const b=r.battle;assert.equal(b.localDraftMode,"two-role-v1");b.localChatAnchor={messageId:"PRIVATE_ANCHOR_"+suffix,targetId:id};return b;}
 const a=start("a");
 assert.equal(G.Conflict.commitLocalDraftExchange(a.id,-1,0).ok,false);assert.equal(a.finished,false);
 const direct=pairFor(G,a,"decisive");
 assert.equal(G.Conflict.commitLocalDraftExchange(a.id,...direct).ok,true);assert.equal(a.finished,true);assert.equal(a.resolved,true);
 assert.equal(G.OrdinaryHistory.forState(S).read().rows.filter(r=>r.id===a.id).length,1);
 assert.equal(G.OrdinaryWorld.captureStatus().kind,"saved");
 let rows=traceEvents(p),terminal=rows.find(r=>r.eventCode==="BATTLE.SETTLE"&&r.phase==="END");
 assert.equal(terminal?.outcome,"OK");assert.ok(rows.some(r=>r.eventCode==="BATTLE.ADMIT"&&r.phase==="END"&&r.outcome==="OK"));assert.ok(rows.some(r=>r.eventCode==="BATTLE.COMMIT"&&r.phase==="END"&&r.outcome==="DENIED"));
 for(const code of ["BATTLE.COMMIT","BATTLE.SETTLE","BATTLE.ARCHIVE","WORLD.CHECKPOINT"]){
  assert.ok(rows.some(r=>r.operationId===terminal.operationId&&r.eventCode===code&&r.phase==="START"));
  assert.ok(rows.some(r=>r.operationId===terminal.operationId&&r.eventCode===code&&r.phase==="END"&&r.outcome==="OK"));
 }
 S.me.points=0;assert.equal(G.Conflict.startWith("PRIVATE_NPC_b",{inlineDraftExchange:true}).ok,false);S.me.points=10;
 const fail=start("b"),oldWrite=p.window.localStorage.setItem;p.window.localStorage.setItem=(k,v)=>{if(k===p.key)throw Error("fictional checkpoint write refusal");return oldWrite(k,v);};
 assert.equal(G.Conflict.commitLocalDraftExchange(fail.id,...pairFor(G,fail,"decisive")).ok,true);assert.equal(G.OrdinaryWorld.captureStatus().kind,"unavailable");p.window.localStorage.setItem=oldWrite;
 rows=traceEvents(p);const failed=rows.find(r=>r.eventCode==="BATTLE.SETTLE"&&r.phase==="END"&&r.outcome==="FAIL");assert.ok(failed);
 assert.ok(rows.some(r=>r.operationId===failed.operationId&&r.eventCode==="WORLD.CHECKPOINT"&&r.phase==="END"&&r.outcome==="FAIL"));assert.ok(rows.some(r=>r.eventCode==="BATTLE.ADMIT"&&r.phase==="END"&&r.outcome==="DENIED"));
 const pending=start("c");assert.equal(G.Conflict.commitLocalDraftExchange(pending.id,...pairFor(G,pending,"draw")).ok,true);assert.equal(pending.status,"crowd");assert.equal(pending.resolved,false);
 rows=traceEvents(p);const open=rows.filter(r=>r.eventCode==="BATTLE.SETTLE"&&r.phase==="START").at(-1);assert.ok(open);assert.equal(rows.some(r=>r.operationId===open.operationId&&r.eventCode==="BATTLE.SETTLE"&&r.phase==="END"),false);
 assert.ok(!JSON.stringify(rows).includes("PRIVATE_"));
 // Actual old world owner can return saved after a localStorage silent
 // no-op; the recorder may not call this confirmed if exact readback fails.
 const p2=page(),G2=loadPinnedShort(p2,tree),S2=G2.__S;p2.toggle.fire("click",{isTrusted:true});
 const retry=G2.Conflict.startWith("PRIVATE_NPC_a",{inlineDraftExchange:true});assert.equal(retry.ok,true);
 const r2=retry.battle;r2.localChatAnchor={messageId:"PRIVATE_ANCHOR_readback",targetId:r2.opponentId};
 const set2=p2.window.localStorage.setItem;p2.window.localStorage.setItem=(k,v)=>{if(k!==p2.key)return set2(k,v);};
 assert.equal(G2.Conflict.commitLocalDraftExchange(r2.id,...pairFor(G2,r2,"decisive")).ok,true);
 assert.equal(G2.OrdinaryWorld.captureStatus().kind,"saved");assert.equal(p2.hooks.localSessionConfirmed(),false);
 const noClaim=traceEvents(p2),uncertain=noClaim.find(r=>r.eventCode==="BATTLE.SETTLE"&&r.phase==="END");
 assert.equal(uncertain?.outcome,"UNKNOWN");assert.ok(noClaim.some(r=>r.operationId===uncertain.operationId&&r.eventCode==="WORLD.CHECKPOINT"&&r.phase==="END"&&r.outcome==="UNKNOWN"));
 assert.equal(noClaim.some(r=>r.eventCode==="BATTLE.SETTLE"&&r.phase==="END"&&r.outcome==="OK"),false);
 console.log("R1014_ACTUAL_SHORT_SPOR_SOURCE_BOUNDARY_PASS",tree);
});
