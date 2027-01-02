import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'ordinary-territory.js':'ordinary-territory.js','light-onboarding-state.js':'conflict/light-onboarding-state.js','light-onboarding-tactics.js':'conflict/light-onboarding-tactics.js','state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
const fixtureCatalogue=await import(new URL("../"+tree+"/ui/ordinary-sticker-picker.mjs",import.meta.url));
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false, lateResolver=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,URL,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};ctx.window=ctx;store.set("AsyncScene_direct_default_nickname_v1",name);vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','light-onboarding-state.js','light-onboarding-tactics.js','state.js','npcs.js','ordinary-territory.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js']) {if(lateResolver&&n==='tactical-resolver.js')continue;let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-api.js',import.meta.url),'utf8'),ctx,{filename:'conflict-api.js'});
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/ui/mini-onboarding.js',import.meta.url),'utf8'),ctx,{filename:'mini-onboarding.js'});
 ctx.__fixtureCatalogue=fixtureCatalogue;
 const stickerSource=fs.readFileSync(new URL('../'+tree+'/ui/ordinary-stickers.js',import.meta.url),'utf8');
 assert.equal(stickerSource.split("let catalogue=null,").length,2);
 vm.runInContext(stickerSource.replace("let catalogue=null,","let catalogue=window.__fixtureCatalogue,"),ctx,{filename:'ordinary-stickers.js'});
 const s=Game.__S;if(mode==='demo')s.flags.stage715Demo=true;let resume=Game.OrdinaryWorld.resumeAtBoot(name);if(['ready','missing'].includes(resume.kind)&&Game.OrdinaryWorld.beginSession(name).kind!=='saved')resume={kind:'unavailable'};if(!['ready','unavailable','recovery','new-recovery'].includes(resume.kind)&&!earlyRoster)Game.__A.seedPlayers();s.me.name=name;if(!['unavailable','recovery','new-recovery'].includes(resume.kind))s.flags.started=true;Game.UI={S:s,requestRenderAll(){}};
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}


test("real native light onboarding then first natural ordinary dispute, both initiators",()=>{
 for(const incoming of [false,true])for(const desired of ["win","lose"]){
  const name="Fictional mini "+incoming+" "+desired,f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s;
  G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
  const id=G.LightOnboardingState.ID;
  assert.equal(W.beginLightOnboarding().kind,"saved");
  assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
  for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
  assert.equal(G.Conflict.settleLightOnboarding().ok,true);
  assert.equal(S.progress.miniOnboarding,undefined);
  G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:id,sourceTag:"light_onboarding"});
  assert.equal(W.closeLightOnboardingScene().kind,"saved");assert.ok(W.miniGuideScope());
  const weak=S.players.npc_sad;assert.ok(weak?.npc===true&&weak.role==="crowd"&&G.Data.allowedColorsByInfluence(weak.influence,weak.role)?.[0]==="y");
  f.advance(1000);const before=f.E.sumPointsSnapshot().total;
  if(incoming)G.NPC.pickAttackByInfluence=()=>({id:"canon_mini_native_fixture",type:"yesno",text:"Вымышленная реплика",_color:"y"});
  const started=incoming?G.Conflict.incoming(weak.id,{inlineDraftExchange:true}):G.Conflict.startWith(weak.id,{inlineDraftExchange:true});
  assert.equal(started.ok,true,JSON.stringify(started));const b=started.battle;b.localChatAnchor={messageId:"mini-native-fixture-anchor",targetId:b.opponentId};
  assert.equal(S.progress.miniOnboarding,undefined);
  let chosen=null;
  for(let a=0;a<3;a++)for(let d=0;d<3;d++){
    const turn=G.LocalDraftDuel.reveal(a,d,incoming,undefined,{me:"y",npc:"y"},b.localDraftNpcMoves);
    if(turn?.verdict===desired)chosen={a,d};
  }
  assert.ok(chosen);
  assert.equal(G.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d).ok,true);assert.equal(b.result,desired);
  assert.equal(S.progress.miniOnboarding?.learned.firstBattle,desired);
  assert.ok(G.MiniOnboarding.sadDmIntroduction(weak)?.includes("нормально поговорить"));
  assert.equal(G.MiniOnboarding.sadDmIntroduction({...weak}),null);
  const raw=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name)));
  assert.equal(raw.checkpoint.state.progress.miniOnboarding.learned.firstBattle,desired);
  assert.equal(f.E.sumPointsSnapshot().total,before);
  const log=JSON.stringify(G.__D.moneyLog);
  assert.equal(G.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d).ok,false);
  assert.equal(JSON.stringify(G.__D.moneyLog),log);
  assert.equal(f.hide().kind,"saved");
  const r=fresh("ordinary",f.store,name,f.clock()+1);
  assert.equal(r.resume.kind,"ready");assert.equal(r.s.progress.miniOnboarding.learned.firstBattle,desired);
  assert.equal(r.Game.MiniOnboarding.observe("firstBattle",desired),false);
  assert.equal(JSON.stringify(r.Game.__D.moneyLog),log);assert.equal(r.E.sumPointsSnapshot().total,before);
 }
 console.log(tree+" MINI_OB_FIRST_REAL_NATIVE_BOTH_INITIATORS_PASS");
});


