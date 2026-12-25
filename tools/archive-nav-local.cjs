"use strict";
// Ordinary full-page loopback play, with a controlled fictional NPC-pair/choice fixture.
// The game's actual scheduler, shared lifecycle, event crowd, wallet and DOM are not replaced.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function'&&typeof window.TacticalCombatLifecycleV1?.createLifecycle==='function'&&typeof Game?.Events?.tick==='function',null,{timeout:15000});const already=await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true);if(!already){const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();}await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});}
async function controlledPairAndChoices(page,choices,color,ids=["npc_weak","npc_sad"]){await page.evaluate(({choices,color,ids})=>{
 const S=Game.__S; const a=S.players[ids[0]],b=S.players[ids[1]];if(!a||!b||!a.npc||!b.npc)throw Error('existing ordinary residents unavailable');
 const [ca,cb]=color.length===1?[color,color]:color.split('');const influence={y:1,o:7,r:15};a.influence=influence[ca];b.influence=influence[cb]+(ca===cb?1:0);
 if(Game.Data.allowedColorsByInfluence(a.influence,a.role)[0]!==ca||Game.Data.allowedColorsByInfluence(b.influence,b.role)[0]!==cb)throw Error('fixture rank mismatch');
 if(!window.__fixtureNpcCycle){
  const originalAll=Game.NPC.getAll,originalPick=Game.Data.pick;
  window.__fixtureNpcCycle={originalAll,originalPick,choices:[]};
  Game.NPC.getAll=()=>[a,b];
  Game.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr[0]===0&&arr[1]===1&&arr[2]===2&&window.__fixtureNpcCycle.choices.length?window.__fixtureNpcCycle.choices.shift():originalPick(arr);
 }
 window.__fixtureNpcCycle.choices=choices.slice();
 S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;
},{choices,color,ids});}
async function waitNewRound(page,expected,previous){
 for(let n=0;n<84;n++){
  await page.clock.runFor(2000);
  const owner=await page.evaluate(({expected,previous})=>{const e=Game.__S.events.find(x=>x?.canonicalNpcRound&&!(Array.isArray(previous)?previous.includes(x.id):x.id===previous)&&(expected==='DECISIVE'?['A_WIN','B_WIN'].includes(x.canonicalFinalState?.mechanicalOutcome):x.canonicalFinalState?.mechanicalOutcome===expected));return e?{id:e.id,stage:e.canonicalNpcStage,a:e.aId,b:e.bId,outcome:e.canonicalFinalState.mechanicalOutcome}:null;},{expected,previous});
  if(owner)return owner;
 }
 throw Error('ordinary scheduler did not produce requested canonical '+expected);
}
async function showRows(page,id,count){await page.clock.runFor(100);const observed=await page.evaluate(id=>Game.__S.chat.filter(x=>x.battleId===id).map(x=>({id:x.id,text:x.text,actor:x.speakerId,system:x.system})),id);assert.equal(observed.length,count);assert.equal(new Set(observed.map(x=>x.id)).size,count);for(const row of observed){const selector=await page.evaluate(mid=>'#chatLog .bubble[data-msg-id='+CSS.escape(mid)+']',row.id);const bubble=page.locator(selector);await bubble.waitFor({state:'visible',timeout:10000});assert.ok((await bubble.innerText()).includes(row.text),'chat text absent '+row.id);}return observed;}
// The real chat owner has a 200-message bound. Supply only harmless, fictional
// ordinary chat as test inputs so the archived duel's live rows age out.
// This is controlled input to the bounded owner, not a claim that the ambient
// UI scheduler naturally enforces the same bound. No result or saved row is set.
async function ageOutLiveRound(page, npcId, battleId){
 for(let i=0;i<200;i++){
  await page.clock.runFor(1);
  await page.evaluate(({npcId,i})=>{
   const npc=Game.__S.players[npcId];
   if(npc?.npc!==true||npc.role!=='crowd')throw Error('ordinary fictional chat speaker unavailable');
   Game.__A.pushChat(npc.name,'обычная реплика архива '+(i+1),{playerId:npc.id,sourceTag:'ambient_npc_chat'});
  },{npcId,i});
 }
 await page.evaluate(()=>Game.UI.requestRenderAll());
 await page.clock.runFor(100);
 const aged=await page.evaluate(id=>{const rows=Game.__S.chat;return {count:rows.length,unique:new Set(rows.map(m=>m.id)).size,old:rows.filter(m=>m.battleId===id).length};},battleId);
 assert.deepEqual(aged,{count:200,unique:200,old:0});
}
async function runTree(browser,tree){
 const server=serve(tree);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port;
 let context;
 try{
  context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.clock.install();
  await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  await controlledPairAndChoices(page,[0,1,1,1],'y');
  const owner=await waitNewRound(page,'A_WIN',null);assert.equal(owner.stage,'complete');
  const live=await showRows(page,owner.id,5);
  const sel=await page.evaluate(id=>({archive:'[data-archived-ordinary-duel="'+CSS.escape(id)+'"]',stub:'[data-archived-event-for="'+CSS.escape(id)+'"]'}),owner.id);
  assert.equal(await page.locator(sel.archive).count(),0,'live duel must not have duplicate history card');
  assert.equal(await page.locator(sel.stub).count(),0,'live duel must not have duplicate archive CTA');
  const historyRow=await page.evaluate(id=>Game.OrdinaryHistory.forState(Game.__S).read().npcRows.find(r=>r.id===id),owner.id);
  assert.equal(historyRow.result,owner.outcome);assert.equal(historyRow.lines.length,4);
  assert.deepEqual(historyRow.lines.map(v=>v[2]),live.filter(m=>!m.system).map(m=>m.text));
  console.log(tree+' LIVE_ROUND_NO_ARCHIVE_DUPLICATE');

  await page.evaluate(()=>{const x=window.__fixtureNpcCycle;if(x){Game.NPC.getAll=x.originalAll;Game.Data.pick=x.originalPick;delete window.__fixtureNpcCycle;} const S=Game.__S;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;});
  let settled=false;
  for(let i=0;i<65&&!settled;i++){
   settled=await page.evaluate(()=>{const S=Game.__S;return S.battles.every(b=>b.finished&&b.resolved)&&S.events.every(e=>e.canonicalNpcRound?e.canonicalNpcStage==='complete':e.state==='resolved')&&S.vote?.active!==true;});
   if(!settled)await page.clock.runFor(1000);
  }
  assert.ok(settled,'ordinary fixture did not settle');
  await page.evaluate(()=>Game.UI.stopLoops());await page.clock.runFor(3000);
  const pruned=await page.evaluate(id=>{const S=Game.__S;Game.Events.pruneResolved();Game.UI.requestRenderAll();return {removed:!S.events.some(e=>e.id===id),chat:S.chat.filter(m=>m.battleId===id).length};},owner.id);
  assert.deepEqual(pruned,{removed:true,chat:5});
  await page.clock.runFor(100);
  assert.equal(await page.locator(sel.archive).count(),0,'pruning event must not duplicate live chat');
  assert.equal(await page.locator(sel.stub).count(),0,'pruning event must not duplicate live chat CTA');

  await ageOutLiveRound(page,owner.a,owner.id);
  const before=await page.evaluate(id=>{const S=Game.__S;const saved=Game.OrdinaryWorld.captureConfirmed();const h=Game.OrdinaryHistory.forState(S).read();return {saved:saved.kind,removed:!S.events.some(e=>e.id===id),history:h.npcRows?.filter(r=>r.id===id),chat:S.chat.filter(m=>m.battleId===id).length,total:Game._ConflictEconomy.sumPointsSnapshot().total};},owner.id);
  console.log(tree+' BEFORE_RELOAD',JSON.stringify(before));
  assert.equal(before.saved,'saved');assert.equal(before.removed,true);assert.equal(before.chat,0);assert.deepEqual(before.history,[historyRow]);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);
  await page.evaluate(()=>Game.UI.stopLoops());await page.clock.runFor(200);
  const after=await page.evaluate(id=>{const S=Game.__S;const h=Game.OrdinaryHistory.forState(S).read();return {removed:!S.events.some(e=>e.id===id),history:h.npcRows?.filter(r=>r.id===id),chat:S.chat.filter(m=>m.battleId===id).length,total:Game._ConflictEconomy.sumPointsSnapshot().total};},owner.id);
  console.log(tree+' AFTER_RELOAD',JSON.stringify(after));
  assert.deepEqual(after,{removed:true,history:[historyRow],chat:0,total:before.total});
  const target=page.locator(sel.archive),stub=page.locator(sel.stub);
  assert.equal(await target.count(),1,'exactly one existing history card after reload');
  assert.equal(await stub.count(),1,'exactly one history navigation stub after reload');
  assert.equal(await target.getAttribute('open'),null,'test must start with genuinely folded card');

  const eventsTab=page.locator('#mobileTabEvents');await eventsTab.waitFor({state:'visible',timeout:10000});await eventsTab.click();
  assert.equal(await eventsTab.getAttribute('aria-selected'),'true');
  const cta=stub.getByRole('button',{name:'Показать в истории'});
  assert.equal(await cta.count(),1);await cta.waitFor({state:'visible',timeout:10000});
  assert.equal(await page.locator('#eventsBlock').evaluate(e=>e.classList.contains('mobile-empty-events')),false,'archived rows must prevent empty Events layout');
  assert.equal(await page.locator('#app').getAttribute('data-chat-focus'),null,'the Events panel must remain visible before actual click');
  const eventCountBefore=await page.evaluate(()=>Game.__S.flags.eventCount);
  assert.equal(eventCountBefore,0,'archive is not an active event');
  await cta.click();await page.clock.runFor(100);
  assert.equal(await target.count(),1);assert.equal(await stub.count(),1);
  assert.equal(await target.getAttribute('open'),'');assert.equal(await page.locator('#app').getAttribute('data-chat-focus'),'');
  assert.ok(await target.isVisible());
  const rect=await target.boundingBox();assert.ok(rect&&rect.y<844&&rect.y+rect.height>0&&rect.x<390&&rect.x+rect.width>0);
  const winner=historyRow.result==='A_WIN'?historyRow.aName:historyRow.bName;
  const title=target.locator('summary');assert.equal(await title.innerText(),'Прошлый спор: '+historyRow.aName+' и '+historyRow.bName+'. Победил: '+winner);
  for(const [i,[side,role,phrase]] of historyRow.lines.entries()){
   const line=target.locator('p').nth(i+1);
   assert.ok(await line.isVisible(),'archived committed line hidden');
   assert.equal(await line.innerText(),(side==='a'?historyRow.aName:historyRow.bName)+' · '+role+': '+phrase);
  }
  const clicked=await page.evaluate(id=>{const S=Game.__S;const h=Game.OrdinaryHistory.forState(S).read();return {removed:!S.events.some(e=>e.id===id),history:h.npcRows?.filter(r=>r.id===id),chat:S.chat.filter(m=>m.battleId===id).length,total:Game._ConflictEconomy.sumPointsSnapshot().total,eventCount:S.flags.eventCount};},owner.id);
  assert.deepEqual(clicked,{...after,eventCount:0});assert.deepEqual(errors,[]);
  console.log(tree+' VISIBLE_ARCHIVE_CTA_NATIVE_RELOAD PASS');
 }finally{if(context)await context.close();await new Promise(r=>server.close(r));}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});
 try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
