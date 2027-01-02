import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {parseTrace} from "./trace-parser.mjs";
const tree=process.env.POLEMIA_TEST_OWN_TREE||"docs",root=process.env.POLEMIA_TEST_OWN_SOURCE_ROOT,baseRoot=process.env.POLEMIA_TEST_OWN_BASE_ROOT,scopePath=process.env.POLEMIA_TEST_OWN_BASE_SCOPE_SOURCE;
assert.ok(["docs","AsyncScene/Web"].includes(tree)&&root&&baseRoot&&scopePath);
const blob=bytes=>createHash("sha1").update(Buffer.from("blob "+bytes.length+"\0")).update(bytes).digest("hex");
const pins={"ui/ui-chat.js":"f5ad093fb03cb0a731713d227dfdfa1e470ee939","ui/ui-dm.js":"0d7dad6fa5e8e310654746d454dc0d43ba966b95","ordinary-world.js":"25f810c67d3fdabfbf633b723d8fdae961cd89dc","ui/ui-core.js":"cae5dcc7ca37e625b2d48bdac6c386ad2b52eb31","ui/ordinary-stickers.js":"c0dbffc872e3f1ca1f7358bd13c3460db134c978"};
const basePins={...pins,"ui/ui-chat.js":"9eb2f9124e09a2dac2db69c132d753b519836052","ui/ui-dm.js":"40858f200d9b7dcb193b59386c7acc5be91fba0d","ordinary-world.js":"256a004df141a56fb4f79da5b38ed2730837a512"};
const read=(p,baseline=false)=>{
 const bytes=readFileSync(baseline?(p==="ordinary-world.js"?scopePath:resolve(baseRoot,tree,p)):resolve(root,tree,p));
 assert.equal(blob(bytes),(baseline?basePins:pins)[p],p+" exact source");
 return bytes.toString("utf8");
};
const closedBundle=readFileSync(new URL("./closed-flight-bundle.js",import.meta.url));
assert.equal(blob(closedBundle),"53f67717a8395f867a78e77b300be3d1b227b357");
const OPT="polemia.ownerFlight.test.v1.enabled",PREFIX="polemia.ownerFlight.test.v1.slot.";
const ownCodes=new Set(["UI.OWN_PUBLIC_APPEND","UI.OWN_DM_APPEND"]);
let nonce=0;
const NICK="AsyncScene_direct_default_nickname_v1",KEY="AsyncScene_ordinary_world_v1:",name="Fictional_owner_trace",peer="fictional_npc",peerName="Fictional NPC",text="Fictional private payload, never trace",publicText="Fictional public payload, never trace";
function slice(s,a,b,start=0){const i=s.indexOf(a,start),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,[a,b]);return s.slice(i,j);}
function fixture({mode="owner_test",profile=name,host="http://127.0.0.1:4173",pending=false,dropWrite=false,omit=false,mutateProjection=false,failWrite=false,badRead=false,failTraceWrite=false,baseline=false,accepted=true,loseAtAppend=false,loseBeforeDmCapture=false,loseAtReadback=false,loseAfterReadback=false,staleBeforeAttach=false,loseBeforeWrite=false}={}){
 const source=p=>read(p,baseline);
 const store=new Map([[NICK,profile]]);if(mode==="owner_test")store.set(OPT,"on");
 const inputs={chatInput:{value:publicText},dmInput:{value:text},dmSend:{}};
 const S={me:{id:"me",name:profile},flags:{started:false},progress:{},players:{[peer]:{id:peer,npc:true,role:"crowd",name:peerName}},chat:[],events:[],battles:[],dm:{open:true,activeId:peer,withId:peer,logs:{},openIds:[],unread:{}},points:{}};
 let writes=0,reads=0,scopeReads=0,writeMode="normal",didFailRead=false,counter=0;
 const invalidate=()=>store.set(KEY+encodeURIComponent(profile),"fictional divergent checkpoint");
 const UI={S,requestRenderAll(){if(loseAtAppend)invalidate();},renderDM(){},nowHHMM:()=>"12:00"};
 const Game={__S:S,UI,Util:{safeId:()=>"fictional-message-"+(++counter)},OrdinaryHistory:{forState:()=>({read:()=>({kind:"history",npcRows:[]})})},SocialConfig:{read:()=>({enabled:false,reason:"FLAG_OFF"})},_ConflictEconomy:{sumPointsSnapshot:()=>({total:0})},NPC:{generateDmLine:()=>{if(loseBeforeDmCapture)invalidate();return "Fictional local NPC response";}},
 MiniOnboarding:{afterSaved(){if(loseAfterReadback)invalidate();}}};
 const storage={getItem(k){
  if(k.startsWith(KEY)){
   reads++;const proofRead=String(new Error().stack).includes("ownLocalSession");if(proofRead)scopeReads++;
   if(loseBeforeWrite&&writeMode==="send"&&!proofRead)invalidate();
   if(didFailRead&&!proofRead){didFailRead=false;if(badRead)throw Error("fixture read unavailable");if(loseAtReadback){const saved=store.get(k)??null;invalidate();return saved;}}
  }
  return store.get(k)??null;
 },setItem(k,v){if(k.startsWith(KEY)){writes++;if(writeMode==="fail")throw Error("fixture write unavailable");if(writeMode==="drop")return;if((badRead||loseAtReadback)&&writeMode==="send")didFailRead=true;}if(failTraceWrite&&k.startsWith(PREFIX))throw Error("fictional recorder write refusal");store.set(k,v);},removeItem:k=>store.delete(k)};
 const listeners=new Map(),docListeners=new Map(),timers=new Map();let tick=0,timer=0;
 const add=(map,n,fn)=>{if(!map.has(n))map.set(n,new Set());map.get(n).add(fn);};
 const remove=(map,n,fn)=>map.get(n)?.delete(fn);
 const fire=(map,n,e={})=>{for(const fn of [...(map.get(n)||[])])fn(e);};
 const url=new URL(host),context={Game,URL,Date,location:{origin:host,hostname:url.hostname,protocol:url.protocol,port:url.port},
 document:{getElementById:id=>inputs[id],addEventListener:(n,fn)=>add(docListeners,n,fn),removeEventListener:(n,fn)=>remove(docListeners,n,fn),currentScript:{getAttribute:()=>"closed-local-v1"},readyState:"loading"},
 localStorage:storage,addEventListener:(n,fn)=>add(listeners,n,fn),removeEventListener:(n,fn)=>remove(listeners,n,fn),
 performance:{now:()=>tick,getEntriesByType:()=>[]},crypto:{getRandomValues(a){a.fill(0);a[0]=++nonce;return a;}},
 setTimeout:fn=>{timers.set(++timer,fn);return timer;},clearTimeout:id=>timers.delete(id),console};
 context.window=context;vm.createContext(context);
 // One exact combined closed bundle and actual world-owner confirmation.
 // The fixture's prior opt-in starts the existing shared recorder only.
 vm.runInContext(closedBundle.toString("utf8"),context,{filename:"accepted-closed-flight-bundle.js"});
 vm.runInContext(source("ordinary-world.js"),context,{filename:"exact-world-overlay.js"});
 vm.runInContext(source("ui/ordinary-stickers.js"),context,{filename:"exact-sticker-projection.js"});
 // Real ordinary-world owner and real DM history projection. Only the registered
 // state/economy captures, DOM, transport and normalization dependencies are fixture seams.
 Game.OrdinaryWorld.register("state",{capture(){
  if(pending)return null;
  const capture={chat:omit?[]:JSON.parse(JSON.stringify(S.chat)),ordinaryDmHistory:omit?{}:Game.OrdinaryStickers.captureDmHistory(S)};
  if(mutateProjection){for(const row of [...capture.chat,...Object.values(capture.ordinaryDmHistory).flat()])if(row.speakerId==="me"||row.ownOrdinaryText===true)row.text="Fictional wrong projection";}
  return capture;
 },prepare:()=>({total:0,apply(){}})});
 Game.OrdinaryWorld.register("economy",{capture:()=>({journal:[]}),prepare:()=>({total:0,apply(){}})});
 if(accepted){
  assert.equal(Game.OrdinaryWorld.resumeAtBoot(profile).kind,"missing");
  assert.equal(Game.OrdinaryWorld.beginSession(profile).kind,"saved");
  assert.equal(context.__closedOwnerFlightHooksV1?.localSessionConfirmed?.()??false,false);
 }
 S.flags.started=true;
 if(accepted&&new URL(host).hostname==="127.0.0.1")assert.equal(context.__closedOwnerFlightHooksV1.localSessionConfirmed(),true);
 if(staleBeforeAttach)invalidate();
 const initialWrites=writes;writeMode=dropWrite?"drop":failWrite?"fail":"send";
 const hooks=context.__closedOwnerFlightHooksV1;
 if(accepted&&hooks?.localSessionConfirmed?.()){hooks.entryBegin();hooks.entryEnd(true);}
 function flush(){tick+=300;for(const [id,fn] of [...timers]){timers.delete(id);fn();}}
 function slots(){flush();return [...store].filter(([k])=>k.startsWith(PREFIX)).map(([,v])=>JSON.parse(v));}
 const handle={kind:mode==="owner_test"&&profile===name&&hooks?.localSessionConfirmed?.()===true&&!failTraceWrite?"installed":"disabled",dispose(){storage.setItem(OPT,"off");fire(listeners,"storage",{key:OPT});}};
 const core=source("ui/ui-core.js");
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI,nowHHMM=UI.nowHHMM,getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name),isCopSpeaker=()=>false,normalizePublic=x=>String(x);'+slice(core,'  function pushChat({','  UI.pushSystem =')+'})()',context);
 const pub=source("ui/ui-chat.js");
 vm.runInContext('(function(){const G=Game,UI=Game.UI,getS=()=>Game.__S,$=id=>document.getElementById(id);'+
   slice(pub,'  const OWN_ORDINARY_TEXT =','  function editOrdinaryOwnText(')+slice(pub,'  function boundOrdinaryPublicFeedForSave(','  let ownEditDialog')+
   slice(pub,baseline?'  UI.sendChat =':'  const traceOwnPublic=','  // ---- System CTA: tie event bubble ----')+'})()',context);
 const dm=source("ui/ui-dm.js"),start=dm.indexOf("    if (dmInput && dmSend && !dmInput.__enterHooked)");
 assert.ok(start>=0);
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,refreshDmHeader=()=>{},requestAll=()=>{},isBoomerUiMode=()=>false,dmInput=document.getElementById("dmInput"),dmSend=document.getElementById("dmSend"),withId=Game.__S.dm.withId;'+
   slice(dm,'  function dmPushLine(','  function editOrdinaryOwnDmText(')+slice(dm,'      dmSend.onclick = () => {','      dmInput.addEventListener(',start)+'})()',context);
 return {S,Game,context,hooks,handle,store,slots,inputs,writeCount:()=>writes-initialWrites,readCount:()=>reads,nonProofReadCount:()=>reads-scopeReads,
   proof:()=>hooks?.localSessionConfirmed?.()??false,
   click:id=>fire(docListeners,"click",{target:{closest:()=>({id,getAttribute:()=>null})}}),
   sendPublic:()=>UI.sendChat(),sendDm:()=>inputs.dmSend.onclick()};
}
const allRows=f=>f.slots().flatMap(s=>s.events);
const rows=f=>{const all=allRows(f),ids=new Set(all.filter(x=>ownCodes.has(x.eventCode)).map(x=>x.operationId));return all.filter(x=>ids.has(x.operationId));};
const kinds=(f,event)=>rows(f).filter(x=>x.eventCode===event).map(x=>[x.phase,x.outcome,x.reason]);
const checkNoPayload=f=>{
 const slots=f.slots(),raw=JSON.stringify(slots),own=rows(f);
 for(const secret of [name,peer,peerName,text,publicText,"fictional-message","ordinary-dm-own","Fictional local NPC response","delivery"])assert.equal(raw.includes(secret),false);
 for(const row of own)assert.deepEqual(Object.keys(row).sort(),["schema","mode","runId","build","layer","sequence","elapsedMs","eventCode","operationId","phase","outcome","reason"].sort());
 for(const snap of slots){assert.equal(snap.rejected,0);assert.equal(snap.dropped,0);assert.equal(parseTrace(snap.events).counts.rejected,0);}
 const parsed=parseTrace(own);assert.equal(parsed.counts.rejected,0);return parsed;
};
const appendOk=[["START","PENDING","NONE"],["END","OK","NONE"]];
const savedOk=[["START","PENDING","NONE"],["END","OK","NONE"]];
for(const channel of ["public","dm"])test(channel+" exact native append, owner response and matching storage readback remain distinct",()=>{
 const f=fixture();assert.equal(f.handle.kind,"installed");
 const result=channel==="public"?f.sendPublic():f.sendDm();assert.equal(result,undefined);
 const event=channel==="public"?"UI.OWN_PUBLIC_APPEND":"UI.OWN_DM_APPEND";
 assert.deepEqual(kinds(f,event),appendOk);assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),savedOk);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),savedOk);assert.equal(f.writeCount(),1);
 assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"saved");
 const exact=JSON.parse(f.store.get(KEY+encodeURIComponent(name))).checkpoint.state;
 if(channel==="public"){assert.equal(f.S.chat.length,1);assert.equal(exact.chat[0].sourceTag,"ordinary_player_text");assert.equal(exact.chat[0].text,publicText);}
 else{assert.equal(f.S.dm.logs[peer].length,2);assert.equal(exact.ordinaryDmHistory[peer][0].ownOrdinaryText,true);assert.equal(exact.ordinaryDmHistory[peer][1].text,"Fictional local NPC response");}
 assert.equal(new Set(rows(f).map(x=>x.operationId)).size,1);assert.equal(checkNoPayload(f).operations.length,1);
});
for(const channel of ["public","dm"])for(const scenario of ["pending","dropWrite","omit","mutateProjection","failWrite","badRead"])test(channel+" "+scenario+" cannot promote local append to proven checkpoint",()=>{
 const f=fixture({[scenario]:true});if(channel==="public")f.sendPublic();else f.sendDm();
 assert.deepEqual(kinds(f,channel==="public"?"UI.OWN_PUBLIC_APPEND":"UI.OWN_DM_APPEND"),appendOk);
 const owner=kinds(f,"WORLD.CHECKPOINT"),readback=kinds(f,"WORLD.CHECKPOINT_READBACK");
 if(scenario==="pending"){assert.deepEqual(owner,[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"pending");assert.equal(f.writeCount(),0);}
 else if(scenario==="failWrite"){assert.deepEqual(owner,[["START","PENDING","NONE"],["END","FAIL","SAVE_FAILED"]]);assert.equal(f.writeCount(),1);}
 else if(scenario==="dropWrite"){assert.deepEqual(owner,[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"saved");assert.equal(f.proof(),false);assert.equal(f.writeCount(),1);}
 else {assert.deepEqual(owner,savedOk);assert.equal(f.writeCount(),1);}
 if(scenario==="pending"||scenario==="failWrite")assert.deepEqual(readback,[["OBSERVE","UNKNOWN","NO_EVIDENCE"]]);
 else if(scenario==="dropWrite")assert.deepEqual(readback,[]);
 else if(scenario==="badRead")assert.deepEqual(readback,[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);
 else assert.deepEqual(readback,[["START","PENDING","NONE"],["END","FAIL","INVALID_STATE"]]);
 checkNoPayload(f);
});
test("disabled mode, nonfixture profile and nonloopback origin preserve sends without trace or added reads/writes",()=>{
 for(const options of [{mode:"normal"},{profile:"Other_fictional_profile"},{host:"https://example.invalid"}]){
  const f=fixture(options);assert.equal(f.handle.kind,"disabled");f.sendPublic();f.sendDm();assert.equal(f.writeCount(),2);assert.equal(rows(f).length,0);
 }
 const f=fixture({failTraceWrite:true});f.sendPublic();f.sendDm();assert.equal(f.writeCount(),2);assert.equal(f.S.chat.length,1);assert.equal(f.S.dm.logs[peer].length,2);assert.equal(rows(f).length,0);
});
test("one distinct operation per own public/DM send; generic native append and disposed recorder do not create events",()=>{
 const f=fixture();f.Game.UI.dmPushLine(peer,peerName,"Fictional generic append");assert.equal(rows(f).length,0);assert.equal(f.writeCount(),0);
 f.sendPublic();f.sendDm();assert.equal(checkNoPayload(f).operations.length,2);assert.equal(f.writeCount(),2);
 const old=rows(f).length;f.handle.dispose();f.inputs.chatInput.value=publicText;f.sendPublic();assert.equal(rows(f).length,old);assert.equal(f.writeCount(),3);
});

test("actual empty-after-normalization public append is not accepted as proven own text; no checkpoint call",()=>{
 const f=fixture();f.inputs.chatInput.value="@";f.sendPublic();
 assert.equal(f.S.chat.length,1);assert.equal(f.S.chat[0].text,"");assert.equal(f.writeCount(),0);
 assert.deepEqual(kinds(f,"UI.OWN_PUBLIC_APPEND"),[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),[["SKIP","SKIPPED","NOT_APPLICABLE"]]);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),[["OBSERVE","UNKNOWN","NO_EVIDENCE"]]);checkNoPayload(f);
});
test("one extra exact checkpoint key read, no extra write or extra native row",()=>{
 const traced=fixture(),plain=fixture({mode:"normal"});traced.sendPublic();plain.sendPublic();
 assert.equal(traced.writeCount(),plain.writeCount());assert.equal(traced.S.chat.length,plain.S.chat.length);
 assert.equal(traced.nonProofReadCount(),plain.nonProofReadCount()+1);
});

test("exact untouched #659 source vs closed overlay: equivalent local rows/checkpoint/write count",()=>{
 for(const channel of ["public","dm"]){
  const base=fixture({baseline:true}),traced=fixture();
  if(channel==="public"){base.sendPublic();traced.sendPublic();}else{base.sendDm();traced.sendDm();}
  assert.equal(base.writeCount(),1);assert.equal(traced.writeCount(),1);assert.equal(traced.nonProofReadCount(),base.nonProofReadCount()+1);
  assert.deepEqual(JSON.parse(JSON.stringify(base.S.chat)),JSON.parse(JSON.stringify(traced.S.chat)));
  assert.deepEqual(JSON.parse(JSON.stringify(base.S.dm.logs)),JSON.parse(JSON.stringify(traced.S.dm.logs)));
  assert.deepEqual(JSON.parse(base.store.get(KEY+encodeURIComponent(name))).checkpoint.state,JSON.parse(traced.store.get(KEY+encodeURIComponent(name))).checkpoint.state);
  assert.equal(rows(base).length,0);assert.equal(checkNoPayload(traced).operations.length,1);
 }
});

test("actual accepted local proof false before a native owner session, despite fictional name and started flags",()=>{
 const f=fixture({accepted:false});assert.equal(f.S.flags.started,true);assert.equal(f.proof(),false);assert.equal(f.handle.kind,"disabled");
 f.sendPublic();f.sendDm();assert.equal(f.S.chat.length,1);assert.equal(f.S.dm.logs[peer].length,2);assert.equal(rows(f).length,0);assert.equal(f.writeCount(),0);
});
test("proof lost during own public append closes only its existing observation, no positive append/capture/readback",()=>{
 const f=fixture({loseAtAppend:true});assert.equal(f.proof(),true);f.sendPublic();assert.equal(f.proof(),false);assert.equal(f.S.chat.length,1);
 assert.deepEqual(kinds(f,"UI.OWN_PUBLIC_APPEND"),[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),[]);assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),[]);assert.equal(f.writeCount(),0);checkNoPayload(f);
});
test("proof lost between actual DM append and native checkpoint leaves local earlier evidence only",()=>{
 const f=fixture({loseBeforeDmCapture:true});f.sendDm();assert.equal(f.proof(),false);assert.equal(f.S.dm.logs[peer].length,2);
 assert.deepEqual(kinds(f,"UI.OWN_DM_APPEND"),appendOk);assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),[]);assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),[]);assert.equal(f.writeCount(),0);checkNoPayload(f);
});
test("scope lost inside readback, even if bytes initially matched, cannot promote readback or owner saved",()=>{
 const f=fixture({loseAtReadback:true});f.sendPublic();assert.equal(f.proof(),false);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"saved");
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);assert.equal(f.writeCount(),1);checkNoPayload(f);
});
test("scope lost after confirmed readback but before owner end preserves only earlier positive readback, never owner OK",()=>{
 const f=fixture({loseAfterReadback:true});f.sendDm();assert.equal(f.proof(),false);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"saved");
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),savedOk);assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),[["START","PENDING","NONE"],["END","UNKNOWN","NO_EVIDENCE"]]);assert.equal(f.writeCount(),1);checkNoPayload(f);
});