test("actual native NPC incoming DM learned only from open thread, persisted without fake sender",()=>{
 const name="Fictional private mini",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s,M=G.MiniOnboarding;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};const id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:id,sourceTag:"light_onboarding"});
 assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const sad=S.players.npc_sad;assert.ok(sad);assert.equal(M.sadDmIntroduction(sad),null);
 const before=G._ConflictEconomy.sumPointsSnapshot().total;
 G.__A.pushDm(sad.id,sad.name,"реальная тестовая реплика",{isSystem:false,playerId:sad.id});
 const row=S.dm.logs[sad.id].at(-1);assert.ok(row.id);
 assert.equal(M.noteIncomingDm(sad.id,row),false);
 S.dm.open=true;S.dm.activeId=sad.id;S.dm.withId=sad.id;
 assert.equal(M.noteIncomingDm(sad.id,{...row}),false);
 assert.equal(M.noteIncomingDm(sad.id,row),true);
 assert.equal(M.noteIncomingDm(sad.id,row),false);
 const saved=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name))).checkpoint.state;
 assert.equal(saved.progress.miniOnboarding.learned.privateChat,true);
 assert.equal(saved.ordinaryDmHistory[sad.id].at(-1).playerId,sad.id);
 assert.equal(saved.ordinaryDmHistory[sad.id].at(-1).text,row.text);
 assert.equal(G._ConflictEconomy.sumPointsSnapshot().total,before);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,name,f.clock()+1);
 assert.equal(r.resume.kind,"ready");assert.equal(r.s.dm.logs[sad.id].at(-1).id,row.id);
 assert.equal(r.s.progress.miniOnboarding.learned.privateChat,true);
 assert.equal(r.Game._ConflictEconomy.sumPointsSnapshot().total,before);
 console.log(tree+" MINI_OB_NATIVE_INCOMING_DISCOVERY_PASS");
});


