"use strict";
// Ordinary full-page loopback play, with a controlled fictional NPC-pair/choice fixture.
// The game's actual scheduler, shared lifecycle, event crowd, wallet and DOM are not replaced.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function'&&typeof window.TacticalCombatLifecycleV1?.createLifecycle==='function'&&typeof Game?.Events?.tick==='function',null,{timeout:15000});const already=await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true);if(!already){const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();}await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});}
async function controlledPairAndChoices(page,choices,color){await page.evaluate(({choices,color})=>{
 const S=Game.__S; const a=S.players.npc_weak,b=S.players.npc_sad;if(!a||!b||!a.npc||!b.npc)throw Error('existing ordinary residents unavailable');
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
},{choices,color});}
async function waitNewRound(page,expected,previous){
 for(let n=0;n<84;n++){
  await page.clock.runFor(2000);
  const owner=await page.evaluate(({expected,previous})=>{const e=Game.__S.events.find(x=>x?.canonicalNpcRound&&!(Array.isArray(previous)?previous.includes(x.id):x.id===previous)&&(expected==='DECISIVE'?['A_WIN','B_WIN'].includes(x.canonicalFinalState?.mechanicalOutcome):x.canonicalFinalState?.mechanicalOutcome===expected));return e?{id:e.id,stage:e.canonicalNpcStage,a:e.aId,b:e.bId,outcome:e.canonicalFinalState.mechanicalOutcome}:null;},{expected,previous});
  if(owner)return owner;
 }
 throw Error('ordinary scheduler did not produce requested canonical '+expected);
}
async function assertColors(page,id,color){assert.equal(await page.evaluate(({id,color})=>{const [ca,cb]=color.length===1?[color,color]:color.split('');const st=Game.__S.events.find(e=>e.id===id).canonicalFinalState;const byId={npc_weak:ca,npc_sad:cb};return ['A','B'].every(side=>{const selection=st.commits[side].selection,c=byId[st.participants[side].id];return selection.attackColor===c&&selection.defenseColor===c;});},{id,color}),true);}
async function showRows(page,id,count){await page.clock.runFor(100);const observed=await page.evaluate(id=>Game.__S.chat.filter(x=>x.battleId===id).map(x=>({id:x.id,text:x.text,actor:x.speakerId,system:x.system})),id);assert.equal(observed.length,count);assert.equal(new Set(observed.map(x=>x.id)).size,count);for(const row of observed){const selector=await page.evaluate(mid=>'#chatLog .bubble[data-msg-id='+CSS.escape(mid)+']',row.id);const bubble=page.locator(selector);await bubble.waitFor({state:'visible',timeout:10000});assert.ok((await bubble.innerText()).includes(row.text),'chat text absent '+row.id);}return observed;}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});try{
 for(const tree of ['docs','AsyncScene/Web'])for(const color of ['y','o','r','yo','or','yr']){
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.clock.install();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
   // Only fixture choices are controlled; actual scheduler timer and native world run.
   await controlledPairAndChoices(page,color.length===1?[0,1,1,1]:[0,1,0,1],color);const win=await waitNewRound(page,color.length===1?'A_WIN':'DECISIVE',null);assert.equal(win.stage,'complete');assert.notEqual(win.a,win.b);if(color.length===2)assert.equal(win.outcome==='A_WIN'?win.a:win.b,'npc_sad');
   await assertColors(page,win.id,color);
   const winRows=await showRows(page,win.id,5);assert.equal(winRows.filter(r=>r.system).length,1);assert.ok(winRows.slice(0,4).every(r=>[win.a,win.b].includes(r.actor)));
   console.log(tree+' '+color+' ACTIVE_ORDINARY_NPC_CANONICAL_DECISIVE_VISIBLE');
   await controlledPairAndChoices(page,color==='yr'?[1,0,1,0]:[0,0,0,0],color);const draw=await waitNewRound(page,'DRAW',win.id);assert.equal(draw.stage,'voting');
   await assertColors(page,draw.id,color);
   const bubbleSelector=await page.evaluate(id=>'#chatLog .bubble[data-event-id='+CSS.escape(id)+']',draw.id);
   const bubble=page.locator(bubbleSelector);await bubble.waitFor({state:'visible',timeout:10000});await bubble.getByRole('button',{name:'К событию',exact:true}).click();
   const cardSelector=await page.evaluate(id=>'#eventsBody [data-event-id='+CSS.escape(id)+']',draw.id);const card=page.locator(cardSelector);await card.waitFor({state:'visible',timeout:10000});assert.equal(await page.locator('#mobileTabEvents').getAttribute('aria-selected'),'true');
   const vote=card.locator('.eventVoteBtn').first();await vote.waitFor({state:'visible',timeout:10000});await vote.click();
   assert.equal(await page.evaluate(id=>Object.keys(Game.__S.events.find(e=>e.id===id).crowd.voters).filter(k=>k==='me').length,draw.id),1);
   let final=null;for(let n=0;n<65;n++){await page.clock.runFor(1000);final=await page.evaluate(id=>{const e=Game.__S.events.find(x=>x.id===id);return e?.canonicalLocalTerminal?{terminal:e.canonicalLocalTerminal,stage:e.canonicalNpcStage,voters:Object.keys(e.crowd.voters),a:e.aVotes,b:e.bVotes}:null;},draw.id);if(final)break;}
   assert.ok(final,'canonical crowd did not close');assert.equal(final.stage,'complete');assert.equal(final.terminal.mechanicalOutcome,'DRAW');assert.ok(['A_WIN','B_WIN'].includes(final.terminal.recognizedOutcome));assert.equal(final.voters.length,7);assert.equal(final.voters.filter(k=>k==='me').length,1);
   const finalRows=await showRows(page,draw.id,6);assert.equal(finalRows.filter(r=>r.system).length,2);
   assert.deepEqual(errors,[]);console.log(tree+' '+color+' ACTIVE_ORDINARY_NPC_CANONICAL_DRAW_VISIBLE');
   await page.evaluate(()=>{const x=window.__fixtureNpcCycle;if(x){Game.NPC.getAll=x.originalAll;Game.Data.pick=x.originalPick;delete window.__fixtureNpcCycle;}});
   if(color==='yr'){
    const rows=await page.evaluate(ids=>{const archive=Game.OrdinaryHistory.forState(Game.__S)?.read();return archive?.npcRows?.filter(r=>ids.includes(r.id))??[];},[win.id,draw.id]);
    assert.equal(rows.length,2);
    for(const row of rows)assert.equal(await page.locator('details[data-archived-ordinary-duel="'+row.id+'"]').count(),0);
    const beforeWorld=await page.evaluate(ids=>{
      const S=Game.__S,key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(S.me.name),wrap=JSON.parse(localStorage.getItem(key)||'null');
      return {key,dirty:wrap?.dirty,status:Game.OrdinaryWorld.captureStatus(),mirrorWinsMatches:S.players.me?.wins===S.me.wins,mirrorKeys:Object.keys(S.players.me||{}),recorded:wrap?.checkpoint?.state?.events?.map(e=>e.id)||[],world:Game._ConflictEconomy.sumPointsSnapshot().total,ledger:JSON.stringify(Game.__D.moneyLog||[]),observed:ids.map(id=>S.events.find(e=>e.id===id)?.canonicalNpcStage),players:JSON.stringify(Object.fromEntries(Object.entries(S.players).filter(([id,p])=>id==='me'||p?.npc===true).map(([id,p])=>[id,{points:p.points,rep:p.rep??0,influence:p.influence}])) )};
    },[win.id,draw.id]);
    console.log(tree+' ORDINARY_WORLD_BEFORE_RELOAD '+JSON.stringify({dirty:beforeWorld.dirty,status:beforeWorld.status,mirrorWinsMatches:beforeWorld.mirrorWinsMatches,mirrorKeys:beforeWorld.mirrorKeys,recorded:beforeWorld.recorded,observed:beforeWorld.observed,world:beforeWorld.world}));
    assert.equal(beforeWorld.dirty,true);assert.ok([win.id,draw.id].every(id=>beforeWorld.recorded.includes(id)));
    // A persisted pagehide must not mark the still-live session clean.
    await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).dirty,beforeWorld.key),true);
    await page.reload({waitUntil:'domcontentloaded'});await normal(page);
    const restored=await page.evaluate(ids=>{
      const S=Game.__S;return {world:Game._ConflictEconomy.sumPointsSnapshot().total,ledger:JSON.stringify(Game.__D.moneyLog||[]),observed:ids.map(id=>S.events.find(e=>e.id===id)?.canonicalNpcStage),players:JSON.stringify(Object.fromEntries(Object.entries(S.players).filter(([id,p])=>id==='me'||p?.npc===true).map(([id,p])=>[id,{points:p.points,rep:p.rep??0,influence:p.influence}])) )};
    },[win.id,draw.id]);
    assert.equal(restored.world,beforeWorld.world);assert.equal(restored.ledger,beforeWorld.ledger);assert.deepEqual(restored.observed,['complete','complete']);assert.deepEqual(JSON.parse(restored.players),JSON.parse(beforeWorld.players));
    await showRows(page,win.id,5);await showRows(page,draw.id,6);
    const present=await page.evaluate(()=>Game.__S.events.map(e=>e.id));
    await controlledPairAndChoices(page,[0,1,0,1],color);const third=await waitNewRound(page,'DECISIVE',present);assert.equal(third.stage,'complete');await assertColors(page,third.id,color);
    await showRows(page,third.id,5);assert.ok(await page.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key)).checkpoint.state.events.some(e=>e.id===id),{key:beforeWorld.key,id:third.id}).catch(()=>false));
    console.log(tree+' ACTIVE_ORDINARY_WORLD_RELOAD_AND_CONTINUE');
    // Simulate an interrupted session in this disposable browser profile; the
    // altered marker makes pagehide refuse a conflicting overwrite.
    await page.evaluate(key=>{const v=JSON.parse(localStorage.getItem(key));v.dirty=true;localStorage.setItem(key,JSON.stringify(v)+' ');},beforeWorld.key);
    await page.reload({waitUntil:'domcontentloaded'});
    const recovery=page.locator('#ordinaryWorldRecoveryNotice');await recovery.waitFor({state:'visible',timeout:10000});assert.ok((await recovery.innerText()).includes('прервалась'));
    assert.equal(await page.evaluate(()=>Game.__S.flags.started===true||Game.__S.isStarted===true),false);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.getByRole('button',{name:'Восстановить последнее сохранение',exact:true}).click()]);
    await normal(page);assert.equal(await page.evaluate(id=>Game.__S.events.find(e=>e.id===id)?.canonicalNpcStage,third.id),'complete');
    console.log(tree+' ACTIVE_ORDINARY_WORLD_EXPLICIT_RECOVERY');
    // A deliberately malformed test-only record is never overwritten or seeded.
    await page.evaluate(key=>localStorage.setItem(key,'invalid-test-only'),beforeWorld.key);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#ordinaryWorldRecoveryNotice').waitFor({state:'visible',timeout:10000});
    assert.equal(await page.evaluate(()=>Game.__S.flags.started===true||Game.__S.isStarted===true),false);assert.equal(await page.evaluate(key=>localStorage.getItem(key),beforeWorld.key),'invalid-test-only');
    console.log(tree+' ACTIVE_ORDINARY_WORLD_INVALID_PRESERVED');
    // Preserve #608 history-only regression: remove ONLY the deliberately
    // invalid synthetic checkpoint while the blocked session is not running.
    await page.evaluate(key=>localStorage.removeItem(key),beforeWorld.key);
    await page.reload({waitUntil:'domcontentloaded'});await normal(page);
    // Existing ordinary-reload test waits for the world render to settle.
    // This fixture owns virtual browser time, so advance the normal startup
    // timers rather than forcing a render or using wall-time-only waiting.
    let observed=null;
    for(let i=0;i<10;i++){
     await page.clock.runFor(1000);
     observed=await page.evaluate(ids=>{
      const S=Game.__S,history=Game.OrdinaryHistory.forState(S)?.read();
      const shown=[...document.querySelectorAll('#chatLog [data-archived-ordinary-duel]')].map(x=>x.dataset.archivedOrdinaryDuel);
      return {history:history?.kind||null,storedIds:(history?.npcRows||[]).map(x=>x.id).filter(id=>ids.includes(id)),liveIds:S.chat.filter(x=>ids.includes(x.battleId)).map(x=>x.battleId),shown:shown.filter(id=>ids.includes(id)),queued:!!Game.UI.__renderQueued,running:!!Game.UI.__renderAllRunning,bubbles:document.querySelectorAll('#chatLog .bubble').length};
     },rows.map(r=>r.id));
     if(observed.shown.length===rows.length&&!observed.queued&&!observed.running)break;
    }
    console.log(tree+' NPC_HISTORY_RELOAD_OBSERVED '+JSON.stringify(observed));
    assert.equal(observed.history,'history');assert.equal(observed.storedIds.length,rows.length);
    assert.equal(observed.shown.length,rows.length,'archive not projected after ordinary startup timers');
    for(const row of rows){
     const card=page.locator('details[data-archived-ordinary-duel="'+row.id+'"]');
     await card.waitFor({state:'visible',timeout:10000});assert.equal(await card.count(),1);
     await card.locator('summary').click();assert.equal(await card.getAttribute('open'),'');
     const title=row.result==='DRAW'?'Ничья':'Победил: '+(row.result==='A_WIN'?row.aName:row.bName);
     assert.equal(await card.locator('summary').innerText(),'Прошлый спор: '+row.aName+' и '+row.bName+'. '+title);
     const expectedLines=row.lines.map(([side,role,phrase])=>(side==='a'?row.aName:row.bName)+' · '+role+': '+phrase);
     assert.deepEqual((await card.locator('p').allInnerTexts()).slice(1),expectedLines);
     assert.equal(await page.evaluate(id=>Game.__S.events.some(e=>e.id===id)||Game.__S.battles.some(e=>e.id===id),row.id),false);
    }
    const before=await page.evaluate(()=>JSON.stringify({events:Game.__S.events,players:Game.__S.players}));
    await page.evaluate(()=>Game.UI.renderChatSmart());
    assert.equal(await page.evaluate(()=>JSON.stringify({events:Game.__S.events,players:Game.__S.players})),before);
    for(const row of rows)assert.equal(await page.locator('details[data-archived-ordinary-duel="'+row.id+'"]').count(),1);
    assert.deepEqual(errors,[]);console.log(tree+' ACTIVE_ORDINARY_NPC_CANONICAL_RELOAD_HISTORY_VISIBLE');
   }
  }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