test("actual proof rejects stale native checkpoint before trace attach despite previously accepted local session",()=>{
 const f=fixture({staleBeforeAttach:true});assert.equal(f.proof(),false);assert.equal(f.handle.kind,"disabled");
 f.sendPublic();assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"conflict");assert.equal(rows(f).length,0);assert.equal(f.writeCount(),0);
});
test("known native conflict can close an already started capture after proof loss, without positive readback",()=>{
 const f=fixture({loseBeforeWrite:true});f.sendPublic();assert.equal(f.proof(),false);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"conflict");
 assert.deepEqual(kinds(f,"UI.OWN_PUBLIC_APPEND"),appendOk);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT"),[["START","PENDING","NONE"],["END","FAIL","CONFLICT"]]);
 assert.deepEqual(kinds(f,"WORLD.CHECKPOINT_READBACK"),[]);assert.equal(f.writeCount(),0);checkNoPayload(f);
});
const shortPins={
 "util.js":"eeed3319b9325afa3a14d3c64d120c33704dd3e5",
 "conflict/local-draft-duel.js":"7ea4470c4969834b683823db5f3c2522f7a68987",
 "conflict/tactical-resolver.js":"be66af4ca1075653261d37d7384108a48fe9de1a",
 "ui/ordinary-history.js":"b97b459e262b74b1d2964588acceb24b89cf39c8",
 "conflict/conflict-core.js":"f59aba09dfb50ceef5c1a8b44c416fa7e678f540",
 "conflict/conflict-api.js":tree==="docs"?"904197b7805ed971efd3944c0fbf183652583a65":"87bf9c5403153f71611655ab87bf67786f1e6554"
};
test("same shared recorder: real ordinary own append followed by real short dispute, isolated operation tokens",()=>{
 const f=fixture(),G=f.Game,S=f.S;f.click("btnSend");f.sendPublic();
 assert.equal(f.proof(),true);assert.equal(rows(f).filter(e=>e.eventCode==="UI.OWN_PUBLIC_APPEND"&&e.phase==="END").length,1);
 const npcId="PRIVATE_SHORT_NPC";
 S.me.points=10;S.me.influence=0;S.battles=[];S.players={me:S.me,[npcId]:{id:npcId,name:"PRIVATE_SHORT_NAME",npc:true,role:"crowd",influence:0,points:10}};
 G.Stage7FirstExperience={isActivePending:()=>false,isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 G.Data={allowedColorsByInfluence:()=>["y"],tierKeyByInfluence:()=>"y1",colorFromTierKey:()=>"y",pick:a=>a[0]};
 G._ConflictEconomy.applyStart=()=>{};G._ConflictEconomy.applyResult=()=>{};
 f.context.location.search="";Object.assign(f.context,{setInterval:()=>1,clearInterval:()=>{}});
 for(const [file,expected] of Object.entries(shortPins)){
  const bytes=readFileSync(resolve(root,tree,file));assert.equal(blob(bytes),expected,tree+"/"+file);
  vm.runInContext(bytes.toString("utf8"),f.context,{filename:file});
 }
 const r=G.Conflict.startWith(npcId,{inlineDraftExchange:true});assert.equal(r.ok,true);const b=r.battle;
 assert.equal(b.localDraftMode,"two-role-v1");b.localChatAnchor={messageId:"PRIVATE_SHORT_ANCHOR",targetId:npcId};
 let choice=null;
 for(let a=0;a<3&&!choice;a++)for(let d=0;d<3&&!choice;d++)if(["win","lose"].includes(G.LocalDraftDuel.judgeCanonical(a,d,b.localDraftNpcMoves.attack,b.localDraftNpcMoves.defense,{me:"y",npc:"y"})?.verdict))choice=[a,d];
 assert.ok(choice);assert.equal(G.Conflict.commitLocalDraftExchange(b.id,...choice).ok,true);assert.equal(b.finished,true);assert.equal(b.resolved,true);
 assert.equal(G.OrdinaryHistory.forState(S).read().rows.filter(x=>x.id===b.id).length,1);
 const events=allRows(f),slots=f.slots();assert.equal(slots.length,1);
 assert.equal(new Set(events.map(x=>x.runId)).size,1);
 const click=events.find(e=>e.eventCode==="UI.CLICK"&&e.actionCode==="CHAT_SEND"),ownEnd=events.find(e=>e.eventCode==="UI.OWN_PUBLIC_APPEND"&&e.phase==="END"),battleEnd=events.find(e=>e.eventCode==="BATTLE.SETTLE"&&e.phase==="END");
 assert.ok(click&&ownEnd&&battleEnd);assert.equal(click.outcome,"UNKNOWN");assert.equal(ownEnd.outcome,"OK");assert.equal(battleEnd.outcome,"OK");
 assert.equal(new Set([click.operationId,ownEnd.operationId,battleEnd.operationId]).size,3);
 for(const id of [ownEnd.operationId,battleEnd.operationId])assert.deepEqual(events.filter(e=>e.operationId===id&&e.eventCode==="WORLD.CHECKPOINT").map(e=>[e.phase,e.outcome]),[["START","PENDING"],["END","OK"]]);
 assert.deepEqual(events.filter(e=>e.eventCode==="WORLD.CHECKPOINT_READBACK").map(e=>[e.operationId,e.phase,e.outcome]),[[ownEnd.operationId,"START","PENDING"],[ownEnd.operationId,"END","OK"]]);
 assert.equal(Object.hasOwn(f.context,"__ownerTestOwnMessageTraceV1"),false);assert.ok(Object.isFrozen(f.context.__closedOwnerFlightHooksV1));
 assert.equal(JSON.stringify(slots).includes("PRIVATE_"),false);checkNoPayload(f);
 console.log("COMBINED_OWN_AND_SHORT_SPOR_VM_PASS "+tree);
});