test("Memologist sticker: existing ordinary sender, separate NPC provenance and exact reload",()=>{
 const name="Мемолог",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s,O=G.OrdinaryStickers;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};const guide=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,"saved");const meme=S.players.npc_meme;
 assert.equal(O.maybeNpcChatSticker(meme),false);
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",guide],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:guide,sourceTag:"light_onboarding"});
 assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const n=S.players.npc_meme,before=G._ConflictEconomy.sumPointsSnapshot().total;
 assert.ok(n);assert.equal(O.maybeNpcChatSticker({...n}),false);
 f.advance(1000);f.random([0.9]);assert.equal(O.maybeNpcChatSticker(n),false);
 const clockBefore=S.lastPlayerMessageAt, reactions=S.chat.filter(m=>m.sourceTag==="player_reaction").length;
 f.random([0.1,0.3,0.5]);assert.equal(O.maybeNpcChatSticker(n),true);
 assert.equal(S.lastPlayerMessageAt,clockBefore);
 assert.equal(S.chat.filter(m=>m.sourceTag==="player_reaction").length,reactions);
 // Rejected typed NPC append also must not fall through the same-name player path.
 G.UI.pushChat({id:"invalid-memo",name:n.name,speakerId:n.id,sourceTag:"ordinary_npc_sticker",text:"",preserveText:true,stickerId:"invalid"});
 assert.equal(S.chat.some(m=>m.id==="invalid-memo"),false);
 assert.equal(S.lastPlayerMessageAt,clockBefore);
 assert.equal(S.chat.filter(m=>m.sourceTag==="player_reaction").length,reactions);
 const row=S.chat.at(-1);assert.equal(row.speakerId,n.id);assert.equal(row.name,n.name);assert.equal(row.sourceTag,"ordinary_npc_sticker");
 assert.equal(O.validNpcChatRow(row,S.players,true),true);assert.equal(O.validChatRow(row,name),false);
 assert.equal(O.validNpcChatRow({...row,speakerId:"me"},S.players,true),false);
 assert.equal(O.validNpcChatRow({...row,stickerId:"unknown"},S.players,true),false);
 assert.equal(O.validNpcChatRow(row,S.players,false),false);assert.equal(S.progress.miniOnboarding?.learned?.sticker,undefined);
 assert.equal(G._ConflictEconomy.sumPointsSnapshot().total,before);
 const saved=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name))).checkpoint.state;
 assert.equal(saved.chat.at(-1).id,row.id);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,name,f.clock()+1);
 assert.equal(r.resume.kind,"ready");assert.equal(r.s.chat.at(-1).id,row.id);assert.equal(r.s.chat.at(-1).speakerId,n.id);
 assert.equal(r.Game._ConflictEconomy.sumPointsSnapshot().total,before);
 console.log(tree+" MINI_OB_NATIVE_MEMO_STICKER_PROVENANCE_PASS");
});

