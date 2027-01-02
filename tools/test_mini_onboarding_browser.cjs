"use strict";
// Actual browser UI, isolated fictional loopback identity; not a physical iPhone.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,"..");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png",".svg":"image/svg+xml",".ico":"image/x-icon",".webp":"image/webp"};
function serve(tree){
 const base=path.resolve(root,tree);
 return http.createServer((req,res)=>{
  let pathname;try{pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);}catch(_){return res.writeHead(400).end();}
  if(!pathname.startsWith("/AsyncScene/"))return res.writeHead(404).end();
  const file=path.resolve(base,pathname==="/AsyncScene/"?"index.html":pathname.slice("/AsyncScene/".length));
  if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
  fs.readFile(file,(e,b)=>{if(e)return res.writeHead(404).end();res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"});res.end(b);});
 });
}
const row=(p,id)=>p.locator('[data-msg-id="light-ob-v1:'+id+'"]');
async function completeLight(p,url){
 await p.goto(url,{waitUntil:"domcontentloaded"});
 await p.locator("#nameInput").waitFor({state:"visible"});
 await p.locator("#btnStart").click();
 await row(p,"expand").waitFor({state:"visible",timeout:15000});
 const focus=p.locator("#chatFocusToggle");
 if(await focus.isEnabled()&&await p.evaluate(()=>!document.getElementById("app").hasAttribute("data-chat-focus")))await focus.tap();
 await p.waitForFunction(()=>document.getElementById("btnSend")?.disabled===false);
 await p.locator("#chatInput").fill("Привет");await p.locator("#btnSend").tap();await row(p,"challenge").waitFor({state:"visible"});
 await row(p,"challenge").tap();await p.locator('[data-chat-challenge-action="confirm"]').tap();
 await p.locator('[data-light-ob-choice="attack-1"]').tap();await p.locator('[data-light-ob-choice="defense-2"]').tap();
 await row(p,"explain5").waitFor({state:"attached"});await p.waitForFunction(()=>document.getElementById("lightObReveal")?.disabled===false);
 await p.locator("#lightObReveal").tap();await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true,null,{timeout:20000});
 // This helper now explicitly returns to ordinary lower-panel layout on mobile.
 if(await focus.isEnabled()&&await p.evaluate(()=>document.getElementById("app").hasAttribute("data-chat-focus")))await focus.tap();
 await p.evaluate(()=>{const S=Game.__S;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;});
}
async function incomingVisibility(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  // Fixture only: use the genuine existing native incoming API to seed an
  // offscreen message and actual ordinary thread filler, not a mock renderer.
  await p.evaluate(()=>{
   Game.UI.stopLoops();Game.__A.setPanelSize("dm","collapsed");
   const s=Game.__S,n=s.players.npc_sad;
   Game.__A.pushDm(n.id,n.name,"Вымышленная старая реплика",{isSystem:false,playerId:n.id});
   for(let i=0;i<40;i++)Game.UI.dmPushLine(n.id,s.me.name,"Вымышленная строка "+i+" — "+"текст ".repeat(15));
  });
  assert.equal(await p.locator("#mobileTabDm").getAttribute("aria-selected"),"false");
  assert.equal(await p.evaluate(()=>Game.__S.progress.miniOnboarding?.learned?.privateChat??false),false);
  await p.evaluate(()=>{Game.UI.openDM("npc_sad");Game.__A.setPanelSize("dm","collapsed");Game.UI.renderDM();});
  await p.locator("#dmLog").waitFor({state:"visible"});
  assert.equal(await p.locator("#mobileTabDm").getAttribute("aria-selected"),"true");
  assert.equal(await p.evaluate(()=>Game.UI.getPanelSize("dm")),"collapsed");
  const old=p.locator("#dmLog .dmLine").filter({hasText:"Вымышленная старая реплика"});
  assert.equal(await old.count(),1);
  assert.equal(await old.evaluate(el=>{const r=el.getBoundingClientRect(),c=el.parentNode.getBoundingClientRect();return Math.min(r.bottom,c.bottom,window.innerHeight)>Math.max(r.top,c.top,0);}),false);
  assert.equal(await p.evaluate(()=>Game.__S.progress.miniOnboarding?.learned?.privateChat??false),false);
  // Positive: allow the actual native DM scheduler to select Sad, while
  // suppressing unrelated ambient chat and battles. No manual render call.
  const beforeIds=await p.evaluate(()=>{
   const S=Game.__S;S.npc.lastDmAt=0;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
   window.dmFixture={pick:Game.NPC.pickReactingNpc,chat:Game.NPC.randomForChat};
   Game.NPC.pickReactingNpc=()=>S.players.npc_sad;Game.NPC.randomForChat=()=>null;
   const ids=S.dm.logs.npc_sad.map(row=>row.id).filter(Boolean);Game.UI.startLoops();return ids;
  });
  let latestNative=null;
  for(let i=0;i<125&&!latestNative;i++){await p.clock.runFor(1000);latestNative=await p.evaluate(ids=>Game.__S.dm.logs.npc_sad.find(row=>row.playerId==="npc_sad"&&!ids.includes(row.id))||null,beforeIds);}
  assert.ok(latestNative,"actual native incoming scheduler did not append a new row");
  await p.clock.runFor(100);
  await p.evaluate(()=>{Game.UI.stopLoops();Game.NPC.pickReactingNpc=window.dmFixture.pick;Game.NPC.randomForChat=window.dmFixture.chat;});
  const latest=p.locator("#dmLog .dmLine").filter({hasText:latestNative.text}).last();
  await latest.waitFor({state:"visible"});
  assert.equal(await latest.evaluate(el=>{const r=el.getBoundingClientRect(),c=el.parentNode.getBoundingClientRect();return Math.min(r.bottom,c.bottom,window.innerHeight)>Math.max(r.top,c.top,0);}),true);
  await p.waitForFunction(()=>Game.OrdinaryWorld.miniSavedLessons()?.learned?.privateChat===true);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name))).checkpoint.state.ordinaryDmHistory.npc_sad.at(-1)),latestNative);
  assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_INCOMING_VISIBLE_ONLY_PASS");
 }finally{await ctx.close();}
}
async function memoStickerVisibility(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  await p.waitForFunction(()=>{const b=document.getElementById("ordinaryChatStickerBtn");return b&&!b.hidden&&b.title.startsWith("Стикеры")&&!b.title.includes("недоступны");});
  await p.evaluate(()=>{
   Game.UI.stopLoops();
   // The fixture controls only random selection. Real original scheduler,
   // catalog, native append, rendering, storage and image assets remain used.
   const n=Game.__S.players.npc_meme;
   window.memoFixture={pick:Game.NPC.randomForChat,random:Math.random,lastPlayer:Game.__S.lastPlayerMessageAt,reactions:Game.__S.chat.filter(m=>m.sourceTag==="player_reaction").length,coins:Game._ConflictEconomy.sumPointsSnapshot().total};
   Game.NPC.randomForChat=()=>n;Math.random=()=>0.1;
   Game.UI.startLoops();
  });
  const sticker=p.locator('#chatLog .bubble[data-speaker-id="npc_meme"] img.ordinaryStickerImage').first();
  for(let i=0;i<20&&!await sticker.isVisible();i++)await p.clock.runFor(1000);
  await sticker.waitFor({state:"visible",timeout:3000});
  const before=await p.evaluate(()=>{
   Game.UI.stopLoops();Game.NPC.randomForChat=window.memoFixture.pick;Math.random=window.memoFixture.random;
   const row=Game.__S.chat.find(m=>m.sourceTag==="ordinary_npc_sticker");
   const saved=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name))).checkpoint.state;
   return {row,rowSaved:saved.chat.find(m=>m.id===row?.id),learned:Game.__S.progress.miniOnboarding?.learned?.sticker??false,
    lastPlayerUnchanged:Game.__S.lastPlayerMessageAt===window.memoFixture.lastPlayer,reactionsSame:Game.__S.chat.filter(m=>m.sourceTag==="player_reaction").length===window.memoFixture.reactions,
    coinsSame:Game._ConflictEconomy.sumPointsSnapshot().total===window.memoFixture.coins};
  });
  assert.equal(before.row?.speakerId,"npc_meme");assert.deepEqual(before.rowSaved,before.row);assert.equal(before.learned,false);assert.equal(before.lastPlayerUnchanged,true);assert.equal(before.reactionsSame,true);assert.equal(before.coinsSame,true);
  await p.waitForFunction(()=>[...document.querySelectorAll('#chatLog .bubble[data-speaker-id="npc_meme"] img.ordinaryStickerImage')].some(img=>img.complete&&img.naturalWidth>0));
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true);await p.evaluate(()=>Game.UI.stopLoops());
  assert.equal(await p.evaluate(id=>Game.__S.chat.filter(m=>m.id===id&&m.speakerId==="npc_meme").length,before.row.id),1);
  await sticker.waitFor({state:"visible"});
  assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_MEMO_NATURAL_STICKER_PASS");
 }finally{await ctx.close();}
}
async function memoPrivateStickerVisibility(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  await p.waitForFunction(()=>{const b=document.getElementById("ordinaryChatStickerBtn");return b&&!b.hidden&&b.title.startsWith("Стикеры")&&!b.title.includes("недоступны");});
  await p.evaluate(()=>{
   const S=Game.__S;Game.UI.stopLoops();Game.UI.openDM("npc_meme");Game.UI.setPanelSize("dm","medium");Game.UI.renderDM();
   S.npc.lastDmAt=0;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
   window.memoPrivateFixture={pick:Game.NPC.pickReactingNpc,chat:Game.NPC.randomForChat,random:Math.random,coins:Game._ConflictEconomy.sumPointsSnapshot().total,lastPlayer:S.lastPlayerMessageAt};
   Game.NPC.pickReactingNpc=()=>S.players.npc_meme;Game.NPC.randomForChat=()=>null;Math.random=()=>0.1;Game.UI.startLoops();
  });
  assert.equal(await p.locator("#mobileTabDm").getAttribute("aria-selected"),"true");
  let row=null;for(let i=0;i<125&&!row;i++){await p.clock.runFor(1000);row=await p.evaluate(()=>Game.__S.dm.logs.npc_meme?.find(x=>x.stickerId&&x.playerId==="npc_meme")||null);}
  assert.ok(row,"natural private sticker did not arrive");await p.clock.runFor(100);
  const state=await p.evaluate(()=>{const S=Game.__S;Game.UI.stopLoops();Game.NPC.pickReactingNpc=window.memoPrivateFixture.pick;Game.NPC.randomForChat=window.memoPrivateFixture.chat;Math.random=window.memoPrivateFixture.random;const saved=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name))).checkpoint.state;return {rows:S.dm.logs.npc_meme,saved:saved.ordinaryDmHistory.npc_meme,learned:S.progress.miniOnboarding?.learned,coinsSame:Game._ConflictEconomy.sumPointsSnapshot().total===window.memoPrivateFixture.coins,lastSame:S.lastPlayerMessageAt===window.memoPrivateFixture.lastPlayer};});
  assert.equal(state.rows.filter(x=>x.id===row.id).length,1);assert.deepEqual(state.saved.find(x=>x.id===row.id),row);assert.equal(state.learned?.sticker,undefined);assert.equal(state.learned?.privateChat,undefined);assert.equal(state.coinsSame,true);assert.equal(state.lastSame,true);
  const img=p.locator('#dmLog .dmLine img.ordinaryStickerImage[data-sticker-id="'+row.stickerId+'"]').last();await img.waitFor({state:"visible"});await p.waitForFunction(id=>[...document.querySelectorAll('#dmLog img.ordinaryStickerImage')].some(x=>x.dataset.stickerId===id&&x.complete&&x.naturalWidth>0),row.stickerId);
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true);await p.evaluate(()=>{Game.UI.stopLoops();Game.UI.openDM("npc_meme");Game.UI.setPanelSize("dm","medium");Game.UI.renderDM();});
  assert.equal(await p.evaluate(id=>Game.__S.dm.logs.npc_meme.filter(x=>x.id===id).length,row.id),1);await img.waitFor({state:"visible"});assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_MEMO_PRIVATE_STICKER_PASS");
 }finally{await ctx.close();}
}
async function memoPrivateDesktopOverlay(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:1440,height:900},hasTouch:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage();await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  await p.waitForFunction(()=>{const b=document.getElementById("ordinaryChatStickerBtn");return b&&!b.hidden&&b.title.startsWith("Стикеры")&&!b.title.includes("недоступны");});
  await p.evaluate(()=>{Game.UI.stopLoops();Game.UI.openDM("npc_meme");Game.UI.setPanelSize("dm","medium");Game.UI.renderAll();});
  assert.equal(await p.evaluate(()=>Game.UI.isMobilePanelMode()),false);
  assert.equal(await p.evaluate(()=>Game.OrdinaryStickers.validNpcDmInput(Game.__S,"npc_meme",Game.__S.players.npc_meme.name,"npc_meme","046-0001")),true);
  await p.evaluate(()=>{Game.UI.setPanelSize("events","max");Game.UI.renderAll();Game.UI.updatePanelOverlayState();});
  await p.waitForFunction(()=>document.getElementById("blocks").classList.contains("has-overlay-panel")&&!document.getElementById("dmBlock").classList.contains("panel--full"));
  const observed=await p.evaluate(()=>{const S=Game.__S,n=S.players.npc_meme,before=S.dm.logs.npc_meme?.length||0,old=Math.random;Math.random=()=>0.1;let emitted;try{emitted=Game.OrdinaryStickers.maybeNpcDmSticker(n);}finally{Math.random=old;}return {emitted,before,after:S.dm.logs.npc_meme?.length||0,open:S.dm.open,active:S.dm.activeId};});
  assert.equal(observed.emitted,false);assert.equal(observed.before,observed.after);assert.equal(observed.open,true);assert.equal(observed.active,"npc_meme");
  console.log(tree+" MINI_OB_BROWSER_MEMO_PRIVATE_OVERLAY_DENIAL_PASS");
 }finally{await ctx.close();}
}
async function actualViewerEvent(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  const scope=await p.evaluate(()=>Game.OrdinaryWorld.miniGuideScope());assert.ok(scope);
  assert.equal(await p.locator("#mobileTabEvents").getAttribute("aria-selected"),"false");
  assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdViewer"),scope),null);
  const before=await p.evaluate(()=>{
   const S=Game.__S;Game.UI.stopLoops();Game.UI.closeDM();
   // Isolate the existing event scheduler from unrelated player challenges,
   // chat and DM. Use seeded randomness, not a forced actor or outcome.
   S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=0;
   window.viewerFixture={random:Math.random,chat:Game.NPC.randomForChat,dm:Game.NPC.pickReactingNpc};
   let seed=29427;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
   Game.NPC.randomForChat=()=>null;Game.NPC.pickReactingNpc=()=>null;
   Game.UI.startLoops();return {points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence};
  });
  let event=null;
  for(let i=0;i<300&&!event;i++){
   await p.clock.runFor(1000);
   event=await p.evaluate(()=>{const S=Game.__S,e=S.events.find(e=>e.canonicalNpcRound===true&&e.state==="open"&&!e.closed&&!e.crowd?.decided&&e.aId!==e.bId&&S.players[e.aId]?.npc===true&&S.players[e.bId]?.npc===true&&S.players[e.aId]?.role==="crowd"&&S.players[e.bId]?.role==="crowd");return e&&{id:e.id,a:e.aId,b:e.bId};});
  }
  assert.ok(event,"ordinary native timer did not produce an undecided NPC-NPC event");
  await p.clock.runFor(100);
  await p.evaluate(()=>Game.UI.stopLoops());
  const card=p.locator('#eventsBody [data-event-id="'+event.id+'"]');
  await card.waitFor({state:"attached"});
  assert.equal(await p.locator("#mobileTabEvents").getAttribute("aria-selected"),"false");
  assert.equal(await p.locator("#eventsBlock").getAttribute("aria-hidden"),"true");
  assert.equal(await card.isVisible(),false);
  // The existing behavior prepares a guide after the actual public reveal,
  // even if the event-card panel itself is still hidden. Observe both surfaces.
  const publicRows=await p.evaluate(id=>Game.__S.chat.filter(m=>m.battleId===id&&m.sourceTag==="npc_canonical_exchange").map(m=>m.id),event.id);
  assert.equal(publicRows.length,4);
  const chatPresence=await p.evaluate(ids=>ids.map(id=>{const el=[...document.querySelectorAll("#chatLog [data-msg-id]")].find(x=>x.dataset.msgId===id),r=el?.getBoundingClientRect(),log=document.getElementById("chatLog")?.getBoundingClientRect();return {present:!!el,onscreen:!!(r&&log&&r.width&&Math.min(r.bottom,log.bottom,innerHeight)>Math.max(r.top,log.top,0))};}),publicRows);
  assert.ok(chatPresence.some(x=>x.present));
  console.log(tree+" VIEWER_PUBLIC_CHAT_OBSERVATION "+JSON.stringify(chatPresence));
  assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdViewer"),scope),"1");
  assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdParticipant"),scope),null);
  const unchanged=await p.evaluate(id=>{const S=Game.__S,e=S.events.find(x=>x.id===id);return {voted:Object.hasOwn(e.crowd.voters||{},S.me.id),stats:{points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence}};},event.id);
  assert.equal(unchanged.voted,false);assert.deepEqual(unchanged.stats,before);
  await p.locator("#mobileTabEvents").tap();await card.waitFor({state:"visible"});
  await p.locator("#mobileTabDm").tap();
  const guide=p.locator("#miniObGuideEmptyButton"),msg=p.locator("#miniObGuideEmptyMessage");
  await guide.waitFor({state:"visible"});await guide.tap();await msg.waitFor({state:"visible"});
  assert.ok((await msg.innerText()).includes("воздержаться"));
  assert.equal(await guide.count(),1);
  await p.evaluate(()=>Game.UI.renderAll());assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdViewer"),scope),"1");
  // Finish via the existing timer without any player vote; save the settled
  // normal world so reload proves the separate guide receipt remains.
  await p.evaluate(()=>{const S=Game.__S;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;Game.UI.startLoops();});
  for(let i=0;i<75;i++){
   if(await p.evaluate(id=>Game.__S.events.find(x=>x.id===id)?.canonicalNpcStage==="complete",event.id))break;
   await p.clock.runFor(1000);
  }
  const finalState=await p.evaluate(id=>{
   const S=Game.__S,e=S.events.find(x=>x.id===id);
   return {id:e?.id,stage:e?.canonicalNpcStage,state:e?.state,outcome:e?.canonicalLocalTerminal?.recognizedOutcome,
    voted:Object.hasOwn(e?.crowd?.voters||{},S.me.id),stats:{points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence}};
  },event.id);
  assert.equal(finalState.id,event.id);assert.equal(finalState.stage,"complete");assert.equal(finalState.state,"resolved");
  assert.ok(["A_WIN","B_WIN","DRAW"].includes(finalState.outcome));assert.equal(finalState.voted,false);assert.deepEqual(finalState.stats,before);
  await p.evaluate(()=>{Game.UI.stopLoops();Math.random=window.viewerFixture.random;Game.NPC.randomForChat=window.viewerFixture.chat;Game.NPC.pickReactingNpc=window.viewerFixture.dm;});
  assert.equal(await p.evaluate(()=>Game.OrdinaryWorld.captureConfirmed().kind),"saved");
  const saved=await p.evaluate(id=>{
    const S=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name))).checkpoint.state,e=S.events.find(x=>x.id===id);
    return {id:e?.id,stage:e?.canonicalNpcStage,state:e?.state,outcome:e?.canonicalLocalTerminal?.recognizedOutcome,
     voted:Object.hasOwn(e?.crowd?.voters||{},S.me.id),stats:{points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence}};
  },event.id);
  assert.deepEqual(saved,finalState);
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true);
  await p.evaluate(()=>Game.UI.stopLoops());
  assert.equal(await p.evaluate(()=>Game.OrdinaryWorld.miniGuideScope()),scope);
  assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdViewer"),scope),"1");
  const restored=await p.evaluate(id=>{
   const S=Game.__S,e=S.events.find(x=>x.id===id);
   return {id:e?.id,stage:e?.canonicalNpcStage,state:e?.state,outcome:e?.canonicalLocalTerminal?.recognizedOutcome,
    voted:Object.hasOwn(e?.crowd?.voters||{},S.me.id),stats:{points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence}};
  },event.id);
  assert.deepEqual(restored,finalState);
  if(await p.locator("#mobileTabDm").getAttribute("aria-selected")!=="true")await p.locator("#mobileTabDm").tap();
  await guide.waitFor({state:"visible"});assert.equal(await guide.count(),1);
  if(!await msg.isVisible())await guide.tap();await msg.waitFor({state:"visible"});
  assert.ok((await msg.innerText()).includes("воздержаться"));
  assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_REAL_VIEWER_EVENT_PASS");
 }finally{await ctx.close();}
}
async function actualDirectMoney(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  assert.equal(await p.locator("#miniObNotice").count(),0);
  const first=await p.evaluate(()=>{
   Game.UI.stopLoops();const S=Game.__S,id="npc_sad",before=S.me.points;
   const res=Game.Conflict.startWith(id,{inlineDraftExchange:true});if(!res.ok)throw Error(JSON.stringify(res));
   const b=res.battle;
   Game.UI.pushChat({id:"fixture-direct-money-anchor",name:S.players[id].name,text:"Вымышленная реплика",speakerId:id,sourceTag:"npc"});
   b.localChatAnchor={messageId:"fixture-direct-money-anchor",targetId:id};
   const ranks={me:Game.Data.allowedColorsByInfluence(S.me.influence,S.me.role)?.[0],npc:Game.Data.allowedColorsByInfluence(S.players[id].influence,S.players[id].role)?.[0]};
   if(ranks.me!=="y"||ranks.npc!=="y"||!b.localDraftNpcMoves)throw Error("ordinary first-dispute fixture unavailable");
   let chosen;for(let a=0;a<3;a++)for(let d=0;d<3;d++){
    const turn=Game.LocalDraftDuel.reveal(a,d,false,undefined,ranks,b.localDraftNpcMoves);
    if(turn?.verdict==="win"||(!chosen&&turn?.verdict==="lose"))chosen={a,d,result:turn.verdict};
   }
   if(!chosen)throw Error("direct decisive outcome unavailable");
   if(Game.OrdinaryWorld.miniSavedFirstBattleMoney()!==null)throw Error("premature money receipt");
   const settled=Game.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d);
   if(!settled.ok||b.result!==chosen.result)throw Error("direct settlement failed");
   return {id:b.id,before,after:S.me.points,result:b.result};
  });
  const notice=p.locator("#miniObNoticeText");await notice.waitFor({state:"visible"});
  const text=await notice.innerText();
  assert.ok(text.includes("За вызов списано: 1 Ⓔ."));
  assert.ok(text.includes(first.result==="win"?"За победу получено: 2 Ⓔ.":"За поражение списано: 2 Ⓔ."));
  assert.equal(first.after-first.before,first.result==="win"?1:-3);
  const beforeReload=await p.evaluate(()=>({proof:Game.OrdinaryWorld.miniSavedLessons().firstBattleProof,money:Game.OrdinaryWorld.miniSavedFirstBattleMoney()}));
  assert.equal(beforeReload.proof.battleId,first.id);assert.deepEqual(beforeReload.money,{entry:1,resultAmount:2});
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true);await p.evaluate(()=>Game.UI.stopLoops());
  await notice.waitFor({state:"visible"});assert.equal(await notice.innerText(),text);
  assert.deepEqual(await p.evaluate(()=>({proof:Game.OrdinaryWorld.miniSavedLessons().firstBattleProof,money:Game.OrdinaryWorld.miniSavedFirstBattleMoney()})),beforeReload);
  await p.locator("#miniObNotice button").tap();assert.equal(await p.locator("#miniObNotice").count(),0);
  await p.evaluate(()=>Game.MiniOnboarding.renderSavedLessons());assert.equal(await p.locator("#miniObNotice").count(),0);
  assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_DIRECT_MONEY_RECEIPT_PASS");
 }finally{await ctx.close();}
}
async function actualCrowdMoney(browser,origin,tree){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.clock.install();await completeLight(p,origin+"/AsyncScene/?play=local");
  const bid=await p.evaluate(()=>{
   Game.UI.stopLoops();const S=Game.__S,id="npc_sad";
   const res=Game.Conflict.startWith(id,{inlineDraftExchange:true});if(!res.ok)throw Error(JSON.stringify(res));
   const b=res.battle;
   Game.UI.pushChat({id:"fixture-crowd-money-anchor",name:S.players[id].name,text:"Вымышленная реплика",speakerId:id,sourceTag:"npc"});
   b.localChatAnchor={messageId:"fixture-crowd-money-anchor",targetId:id};
   const ranks={me:Game.Data.allowedColorsByInfluence(S.me.influence,S.me.role)?.[0],npc:Game.Data.allowedColorsByInfluence(S.players[id].influence,S.players[id].role)?.[0]};
   if(ranks.me!=="y"||ranks.npc!=="y"||!b.localDraftNpcMoves)throw Error("ordinary crowd fixture unavailable");
   let chosen;for(let a=0;a<3;a++)for(let d=0;d<3;d++){const t=Game.LocalDraftDuel.reveal(a,d,false,undefined,ranks,b.localDraftNpcMoves);if(t?.verdict==="draw")chosen={a,d};}
   if(!chosen)throw Error("draw unavailable");
   let seed=29427;window.crowdMoneyRandom=Math.random;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
   const settled=Game.Conflict.commitLocalDraftExchange(b.id,chosen.a,chosen.d);
   if(!settled.ok||b.status!=="crowd")throw Error("crowd unavailable");
   if(Game.OrdinaryWorld.miniSavedFirstBattleCrowdMoney()!==null)throw Error("premature crowd receipt");
   return b.id;
  });
  for(let i=0;i<70;i++){await p.clock.runFor(1000);if(await p.evaluate(id=>Game.__S.battles.find(x=>x.id===id)?.finished,bid))break;}
  const got=await p.evaluate(id=>{
   Math.random=window.crowdMoneyRandom;
   const b=Game.__S.battles.find(x=>x.id===id),rows=Game.__D.moneyLogByBattle[id]||[];
   const owned=rows.filter(x=>x.battleId===id&&(x.sourceId==="me"||x.targetId==="me")&&x.currency!=="rep");
   return {finished:b?.finished,votes:b?.crowd?.votesA+b?.crowd?.votesB,result:b?.result,receipt:Game.OrdinaryWorld.miniSavedFirstBattleCrowdMoney(),
    entry:owned.find(x=>x.reason==="battle_entry")?.amount,resultAmount:owned.find(x=>x.reason==="battle_win_take")?.amount,
    penaltyAmount:owned.find(x=>x.reason==="crowd_vote_loser_penalty")?.amount,remainderAmount:owned.find(x=>x.reason.startsWith("crowd_vote_remainder"))?.amount??null,
    direct:Game.OrdinaryWorld.miniSavedFirstBattleMoney()};
  },bid);
  assert.equal(got.finished,true);assert.equal(got.votes,7);assert.equal(got.direct,null);
  assert.deepEqual(got.receipt,{entry:got.entry,resultAmount:got.resultAmount,penaltyAmount:got.penaltyAmount,remainderAmount:got.remainderAmount});
  assert.ok(got.receipt);
  const notice=p.locator("#miniObNoticeText");await notice.waitFor({state:"visible"});
  const text=await notice.innerText();
  assert.ok(text.includes("За вызов списано: "+got.entry+" Ⓔ."));
  assert.ok(text.includes(got.result==="win"?"За победу получено: "+got.resultAmount+" Ⓔ.":"За поражение списано: "+got.resultAmount+" Ⓔ."));
  assert.ok(text.includes(got.result==="win"?"Штраф проигравшего получен: "+got.penaltyAmount+" Ⓔ.":"Штраф по решению толпы списан: "+got.penaltyAmount+" Ⓔ."));
  if(got.remainderAmount!==null)assert.ok(text.includes("Из остатка голосов получено: "+got.remainderAmount+" Ⓔ."));
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true);await p.evaluate(()=>Game.UI.stopLoops());
  await notice.waitFor({state:"visible"});assert.equal(await notice.innerText(),text);
  assert.deepEqual(await p.evaluate(()=>Game.OrdinaryWorld.miniSavedFirstBattleCrowdMoney()),got.receipt);
  assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_CROWD_MONEY_RECEIPT_PASS");
 }finally{await ctx.close();}
}
async function run(browser,tree){
 const server=serve(tree);await new Promise((ok,err)=>{server.once("error",err);server.listen(0,"127.0.0.1",ok);});
 const origin="http://127.0.0.1:"+server.address().port;
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const p=await ctx.newPage();const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.clock.install(); // install before any product scheduler is started
  await completeLight(p,origin+"/AsyncScene/?play=local");
  assert.equal(await p.locator("#miniObNotice").count(),0);
  // Isolate an actual ordinary ambient scheduler tick from unrelated NPC
  // rounds, using the same controlled speaker/cooldown seam as existing browser fixtures.
  const eligible=await p.evaluate(()=>{
   const S=Game.__S,id="npc_sad";Game.UI.stopLoops();Game.UI.closeDM();
   S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
   window.miniFixtureAmbientPick=Game.NPC.randomForChat;
   Game.NPC.randomForChat=()=>S.players[id];Game.UI.startLoops();
   return Game.UI.canStartOrdinaryNpcChatChallenge?.(id)===true;
  });
  assert.equal(eligible,true,"real Sad NPC not eligible after actual light onboarding");
  let cue=null;
  for(let i=0;i<60&&!cue;i++){await p.clock.runFor(1000);cue=await p.evaluate(()=>{
   const S=Game.__S;
   // The empty private surface and first dispute must actually be empty.
   if(Object.entries(S.dm.logs||{}).some(([id,rows])=>S.players[id]?.npc===true&&S.players[id].role==="crowd"&&rows?.some(row=>row.isSystem!==true))||S.events.some(e=>e.state!=="resolved"&&!e.closed)||S.battles.some(b=>!b.finished))return null;
   for(const el of document.querySelectorAll("#chatLog .bubble[data-msg-id][data-speaker-id]")){
    const id=el.dataset.speakerId,npc=S.players[id],m=S.chat.find(x=>String(x.id)===el.dataset.msgId&&String(x.speakerId)===id);
    if(!m||m.eventId||m.battleId||m.action!=null||m.sourceTag==="local_draft_invite"||id===Game.LightOnboardingState.ID)continue;
    if(m.sourceTag&&m.sourceTag!=="ambient_npc_chat"&&m.sourceTag!=="player_reaction")continue;
    const r=el.getBoundingClientRect();if(npc?.npc===true&&npc.role==="crowd"&&Game.UI.canStartOrdinaryNpcChatChallenge?.(id)&&r.width&&r.height)return{id,messageId:el.dataset.msgId};
   }return null;
  });}
  if(!cue){
   const diagnostic=await p.evaluate(()=>{const S=Game.__S;return {eligible:Game.UI.canStartOrdinaryNpcChatChallenge?.("npc_sad"),
    started:S.flags?.started,sceneClosed:S.progress.lightOnboarding?.sceneClosed,
    recent:S.chat.slice(-10).map(m=>({speakerId:m.speakerId,sourceTag:m.sourceTag,action:m.action})),
    bubbles:[...document.querySelectorAll("#chatLog .bubble[data-msg-id][data-speaker-id]")].slice(-8).map(el=>({id:el.dataset.speakerId,visible:!!el.getClientRects().length})),
    pendingEvents:S.events.filter(e=>e.state!=="resolved"&&!e.closed).map(e=>({state:e.state,kind:e.kind})),
    pendingBattles:S.battles.filter(b=>!b.finished).map(b=>({status:b.status,mode:b.localDraftMode})),
    ordinaryDmPeers:Object.keys(S.dm.logs||{}).filter(id=>S.players[id]?.npc===true&&S.dm.logs[id].some(row=>row.isSystem!==true))};});
   console.log("MINI_OB_CUE_DIAGNOSTIC "+JSON.stringify(diagnostic));
  }
  assert.ok(cue,"real ordinary cue missing");
  await p.evaluate(()=>{Game.NPC.randomForChat=window.miniFixtureAmbientPick;delete window.miniFixtureAmbientPick;});
  const selector=await p.evaluate(({id,messageId})=>"#chatLog .bubble[data-speaker-id="+CSS.escape(id)+"][data-msg-id="+CSS.escape(messageId)+"]",cue);
  await p.locator(selector).first().tap();const confirm=p.locator('[data-chat-challenge-action="confirm"]');await confirm.waitFor({state:"visible"});
  const visibleName=await p.evaluate(({id,messageId})=>Game.__S.chat.find(x=>String(x.id)===messageId&&String(x.speakerId)===id).name,cue);
  const ordinaryNames={"Слабак":"Слабака","Грустный":"Грустного","Мемолог":"Мемолога","Рин":"Рин","Троль":"Троля","Горячий":"Горячего","Юна":"Юну","Королева":"Королеву","Ветеран":"Ветерана"};
  const expected=(ordinaryNames[visibleName]||"«"+visibleName+"»")+" на спор!";
  const menu=p.locator(".chatChallengeMenu");
  assert.equal(await confirm.innerText(),"Вызвать");
  assert.deepEqual(await confirm.evaluate(node=>[node.nextElementSibling.tagName,node.nextElementSibling.textContent]),["SPAN",expected]);
  assert.deepEqual(await menu.locator(".chatChallengeActions button").allTextContents(),["Личка","×"]);
  const layout=await menu.evaluate(node=>{
   const bounds=node.getBoundingClientRect(),caption=node.querySelector(".chatChallengePhrase span");
   return {controls:[...node.querySelectorAll("button")].map(b=>{const r=b.getBoundingClientRect();return {width:r.width,height:r.height,inBounds:r.left>=bounds.left-1&&r.right<=bounds.right+1};}),
    captionFits:caption.scrollWidth<=caption.clientWidth+1,captionWrap:getComputedStyle(caption).overflowWrap};
  });
  assert.equal(layout.controls.length,3);assert.ok(layout.controls.every(x=>x.width>=44&&x.height>=44&&x.inBounds),JSON.stringify(layout));
  assert.equal(layout.captionFits,true);assert.equal(layout.captionWrap,"anywhere");
  console.log(tree+" ORDINARY_CHALLENGE_CAPTION_BROWSER_PASS");
  // Control fictional move selection only; actual render, resolver, economy, timer,
  // vote and save remain real. Authored text intentionally opens existing crowd.
  await p.evaluate(({id})=>{const S=Game.__S;Game.UI.stopLoops();S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;
   S.players[id].influence=S.me.influence;const old=Game.Data.pick,q=[0,1];window.fixturePick=old;
   Game.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():old(arr);
  },cue);
  await confirm.tap();
  const bid=await (await p.waitForFunction(({id,messageId})=>Game.__S.battles.find(x=>x.localDraftMode==="two-role-v1"&&!x.fromThem&&x.opponentId===id&&x.localChatAnchor?.messageId===messageId)?.id||false,cue)).jsonValue();
  await p.evaluate(()=>{Game.Data.pick=window.fixturePick;});
  const host=p.locator(await p.evaluate(id=>"#chatLog .inlineNpcChatDuel[data-inline-npc-duel="+CSS.escape(id)+"]",bid));await host.waitFor({state:"visible"});
  const card=host.locator(".localDraftCard"),groups=card.locator(".isPick .localDraftChoices");
  const authoredCue=card.locator(".localDraftAuthoredCue");
  assert.equal(await authoredCue.isVisible(),false);
  await groups.nth(0).locator("button").first().tap();
  await authoredCue.waitFor({state:"visible"});
  assert.equal(await authoredCue.locator("p").innerText(),"Выбранную реплику можно отредактировать. Это необязательно.");
  const geometry=await authoredCue.evaluate(el=>{
   const a=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect(),b=el.querySelector("button").getBoundingClientRect();
   return {cue:a.width,turns:p.width,buttonW:b.width,buttonH:b.height,scroll:el.scrollWidth,client:el.clientWidth};
  });
  assert.ok(geometry.cue>=geometry.turns*0.9,"cue must span the 12-column turns grid");
  assert.ok(geometry.buttonW>=44&&geometry.buttonH>=44);
  assert.ok(geometry.scroll<=geometry.client+1,"cue must not overflow its own width");
  assert.equal(await card.locator("textarea").count(),0);
  assert.equal(await p.evaluate(()=>Game.__S.progress.miniOnboarding?.learned?.authored),undefined);
  const ordinaryTemplate=await card.locator(".localDraftPreview").first().innerText();
  await authoredCue.getByRole("button",{name:"Скрыть подсказку о редактировании реплики",exact:true}).tap();
  assert.equal(await card.locator(".localDraftPreview").first().innerText(),ordinaryTemplate);
  assert.equal(await authoredCue.count(),0);
  assert.equal(await p.evaluate(()=>Game.__S.progress.miniOnboarding?.learned?.authored),undefined);
  await groups.nth(1).locator("button").first().tap();
  assert.equal(await p.locator("#miniObNotice").count(),0);assert.equal(await p.locator("#miniObGuideButton").count(),0);
  await card.locator(".localDraftPreview").first().tap();await card.locator("textarea").fill("Мой вымышленный довод.");await card.locator("textarea").press("Enter");
  await card.getByRole("button",{name:"Раскрыть бой",exact:true}).tap();
  await p.waitForFunction(id=>Game.__S.battles.find(x=>x.id===id)?.status==="crowd",bid);
  const before=await p.evaluate(()=>({world:localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name)),dm:JSON.stringify(Game.__S.dm.logs),money:JSON.stringify(Game.__D.moneyLog)}));
  // Existing mobile empty DM screen displays the guide without adding a contact.
  await p.locator("#mobileTabDm").tap();
  const guide=p.locator("#miniObGuideEmptyButton");await guide.waitFor({state:"visible"});
  await guide.tap();const message=p.locator("#miniObGuideEmptyMessage");await message.waitFor({state:"visible"});
  assert.ok((await message.innerText()).includes("Ты участник"));
  assert.equal(await p.evaluate(()=>JSON.stringify(Game.__S.dm.logs)),before.dm);
  assert.equal(await p.evaluate(()=>JSON.stringify(Game.__D.moneyLog)),before.money);
  assert.equal(await p.evaluate(()=>localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name))),before.world);
  // Open a real ordinary peer and verify guide also exists inline in full private UI.
  await p.evaluate(id=>Game.UI.openDM(id),cue.id);const full=p.locator("#miniObGuideButton");
  await full.waitFor({state:"visible"});await full.tap();assert.ok((await p.locator("#miniObGuideMessage").innerText()).includes("Ты участник"));
  await p.evaluate(()=>Game.UI.closeDM());
  // Close the independent fullscreen mobile panel via its real tab.
  if(await p.locator("#mobileTabDm").getAttribute("aria-selected")==="true")await p.locator("#mobileTabDm").tap();
  await p.locator("#chatHeader").waitFor({state:"visible"});
  // Normal native timer settles the actual authored crowd; no manual outcome.
  for(let i=0;i<70;i++){await p.clock.runFor(1000);if(await p.evaluate(id=>Game.__S.battles.find(x=>x.id===id)?.finished,bid))break;}
  assert.equal(await p.evaluate(id=>Game.__S.battles.find(x=>x.id===id)?.finished,bid),true);
  await p.waitForFunction(()=>Game.__S.progress.miniOnboarding?.learned.firstBattle!=null);
  const key=await p.evaluate(()=>Game.OrdinaryWorld.miniGuideScope());assert.ok(key);
  assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdParticipant"),key),"1");
  // Require the actual native saved checkpoint, not only live JS state.
  const saved=await p.evaluate(id=>{
   const w=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name))),s=w?.checkpoint?.state;
   const b=s?.battles?.find(x=>x.id===id);return {battle:b&&{id:b.id,result:b.result,finished:b.finished,resolved:b.resolved},lesson:s?.progress?.miniOnboarding};
  },bid);
  assert.equal(saved.battle?.finished,true);assert.equal(saved.battle?.resolved,true);
  assert.equal(saved.lesson?.learned?.firstBattle,saved.battle.result);
  assert.equal(saved.lesson?.learned?.authored,true);
  const notice=p.locator("#miniObNoticeText");
  await notice.waitFor({state:"visible"});const beforeNotice=await notice.innerText();assert.ok(beforeNotice.includes("самостоятельный спор")||beforeNotice.includes("ничьей"));
  // Readback after normal reload: one receipt, same battle and actual visible lessons.
  await p.reload({waitUntil:"domcontentloaded"});await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true);
  await p.evaluate(()=>Game.UI.stopLoops());
  assert.equal(await p.evaluate(k=>localStorage.getItem(k+":crowdParticipant"),key),"1");
  assert.equal(await p.evaluate(()=>Game.__S.dm.logs[Game.LightOnboardingState.ID]?.length||0),0);
  assert.deepEqual(await p.evaluate(id=>{
   const b=Game.__S.battles.find(x=>x.id===id);
   return {battle:b&&{id:b.id,result:b.result,finished:b.finished,resolved:b.resolved},lesson:Game.OrdinaryWorld.miniSavedLessons()};
  },bid),saved);
  await notice.waitFor({state:"visible"});assert.equal(await notice.innerText(),beforeNotice);
  await p.locator("#mobileTabDm").tap();
  await guide.waitFor({state:"visible"});await guide.tap();
  await message.waitFor({state:"visible"});assert.ok((await message.innerText()).includes("Ты участник"));
  assert.deepEqual(errors,[]);
  console.log(tree+" MINI_OB_BROWSER_GUIDE_AND_FIRST_BATTLE_PASS");
  console.log(tree+" MINI_OB_BROWSER_AUTHORED_CUE_PASS");
  await incomingVisibility(browser,origin,tree);
  await memoStickerVisibility(browser,origin,tree);
  await memoPrivateStickerVisibility(browser,origin,tree);
  await memoPrivateDesktopOverlay(browser,origin,tree);
  await actualViewerEvent(browser,origin,tree);
  await actualDirectMoney(browser,origin,tree);
  await actualCrowdMoney(browser,origin,tree);
 }finally{await ctx.close();await new Promise(r=>server.close(r));}
}
(async()=>{const engine=process.env.BROWSER_ENGINE||"chromium";const browser=engine==="webkit"?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROMIUM});try{for(const tree of ["docs","AsyncScene/Web"])await run(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
