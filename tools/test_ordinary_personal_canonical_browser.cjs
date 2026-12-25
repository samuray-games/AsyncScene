"use strict";
// Ordinary personal full-page loopback play with fictional choices.
// The game's actual scheduler, shared lifecycle, event crowd, wallet and DOM are not replaced.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function'&&typeof window.TacticalCombatLifecycleV1?.createLifecycle==='function'&&typeof Game?.Events?.tick==='function',null,{timeout:15000});const already=await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true);if(!already){const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();}await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});}

// #630 expands the selected lower panel full-screen, hiding the chat header.
// Use the visible existing trophy button in the DM header when available;
// otherwise collapse the selected panel by its actual tab and use the chat.
async function showPublicChat(page){
 if(await page.locator("#app").getAttribute("data-mobile-panel-focus")!==null){
  const selected=page.locator('#mobilePanelTabs [aria-expanded="true"]');
  await selected.waitFor({state:"visible",timeout:10000});assert.equal(await selected.count(),1);
  await selected.click();
 }
 await page.locator("#chatLog").waitFor({state:"visible",timeout:10000});
}
async function openVisibleTrophyInbox(page,expectOne=false){
 const dm=page.locator("#ordinaryTrophyDmBtn"),chat=page.locator("#ordinaryTrophyInboxBtn");
 let button=dm;
 if(!await button.isVisible()){await showPublicChat(page);button=chat;}
 await button.waitFor({state:"visible",timeout:10000});
 if(expectOne)assert.ok((await button.innerText()).includes("1"));
 await button.click();
 await page.locator("#dmBlock").waitFor({state:"visible",timeout:10000});
}
// One sticker in each existing channel, on the same completed-battle profile.
// Catalogue/retry and all twelve assets have their own existing acceptance.
async function sendIntegratedSticker(page,channel,title){
 const button=page.locator(channel==="chat"?"#ordinaryChatStickerBtn":"#ordinaryDmStickerBtn");
 await button.waitFor({state:"visible",timeout:10000});await button.click();
 const dialog=page.locator("#ordinaryStickerDialog"),cards=dialog.locator(".card");
 await dialog.waitFor({state:"visible",timeout:10000});
 await cards.first().waitFor({state:"visible",timeout:10000});
 const card=cards.filter({has:page.locator(".name",{hasText:title})});
 assert.equal(await card.count(),1);await card.getByRole("button",{name:"Отправить",exact:true}).click();
 await dialog.waitFor({state:"hidden",timeout:5000});
}
async function integratedStickerImage(page,selector){
 await page.waitForFunction(selector=>{
  const imgs=document.querySelectorAll(selector);if(imgs.length!==1)return false;
  const img=imgs[0],r=img.getBoundingClientRect(),style=getComputedStyle(img);
  return img.isConnected&&img.complete&&img.naturalWidth===512&&img.naturalHeight===512&&r.width>0&&r.height>0&&style.visibility!=="hidden"&&style.display!=="none";
 },selector,{timeout:10000});
}
const integratedStats=page=>page.evaluate(()=>{const S=Game.__S;
 return {points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence,total:Game._ConflictEconomy.sumPointsSnapshot().total,battles:S.battles.length,events:S.events.length,reward:S.points.lastChatRewardAt||0,lastPlayerMessageAt:S.lastPlayerMessageAt??null,ledger:JSON.stringify(Game.__D.moneyLog)};
});
// The gameplay cooldown/reward timestamps are not part of the cross-reload
// accounting comparison. Native world storage retains the settled event/battle
// arrays and native recent journal rows; compare those, not visible card counts.
const persistedStats=({reward,lastPlayerMessageAt,...persistent})=>persistent;
async function runCase(browser,tree,mode){
 let beforeDirectReload=null;
 const server=serve(tree);await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const origin="http://127.0.0.1:"+server.address().port,context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
 await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 try{
  const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.text().startsWith("PERSONAL_PAGEHIDE"))console.log(tree+" "+mode+" "+m.text());});await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
  // Use a real visible ambient bubble and its ordinary challenge confirmation.
  let cue=null;for(let i=0;i<60&&!cue;i++){await page.clock.runFor(1000);cue=await page.evaluate(()=>{
    const S=Game.__S;for(const el of document.querySelectorAll("#chatLog .bubble[data-msg-id][data-speaker-id]")){
     const id=el.dataset.speakerId,p=S.players[id],m=S.chat.find(row=>String(row.id)===el.dataset.msgId&&String(row.speakerId)===id);
     if(!m||m.eventId||m.battleId||m.action!=null||m.sourceTag==="local_draft_invite")continue;
     if(m.sourceTag&&m.sourceTag!=="ambient_npc_chat"&&m.sourceTag!=="player_reaction")continue;
     const r=el.getBoundingClientRect();
     if(p?.npc===true&&p.role==="crowd"&&Game.UI.canStartOrdinaryNpcChatChallenge?.(id)&&r.width&&r.height)return {id,messageId:el.dataset.msgId};
    }return null;
  });}
  assert.ok(cue,"ordinary visible NPC cue missing");
  const npcChoices=mode==="draw"?[1,0]:[0,1];
  const selector=await page.evaluate(({id,messageId})=>"#chatLog .bubble[data-speaker-id="+CSS.escape(id)+"][data-msg-id="+CSS.escape(messageId)+"]",cue);
  await page.locator(selector).first().click();
  const confirm=page.locator('[data-chat-challenge-action="confirm"]');await confirm.waitFor({state:"visible",timeout:5000});
  // Control ONLY the fictional NPC selection and rank, not calculations, UI, or settlement.
  await page.evaluate(({cue,npcChoices})=>{
   const S=Game.__S,p=S.players[cue.id];
   // Isolate the personal scenario from unrelated ambient battles/events.
   // The personal crowd's own native timer is separate from world scheduling.
   Game.UI.stopLoops();
   p.influence=S.me.influence;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;
   const original=Game.Data.pick,q=npcChoices.slice();window.__personalFixture={original,q,count:0};
   Game.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&q.length?(window.__personalFixture.count++,q.shift()):original(arr);
  },{cue,npcChoices});
  await confirm.click();
  const handle=await page.waitForFunction(({id,messageId})=>{const b=Game.__S.battles.find(x=>x.localDraftMode==="two-role-v1"&&!x.fromThem&&x.opponentId===id&&x.localChatAnchor?.messageId===messageId);return b?.id||false;},cue,{timeout:10000});
  const id=await handle.jsonValue();
  const initial=await page.evaluate(id=>{const b=Game.__S.battles.find(x=>x.id===id),f=window.__personalFixture;Game.Data.pick=f.original;return {moves:b.localDraftNpcMoves,count:f.count,rank:Game.Data.allowedColorsByInfluence(Game.__S.me.influence,Game.__S.me.role)[0],npcRank:Game.Data.allowedColorsByInfluence(Game.__S.players[b.opponentId].influence,Game.__S.players[b.opponentId].role)[0]};},id);
  assert.deepEqual(initial.moves,{attack:npcChoices[0],defense:npcChoices[1]});assert.equal(initial.count,2);assert.equal(initial.rank,initial.npcRank);
  const host=page.locator(await page.evaluate(id=>"#chatLog .inlineNpcChatDuel[data-inline-npc-duel="+CSS.escape(id)+"]",id));await host.waitFor({state:"visible",timeout:10000});
  const card=host.locator(".localDraftCard"),groups=card.locator(".isPick .localDraftChoices");
  await groups.nth(0).locator("button").first().click();await groups.nth(1).locator("button").first().click();
  if(mode==="authored"){
   await card.locator(".localDraftPreview").first().click();await card.locator("textarea").fill("Моя отдельная вымышленная реплика.");await card.locator("textarea").press("Enter");
  }
  await card.getByRole("button",{name:"Раскрыть бой",exact:true}).click();await host.locator(".localDraftResult").waitFor({state:"visible",timeout:10000});
  const mechanical=await page.evaluate(id=>{const b=Game.__S.battles.find(x=>x.id===id),x=b.localDraftExchange;return {verdict:x.verdict,version:x.rulesVersion,attack:x.npcAttack,defense:x.npcDefense,authored:x.authoredText,status:b.status,finished:b.finished};},id);
  assert.equal(mechanical.version,"tactical_v1");assert.equal(mechanical.attack,npcChoices[0]);assert.equal(mechanical.defense,npcChoices[1]);assert.equal(mechanical.verdict,mode==="draw"?"draw":"win");assert.equal(mechanical.authored,mode==="authored");
  if(mode!=="direct"){
   assert.equal(mechanical.status,"crowd");assert.equal(mechanical.finished,false);
   for(let i=0;i<65;i++){await page.clock.runFor(1000);if(await page.evaluate(id=>Game.__S.battles.find(x=>x.id===id)?.finished,id))break;}
  }
  const result=await page.evaluate(id=>{const b=Game.__S.battles.find(x=>x.id===id),x=b.localDraftExchange;return {finished:b.finished,resolved:b.resolved,result:b.result,sequence:x.sequence,verdict:x.verdict,votes:Object.keys(b.crowd?.voters||{}).length,version:x.rulesVersion,mePoints:Game.__S.me.points,npcPoints:Game.__S.players[b.opponentId].points};},id);
  assert.equal(result.finished,true);assert.equal(result.resolved,true);if(mode==="direct")assert.equal(result.result,"win");else assert.ok(result.votes<=7);
  assert.equal(await host.locator(".localDraftResult").count(),1);assert.deepEqual(await host.locator(".localDraftTurns .localDraftBubble p").allInnerTexts(),result.sequence.map(x=>x[2]));
  const history=await page.evaluate(id=>Game.OrdinaryHistory.forState(Game.__S).read().rows.find(x=>x.id===id),id);
  assert.equal(history.result,result.result);assert.deepEqual(history.lines,result.sequence);
  console.log(tree+" PERSONAL_"+mode.toUpperCase()+"_CANONICAL_VISIBLE");
  // Normal reload of the existing world checkpoint. Both permitted paths must
  // preserve the exact historical spoken lines and outcome without duplicates.
  const settled=await page.evaluate(()=>{const S=Game.__S;
   return {active:S.battles.filter(x=>!x.finished||!x.resolved).map(x=>x.status),events:S.events.filter(x=>x.canonicalNpcRound===true?x.canonicalNpcStage!=="complete":x.state!=="resolved").map(x=>x.state),vote:S.vote?.active===true,jailed:Object.keys(S.jailed||{}).length,victims:Object.keys(S.victimByRole||{}).length};
  });console.log(tree+" PERSONAL_SETTLED "+mode+" "+JSON.stringify(settled));
  assert.deepEqual(settled,{active:[],events:[],vote:false,jailed:0,victims:0});
  // The exact ordinary-world owner already persisted the resolved personal
  // result BEFORE pagehide, not only when the tab is reloaded.
  const immediate=await page.evaluate(id=>{
   const S=Game.__S,b=S.battles.find(x=>x.id===id),w=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name)));
   const saved=w?.checkpoint?.state?.battles?.find(x=>x.id===id);
   return {dirty:w?.dirty,result:saved?.result,lines:saved?.localDraftExchange?.sequence,me:w?.checkpoint?.state?.me?.points,npc:w?.checkpoint?.state?.players?.[b.opponentId]?.points};
  },id);
  assert.equal(immediate.dirty,true);assert.equal(immediate.result,result.result);assert.deepEqual(immediate.lines,result.sequence);assert.equal(immediate.me,result.mePoints);assert.equal(immediate.npc,result.npcPoints);
  console.log(tree+" PERSONAL_"+mode.toUpperCase()+"_TERMINAL_CHECKPOINT");
  if(mode==="direct"){
   assert.equal(await page.evaluate(id=>Game.__S.chat.filter(m=>m.trophyId===id).length,id),0);
   // Clear the fictional initial DM context, then open the system inbox.
   await page.evaluate(()=>Game.UI.closeDM());
   await openVisibleTrophyInbox(page,true);const dialog=page.locator("#dmBlock");assert.ok((await page.locator("#dmTitle").innerText()).includes("Трофеи"));assert.equal(await page.locator("#dmInputRow").isVisible(),false);
   await dialog.getByRole("button",{name:"Закрыть трофеи"}).click();assert.equal(await page.evaluate(()=>Game.__S.dm.trophyOpen===true),false);await openVisibleTrophyInbox(page);
   const incoming=await page.evaluate(id=>{const S=Game.__S,p=S.players[id];if(S.dm.activeId)throw Error("unexpected ordinary active thread");Game.__A.pushDm(id,p.name,"Проверочная личная реплика",{isSystem:false,playerId:id});Game.UI.renderDM();return {unread:S.dm.unread[id],active:S.dm.activeId,system:S.dm.trophyOpen};},cue.id);
   assert.ok(incoming.unread>0);assert.equal(incoming.active,cue.id);assert.equal(incoming.system,true);
   await dialog.getByRole("button",{name:"К переписке"}).click();assert.equal(await page.locator("#dmInputRow").isVisible(),true);assert.ok((await page.locator("#dmLog").innerText()).includes("Проверочная личная реплика"));assert.equal(await page.evaluate(id=>Game.__S.dm.unread[id],cue.id),0);
   await openVisibleTrophyInbox(page);assert.ok((await page.locator("#dmTitle").innerText()).includes("Трофеи"));
   const trophy=dialog.locator(".ordinaryTrophy[data-trophy-id]"),actualId=await trophy.getAttribute("data-trophy-id");assert.equal(actualId,id);assert.equal(await trophy.locator(".ordinaryTrophyResult").innerText(),"Победа");
   assert.deepEqual(await trophy.locator(".ordinaryTrophyQuote").allInnerTexts(),result.sequence.map(x=>x[2]));
   const img=await page.evaluate(async id=>{const T=Game.OrdinaryTrophies,b=T.png(T.get(id)),bytes=new Uint8Array(await b.arrayBuffer());return {type:b.type,size:b.size,mime:[...bytes.slice(0,8)]};},id);
   assert.equal(img.type,"image/png");assert.ok(img.size>1000);assert.deepEqual(img.mime,[137,80,78,71,13,10,26,10]);
   // Headless Chromium has no trusted OS recipient. Test its actual download
   // fallback after a real button click; never send to an external recipient.
   await page.evaluate(()=>{Object.defineProperty(navigator,"canShare",{configurable:true,value:()=>false});});
   const downloadPromise=page.waitForEvent("download");await trophy.getByRole("button",{name:"Поделиться"}).click();const download=await downloadPromise;assert.equal(download.suggestedFilename(),"polemia-trophy.png");
   const bytes=fs.readFileSync(await download.path());assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);
   assert.equal(await trophy.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);


   await trophy.getByRole("button",{name:"В чат"}).click();await page.locator("#dmLog .ordinaryTrophyExit").click();
   // The current mobile layout expands the selected lower panel full screen.
   // Return to the actual public chat by the same tab tap the player uses.
   await showPublicChat(page);
   const shared=page.locator("#chatLog .ordinaryTrophy[data-trophy-id]");await shared.waitFor({state:"visible",timeout:10000});assert.equal(await shared.getAttribute("data-trophy-id"),id);assert.equal(await shared.locator(".ordinaryTrophyResult").innerText(),"Победа");
   assert.equal(await page.evaluate(id=>Game.__S.chat.filter(m=>m.trophyId===id).length,id),1);
   console.log(tree+" PERSONAL_TROPHY_INBOX_SHARE_VISIBLE");
   const beforeStickers=await integratedStats(page);
   await sendIntegratedSticker(page,"chat","О, свои!");
   await integratedStickerImage(page,'#chatLog img[data-sticker-id="046-0001"]');
   await page.evaluate(peer=>Game.UI.openDM(peer),cue.id);
   await page.locator("#dmInputRow").waitFor({state:"visible",timeout:10000});
   assert.ok((await page.locator("#dmLog").innerText()).includes("Проверочная личная реплика"));
   await sendIntegratedSticker(page,"dm","АХАХА!");
   await integratedStickerImage(page,'#dmLog img[data-sticker-id="046-0002"]');
   const afterStickers=await integratedStats(page);
   assert.deepEqual(afterStickers,beforeStickers);
   beforeDirectReload=persistedStats(afterStickers);
   const sameCheckpoint=await page.evaluate(({id,peer})=>{
    const S=Game.__S,w=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name))),saved=w.checkpoint.state;
    const chat=S.chat.filter(m=>m.stickerId==="046-0001"),dm=S.dm.logs[peer].filter(m=>m.stickerId==="046-0002");
    return {chat:chat.length===1&&chat[0].text===""&&chat[0].sourceTag==="ordinary_sticker",
     dm:dm.length===1&&dm[0].text==="",trophy:saved.chat.filter(m=>m.trophyId===id).length,
     sameBattle:saved.battles.some(b=>b.id===id&&b.finished===true&&b.resolved===true&&b.result==="win"),
     sameChat:JSON.stringify(saved.chat.filter(m=>m.stickerId==="046-0001"))===JSON.stringify(chat),
     sameDm:JSON.stringify(saved.ordinaryDmHistory?.[peer])===JSON.stringify(S.dm.logs[peer])};
   },{id,peer:cue.id});
   assert.deepEqual(sameCheckpoint,{chat:true,dm:true,trophy:1,sameBattle:true,sameChat:true,sameDm:true});
  }

  await page.evaluate(()=>window.addEventListener("pagehide",()=>{const S=Game.__S,key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name);const w=JSON.parse(localStorage.getItem(key)||"null");console.log("PERSONAL_PAGEHIDE "+JSON.stringify({capture:Game.OrdinaryWorld.captureStatus(),dirty:w?.dirty,checkpoint:!!w?.checkpoint}));}));
  await page.reload({waitUntil:"domcontentloaded"});
  const recovery=page.locator("#ordinaryWorldRecoveryNotice");
  if(await recovery.count())throw Error("unexpected recovery after a fully settled personal battle: "+await recovery.innerText());
  try{await normal(page);}catch(e){if(await recovery.count())throw Error("unexpected settled recovery: "+await recovery.innerText());throw e;}
  if(mode==="direct")await page.evaluate(()=>Game.UI.stopLoops());
  let restored=null;
  for(let i=0;i<15&&!restored;i++){await page.clock.runFor(1000);restored=await page.evaluate(id=>{
   const b=Game.__S.battles.find(x=>x.id===id),live=[...document.querySelectorAll("#chatLog .inlineNpcChatDuel")].filter(x=>x.dataset.inlineNpcDuel===id),archived=[...document.querySelectorAll("#chatLog [data-archived-ordinary-duel]")].filter(x=>x.dataset.archivedOrdinaryDuel===id);
   if(live.length+archived.length!==1)return null;const row=Game.OrdinaryHistory.forState(Game.__S).read().rows.find(x=>x.id===id);return {row,live:live.length,archived:archived.length,version:b?.localDraftExchange?.rulesVersion,actualResult:b?.result,mePoints:Game.__S.me.points,npcPoints:b?Game.__S.players[b.opponentId]?.points:null,liveLines:live[0]?[...live[0].querySelectorAll(".localDraftTurns .localDraftBubble p")].map(x=>x.textContent):null};
  },id);}
  assert.ok(restored,"one restored card required");assert.equal(restored.row.result,result.result);assert.deepEqual(restored.row.lines,result.sequence);assert.equal(restored.version,"tactical_v1");assert.equal(restored.actualResult,result.result);assert.equal(restored.mePoints,result.mePoints);assert.equal(restored.npcPoints,result.npcPoints);if(restored.live){assert.equal(restored.version,"tactical_v1");assert.deepEqual(restored.liveLines,result.sequence.map(x=>x[2]));}
  assert.deepEqual(errors,[]);console.log(tree+" PERSONAL_"+mode.toUpperCase()+"_RELOAD_VISIBLE");
  if(mode==="direct"){
   await showPublicChat(page);
   await integratedStickerImage(page,'#chatLog img[data-sticker-id="046-0001"]');
   await openVisibleTrophyInbox(page);const dialog=page.locator("#dmBlock");const trophy=dialog.locator(".ordinaryTrophy[data-trophy-id]");
   console.log(tree+" TROPHY_RELOAD_OPEN_OBSERVED "+JSON.stringify(await page.evaluate(()=>{const S=Game.__S,b=document.getElementById("ordinaryTrophyInboxBtn"),d=document.getElementById("dmBlock"),box=document.getElementById("dmLog");return {open:S.dm.open,trophyOpen:S.dm.trophyOpen,active:!!S.dm.activeId,buttonHandler:typeof b.onclick,mainRows:Game.OrdinaryTrophies.list().length,viewRows:box.querySelectorAll(".ordinaryTrophy").length,tab:document.getElementById("blocks")?.dataset.activeTab,display:getComputedStyle(d).display,title:document.getElementById("dmTitle")?.textContent};})));
   await trophy.waitFor({state:"visible",timeout:10000});assert.equal(await trophy.getAttribute("data-trophy-id"),id);assert.deepEqual(await trophy.locator(".ordinaryTrophyQuote").allInnerTexts(),result.sequence.map(x=>x[2]));
   await trophy.getByRole("button",{name:"В чат"}).click();await page.locator("#dmLog .ordinaryTrophyExit").click();assert.equal(await page.evaluate(id=>Game.__S.chat.filter(m=>m.trophyId===id).length,id),1);
   await page.evaluate(id=>{const S=Game.__S,b=S.battles.find(x=>x.id===id);Game.UI.openDM(b.opponentId);Game.UI.selectMobilePanel?.("dm");},id);
   // Existing mobile CSS hides the ordinary DM title once peer tabs are shown.
   // Require the actual usable composer, exact peer identity and no trophy view.
   await page.locator("#dmInputRow").waitFor({state:"visible",timeout:10000});
   assert.ok(!(await page.locator("#dmTitle").textContent()).includes("Трофеи"));assert.equal(await page.evaluate(id=>{const S=Game.__S,b=S.battles.find(x=>x.id===id);return !S.dm.trophyOpen&&S.dm.open&&S.dm.activeId===b.opponentId;},id),true);console.log(tree+" PERSONAL_TROPHY_RELOAD_NO_DUPLICATE");
   await integratedStickerImage(page,'#dmLog img[data-sticker-id="046-0002"]');
   assert.ok((await page.locator("#dmLog").innerText()).includes("Проверочная личная реплика"));
   const integratedRestored=await page.evaluate(({id,peer})=>{const S=Game.__S;
    return {publicCount:S.chat.filter(m=>m.stickerId==="046-0001").length,dmCount:(S.dm.logs[peer]||[]).filter(m=>m.stickerId==="046-0002").length,trophyCount:S.chat.filter(m=>m.trophyId===id).length,history:Game.OrdinaryHistory.forState(S).read().rows.filter(r=>r.id===id).length};
   },{id,peer:cue.id});
   assert.deepEqual(integratedRestored,{publicCount:1,dmCount:1,trophyCount:1,history:1});
   assert.deepEqual(persistedStats(await integratedStats(page)),beforeDirectReload);
   console.log(tree+" ORDINARY_DISPUTE_TROPHY_STICKERS_RELOAD_PASS");
   // Isolate the exact native recent-view boundary in a real browser. Zero-valued
   // fictional journal markers exercise serialization only; no money transfer.
   const long=await page.evaluate(()=>{
    Game.UI.stopLoops();const S=Game.__S,D=Game.__D,total=Game._ConflictEconomy.sumPointsSnapshot().total;
    for(let i=0;i<205;i++)D.pushMoneyLogRow({time:Date.now(),reason:"fixture_long_view",amount:0,sourceId:"fixture",targetId:"fixture",txId:"fixture-long-"+i});
    const count=D.moneyLog.length,fixture=D.moneyLog.filter(x=>x.reason==="fixture_long_view").map(x=>x.txId),capture=Game.OrdinaryWorld.captureConfirmed();
    const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),saved=JSON.parse(localStorage.getItem(key));return {count,fixture,total,capture,stored:saved.checkpoint.economy.recent.length};
   });assert.ok(long.count>200);assert.equal(long.fixture.length,205);assert.equal(long.capture.kind,"saved");assert.equal(long.stored,long.count);
   await page.reload({waitUntil:"domcontentloaded"});await normal(page);
   const longRestored=await page.evaluate(id=>{const S=Game.__S,D=Game.__D;return {fixture:D.moneyLog.filter(x=>x.reason==="fixture_long_view").map(x=>x.txId),total:Game._ConflictEconomy.sumPointsSnapshot().total,trophy:!!Game.OrdinaryTrophies.get(id)};},id);
   assert.deepEqual(longRestored.fixture,long.fixture);assert.equal(longRestored.total,long.total);assert.equal(longRestored.trophy,true);assert.deepEqual(errors,[]);console.log(tree+" ORDINARY_WORLD_LONG_JOURNAL_RELOAD");

  }

  if(mode==="authored"){
   // Create a genuine subsequent pending battle in the disposable ordinary
   // world. An interruption must offer the last confirmed personal checkpoint.
   const next=await page.evaluate(id=>{
    const S=Game.__S,prior=S.battles.find(x=>x.id===id);Game.UI.stopLoops();
    const npc=Object.values(S.players).find(x=>x.npc===true&&x.role==="crowd"&&x.id!==prior.opponentId&&x.points>0&&Game.OrdinaryTerritory.checkPersonal(x.id,"player",true).ok&&(!S.battleCooldowns?.[x.id]||Date.now()-S.battleCooldowns[x.id]>=180000));
    if(!npc)throw Error("no new ordinary opponent");
    const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),raw=localStorage.getItem(key);
    const result=Game.Conflict.startWith(npc.id,{inlineDraftExchange:true});
    if(!result.ok||result.battle.finished)throw Error("pending challenge missing");
    window.addEventListener("pagehide",()=>console.log("PERSONAL_PENDING_PAGEHIDE "+JSON.stringify({same:localStorage.getItem(key)===raw,status:Game.OrdinaryWorld.captureStatus()})));
    return {id:result.battle.id};
   },id);
   await page.reload({waitUntil:"domcontentloaded"});
   const recover=page.getByRole("button",{name:"Восстановить последнее сохранение",exact:true});
   await recover.waitFor({state:"visible",timeout:12000});
   await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded"}),recover.click()]);
   await normal(page);
   const recovered=await page.evaluate(({id,nextId})=>{const S=Game.__S,b=S.battles.find(x=>x.id===id);return {result:b?.result,me:S.me.points,npc:b?S.players[b.opponentId]?.points:null,missing:!S.battles.some(x=>x.id===nextId)};},{id,nextId:next.id});
   assert.deepEqual(recovered,{result:result.result,me:result.mePoints,npc:result.npcPoints,missing:true});assert.deepEqual(errors,[]);
   console.log(tree+" PERSONAL_INTERRUPTED_RECOVERY_CONFIRMED");
  }
 }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});try{
 for(const tree of ["docs","AsyncScene/Web"])for(const mode of ["direct","draw","authored"])await runCase(browser,tree,mode);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