test("Memologist native private sticker: real typed peer, visible ordinary context and exact persistence",()=>{
 const name="Мемолог",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s,O=G.OrdinaryStickers;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};const guide=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,"saved");const n=S.players.npc_meme;
 assert.equal(O.maybeNpcDmSticker(n),false);
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",guide],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:guide,sourceTag:"light_onboarding"});assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const peer=S.players.npc_meme,balance=G._ConflictEconomy.sumPointsSnapshot().total,lastPlayer=S.lastPlayerMessageAt,rep=S.rep;S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;
 G.UI.isMobilePanelMode=()=>false;G.UI.isPanelCollapsed=()=>true;
 assert.equal(O.maybeNpcDmSticker(peer),false);assert.equal(O.validNpcDmInput(S,peer.id,peer.name,peer.id,"046-0001"),false);
 G.UI.isPanelCollapsed=()=>false;
 assert.equal(O.maybeNpcDmSticker(peer),false); // no actual visible DOM
 let overlay=false,full=false,selected=false,connected=true,offscreen=false;
 const rect=()=>({left:0,right:200,top:offscreen?900:20,bottom:offscreen?1050:300}),log={get isConnected(){return connected;},getClientRects:()=>[rect()],getBoundingClientRect:rect},block={isConnected:true,contains:el=>el===log,getClientRects:()=>[rect()],getBoundingClientRect:rect,classList:{contains:k=>k==="panel--full"&&full}},blocks={classList:{contains:k=>k==="has-overlay-panel"&&overlay}},tab={getAttribute:k=>k==="aria-selected"&&selected?"true":"false"};
 f.ctx.document={visibilityState:"visible",getElementById:id=>({dmBlock:block,dmLog:log,blocks,mobileTabDm:tab})[id]};f.ctx.innerWidth=390;f.ctx.innerHeight=844;
 overlay=true;assert.equal(O.maybeNpcDmSticker(peer),false);overlay=false;
 offscreen=true;assert.equal(O.maybeNpcDmSticker(peer),false);offscreen=false;
 connected=false;assert.equal(O.maybeNpcDmSticker(peer),false);connected=true;
 f.ctx.document.visibilityState="hidden";assert.equal(O.maybeNpcDmSticker(peer),false);f.ctx.document.visibilityState="visible";
 G.UI.isMobilePanelMode=()=>true;assert.equal(O.maybeNpcDmSticker(peer),false);selected=true;assert.equal(O.validNpcDmInput(S,peer.id,peer.name,peer.id,"046-0001"),true);G.UI.isMobilePanelMode=()=>false;
 assert.equal(O.maybeNpcDmSticker({...peer}),false);
 const count=S.dm.logs[peer.id]?.length||0;
 G.__A.pushDm(peer.id,peer.name,"",{isSystem:false,playerId:"me",stickerId:"046-0001"});
 G.__A.pushDm(peer.id,peer.name,"not a sticker",{isSystem:false,playerId:peer.id,stickerId:"046-0001"});
 G.__A.pushDm(peer.id,peer.name,"",{isSystem:false,playerId:peer.id,stickerId:"unknown"});
 assert.equal(S.dm.logs[peer.id]?.length||0,count);
 f.random([0.1,0.3,0.5]);assert.equal(O.maybeNpcDmSticker(peer),true);
 const row=S.dm.logs[peer.id].at(-1);assert.equal(row.playerId,peer.id);assert.equal(row.name,peer.name);assert.equal(row.text,"");assert.ok(O.validNpcDmRow(row,peer,true));assert.equal(O.validNpcDmRow(row,peer,false),false);assert.equal(O.validNpcDmRow({...row,from:name},peer,true),false);assert.equal(O.savedIncomingDm(row,name,peer),false);assert.equal(O.validOwnDmText(row,name),false);assert.equal(S.progress.miniOnboarding?.learned?.sticker,undefined);assert.equal(S.progress.miniOnboarding?.learned?.privateChat,undefined);assert.equal(S.lastPlayerMessageAt,lastPlayer);assert.equal(S.rep,rep);assert.equal(G._ConflictEconomy.sumPointsSnapshot().total,balance);
 const saved=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name))).checkpoint.state;assert.deepEqual(JSON.parse(JSON.stringify(row)),saved.ordinaryDmHistory[peer.id].at(-1));
 assert.equal(O.validDmHistory(saved.ordinaryDmHistory,saved.players,name,false,false),false);assert.equal(O.validDmHistory(saved.ordinaryDmHistory,saved.players,name,false,true),true);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,name,f.clock()+1);assert.equal(r.resume.kind,"ready");assert.equal(r.s.dm.logs[peer.id].filter(x=>x.id===row.id).length,1);
 const img=r.Game.OrdinaryStickers.renderDmSticker({baseURI:"http://127.0.0.1:1234/AsyncScene/",createElement:()=>({dataset:{}})},r.s.dm.logs[peer.id].at(-1),peer.id);assert.ok(img);assert.match(img.src,/\/stickers\//);assert.equal(r.Game._ConflictEconomy.sumPointsSnapshot().total,balance);
 console.log(tree+" MINI_OB_NATIVE_MEMO_PRIVATE_STICKER_PASS");
});

test("normal native NPC event scheduler creates a real viewer event without player's vote",()=>{
 const name="Fictional viewer probe",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 const guide=G.LightOnboardingState.ID;assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",guide],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:guide,sourceTag:"light_onboarding"});
 assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const stat=()=>({points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence});
 const before=stat();let seed=29427,seen=null;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<30&&!seen;i++){
  f.advance(24000);f.random(Array.from({length:100},rand),0.5);
  const res=G.UI.__fixtureRunEvent({source:"timer"});
  seen=S.events.find(e=>e.canonicalNpcRound===true&&e.state==="open"&&!e.closed&&!e.crowd?.decided);
  if(i<4)console.log("R334_SCHEDULER",i,JSON.stringify(res));
 }
 assert.ok(seen,"actual native scheduler did not produce an open NPC round");
 assert.ok(S.players[seen.aId]?.npc&&S.players[seen.bId]?.npc&&seen.aId!==seen.bId);
 assert.ok(!Object.hasOwn(seen.crowd.voters||{},S.me.id));
 assert.deepEqual(stat(),before);
 const publicRows=S.chat.filter(x=>x.battleId===seen.id||x.eventId===seen.id);
 assert.ok(publicRows.some(x=>x.sourceTag==="npc_canonical_exchange"));
 console.log(tree+" MINI_OB_NATIVE_REAL_VIEWER_EVENT_PASS");
 // No DOM renderer was run: do not call noteCrowdViewer by hand.
 assert.equal(f.store.has(W.miniGuideScope()+":crowdViewer"),false);
});

test("actual first ordinary money ledger rows at saved checkpoint",()=>{
 for(const incoming of [false,true])for(const desired of ["win","lose"]){
 const name="Fictional receipt "+incoming+" "+desired,f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};const id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:id,sourceTag:"light_onboarding"});assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const npc=S.players.npc_sad;f.advance(1000);const points=S.me.points;assert.equal(W.miniSavedFirstBattleMoney(),null);
 if(incoming)G.NPC.pickAttackByInfluence=()=>({id:"canon_mini_native_fixture",type:"yesno",text:"Вымышленная реплика",_color:"y"});
 const res=incoming?G.Conflict.incoming(npc.id,{inlineDraftExchange:true}):G.Conflict.startWith(npc.id,{inlineDraftExchange:true});
 assert.equal(res.ok,true,JSON.stringify(res));const b=res.battle;b.localChatAnchor={messageId:"money-native-anchor",targetId:b.opponentId};
 let chosen;for(let a=0;a<3;a++)for(let d=0;d<3;d++){const turn=G.LocalDraftDuel.reveal(a,d,incoming,undefined,{me:"y",npc:"y"},b.localDraftNpcMoves);if(turn?.verdict===desired)chosen={a,d};}
 assert.ok(chosen);assert.equal(G.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d).ok,true);assert.equal(b.result,desired);
 const cp=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name))).checkpoint;
 assert.equal(cp.state.progress.miniOnboarding.learned.firstBattle,desired);
 const view=cp.economy.byBattle[b.id].map(i=>cp.economy.journal[i]);
 const rows=view.filter(x=>x.battleId===b.id&&x.kind!=="debug"&&x.currency!=="rep"&&x.sourceId!==x.targetId&&(x.sourceId==="me"||x.targetId==="me")&&Number.isSafeInteger(x.amount)&&x.amount>0);
 const debit=rows.filter(x=>x.sourceId==="me").reduce((s,x)=>s+x.amount,0),credit=rows.filter(x=>x.targetId==="me").reduce((s,x)=>s+x.amount,0);
 assert.equal(credit-debit,S.me.points-points);
 const expected={entry:incoming?null:1,resultAmount:2};
 assert.deepEqual(JSON.parse(JSON.stringify(W.miniSavedFirstBattleMoney())),expected);
 assert.equal(cp.state.progress.miniOnboarding.version,2);
 assert.deepEqual(JSON.parse(JSON.stringify(cp.state.progress.miniOnboarding.firstBattleProof)),{battleId:b.id,opponentId:npc.id,result:desired});
 assert.equal(f.hide().kind,"saved");const cleanCopy=new Map(f.store);const restored=fresh("ordinary",f.store,name,f.clock()+1);assert.equal(restored.resume.kind,"ready");
 assert.deepEqual(JSON.parse(JSON.stringify(restored.Game.__D.moneyLogByBattle[b.id])),view);
 assert.deepEqual(JSON.parse(JSON.stringify(restored.Game.OrdinaryWorld.miniSavedFirstBattleMoney())),expected);
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name);
 function negative(mutator,old=false){
  const alt=new Map(cleanCopy),wrapper=JSON.parse(alt.get(key));mutator(wrapper.checkpoint);alt.set(key,JSON.stringify(wrapper));
  const r=fresh("ordinary",alt,name,f.clock()+2);
  assert.equal(r.resume.kind,"ready");
  assert.equal(r.Game.OrdinaryWorld.miniSavedFirstBattleMoney(),null);
  if(old)assert.equal(r.Game.OrdinaryWorld.miniSavedLessons().learned.firstBattle,desired);
 }
 negative(c=>{const r=c.state.progress.miniOnboarding;c.state.progress.miniOnboarding={version:1,learned:r.learned};},true);
 negative(c=>{c.state.progress.miniOnboarding.firstBattleProof.battleId="unrelated";});
 negative(c=>{c.state.progress.miniOnboarding.firstBattleProof.result=desired==="win"?"lose":"win";});
 negative(c=>{delete c.economy.byBattle[b.id];});
 negative(c=>{c.economy.byBattle[b.id].push(c.economy.byBattle[b.id][0]);});
 negative(c=>{const r=c.economy.byBattle[b.id].map(i=>c.economy.journal[i]).find(r=>r.reason==="battle_win_take");r.currency="rep";});
 negative(c=>{const r=c.economy.byBattle[b.id].map(i=>c.economy.journal[i]).find(r=>r.reason==="battle_win_take");r.sourceId=r.targetId;});
 negative(c=>{const r=c.economy.byBattle[b.id].map(i=>c.economy.journal[i]).find(r=>r.reason==="battle_win_take");r.battleId="wrong";});
 negative(c=>{c.state.battles.find(x=>x.id===b.id).wasDraw=true;});
 console.log(tree+" R343_MONEY_DIRECT_RECEIPT_PASS "+incoming+" "+desired);
 console.log(tree,JSON.stringify({incoming,desired,debit,credit,net:credit-debit,rows:rows.map(x=>({reason:x.reason,amount:x.amount,sourceId:x.sourceId,targetId:x.targetId,currency:x.currency??null})),fullRows:view.length}));
 }
 console.log(tree+" MINI_OB_NATIVE_DIRECT_MONEY_RECEIPT_PASS");
});


test("actual ordinary first draw seven-vote receipt, each initiator and result",()=>{
 for(const incoming of [false,true])for(const selectedSeed of [2,29427]){
 const name="Fictional crowd receipt "+incoming+" "+selectedSeed,f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};const id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:id,sourceTag:"light_onboarding"});assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const npc=S.players.npc_sad;f.advance(1000);
 if(incoming)G.NPC.pickAttackByInfluence=()=>({id:"canon_mini_native_fixture",type:"yesno",text:"Вымышленная реплика",_color:"y"});
 const res=incoming?G.Conflict.incoming(npc.id,{inlineDraftExchange:true}):G.Conflict.startWith(npc.id,{inlineDraftExchange:true});assert.equal(res.ok,true);const b=res.battle;b.localChatAnchor={messageId:"crowd-money-native-anchor",targetId:b.opponentId};
 let chosen;for(let a=0;a<3;a++)for(let d=0;d<3;d++){const turn=G.LocalDraftDuel.reveal(a,d,incoming,undefined,{me:"y",npc:"y"},b.localDraftNpcMoves);if(turn?.verdict==="draw")chosen={a,d};}
 assert.ok(chosen);assert.equal(G.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d).ok,true);assert.equal(b.status,"crowd");
 assert.equal(W.miniSavedFirstBattleMoney(),null);assert.equal(W.miniSavedFirstBattleCrowdMoney(),null);
 let seed=selectedSeed;f.random(Array.from({length:2000},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}));
 for(let i=0;i<150&&!b.finished;i++){f.advance(1000);G.Conflict.applyCrowdVoteTick(b.id);}
 assert.equal(b.finished,true);assert.equal(b.resolved,true);assert.equal(b.wasDraw,true);assert.equal(b.crowd.decided,true);assert.equal(b.crowd.votesA+b.crowd.votesB,7);
 const cp=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name))).checkpoint;
 assert.equal(cp.state.progress.miniOnboarding.firstBattleProof.battleId,b.id);
 assert.equal(W.miniSavedFirstBattleMoney(),null);
 const expected={entry:incoming?null:1,resultAmount:2,penaltyAmount:2,remainderAmount:incoming?(selectedSeed===2?null:2):(selectedSeed===2?3:1)};
 assert.equal(b.result,incoming?(selectedSeed===2?"lose":"win"):(selectedSeed===2?"win":"lose"));
 assert.deepEqual(JSON.parse(JSON.stringify(W.miniSavedFirstBattleCrowdMoney())),expected);
 const rows=cp.economy.byBattle[b.id].map(i=>cp.economy.journal[i]);
 assert.ok(rows.length>0);
 assert.equal(f.hide().kind,"saved");const clean=new Map(f.store);const restored=fresh("ordinary",f.store,name,f.clock()+1);assert.equal(restored.resume.kind,"ready");assert.equal(restored.Game.OrdinaryWorld.miniSavedFirstBattleMoney(),null);
 assert.deepEqual(JSON.parse(JSON.stringify(restored.Game.OrdinaryWorld.miniSavedFirstBattleCrowdMoney())),expected);
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name);
 function negative(mutator){const alt=new Map(clean),wrapper=JSON.parse(alt.get(key));mutator(wrapper.checkpoint);alt.set(key,JSON.stringify(wrapper));const r=fresh("ordinary",alt,name,f.clock()+2);assert.equal(r.resume.kind,"ready");assert.equal(r.Game.OrdinaryWorld.miniSavedFirstBattleCrowdMoney(),null);}
 negative(c=>{c.state.battles.find(x=>x.id===b.id).crowd.votesA=0;c.state.battles.find(x=>x.id===b.id).crowd.votesB=1;});
 negative(c=>{delete c.economy.byBattle[b.id];});
 negative(c=>{const v=c.state.battles.find(x=>x.id===b.id).crowd.voters,k=Object.keys(v)[0];v[k]="invalid";});
 negative(c=>{const penalty=c.economy.byBattle[b.id].map(i=>c.economy.journal[i]).find(r=>r.reason==="crowd_vote_loser_penalty");penalty.amount=0;});
 negative(c=>{const penalty=c.economy.byBattle[b.id].map(i=>c.economy.journal[i]).find(r=>r.reason==="crowd_vote_loser_penalty");penalty.currency="rep";});
 if(b.result==="win")negative(c=>{const row=c.economy.byBattle[b.id].map(i=>c.economy.journal[i]).find(r=>r.reason.startsWith("crowd_vote_remainder")&&r.targetId==="me");assert.ok(row);row.reason=incoming?"crowd_vote_remainder_win":"crowd_vote_remainder_split_attacker";});
 console.log(tree+" R355_CROWD_MONEY_PASS "+incoming+" "+selectedSeed+" "+JSON.stringify(expected));
 }

 console.log(tree+" MINI_OB_NATIVE_CROWD_MONEY_RECEIPT_PASS");
});

test("actual ordinary crowd timeout omits unverified amounts",()=>{
 const name="Fictional crowd receipt",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};const id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:id,sourceTag:"light_onboarding"});assert.equal(W.closeLightOnboardingScene().kind,"saved");
 const npc=S.players.npc_sad;f.advance(1000);
 const res=G.Conflict.startWith(npc.id,{inlineDraftExchange:true});assert.equal(res.ok,true);const b=res.battle;b.localChatAnchor={messageId:"crowd-money-native-anchor",targetId:b.opponentId};
 let chosen;for(let a=0;a<3;a++)for(let d=0;d<3;d++){const turn=G.LocalDraftDuel.reveal(a,d,false,undefined,{me:"y",npc:"y"},b.localDraftNpcMoves);if(turn?.verdict==="draw")chosen={a,d};}
 assert.ok(chosen);assert.equal(G.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d).ok,true);assert.equal(b.status,"crowd");
 assert.equal(W.miniSavedFirstBattleMoney(),null);assert.equal(W.miniSavedFirstBattleCrowdMoney(),null);
 for(let i=0;i<150&&!b.finished;i++){f.advance(1000);G.Conflict.applyCrowdVoteTick(b.id);}
 assert.equal(b.finished,true);assert.equal(b.resolved,true);assert.equal(b.wasDraw,true);assert.equal(b.crowd.decided,true);assert.ok(b.crowd.votesA+b.crowd.votesB<7);
 const cp=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name))).checkpoint;
 assert.equal(cp.state.progress.miniOnboarding.firstBattleProof.battleId,b.id);
 assert.equal(W.miniSavedFirstBattleMoney(),null);assert.equal(W.miniSavedFirstBattleCrowdMoney(),null);
 const rows=cp.economy.byBattle[b.id].map(i=>cp.economy.journal[i]);
 assert.ok(rows.length>0);
 assert.equal(f.hide().kind,"saved");const restored=fresh("ordinary",f.store,name,f.clock()+1);assert.equal(restored.resume.kind,"ready");assert.equal(restored.Game.OrdinaryWorld.miniSavedFirstBattleMoney(),null);assert.equal(restored.Game.OrdinaryWorld.miniSavedFirstBattleCrowdMoney(),null);
 console.log(tree+" MINI_OB_NATIVE_CROWD_TIMEOUT_NO_RECEIPT_PASS");
});
