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
async function assertColors(page,id,color){assert.equal(await page.evaluate(({id,color})=>{const [ca,cb]=color.length===1?[color,color]:color.split('');const st=Game.__S.events.find(e=>e.id===id).canonicalFinalState;const byId={npc_weak:ca,npc_sad:cb};return ['A','B'].every(side=>{const selection=st.commits[side].selection,c=byId[st.participants[side].id];return selection.attackColor===c&&selection.defenseColor===c;});},{id,color}),true);}
async function showRows(page,id,count){await page.clock.runFor(100);const observed=await page.evaluate(id=>Game.__S.chat.filter(x=>x.battleId===id).map(x=>({id:x.id,text:x.text,actor:x.speakerId,system:x.system})),id);assert.equal(observed.length,count);assert.equal(new Set(observed.map(x=>x.id)).size,count);for(const row of observed){const selector=await page.evaluate(mid=>'#chatLog .bubble[data-msg-id='+CSS.escape(mid)+']',row.id);const bubble=page.locator(selector);await bubble.waitFor({state:'visible',timeout:10000});assert.ok((await bubble.innerText()).includes(row.text),'chat text absent '+row.id);}return observed;}

async function reactAndObserve(page,ownerId,npcId,opponentId,expected){
 // Control only the ordinary character selected by the existing ambient chat scheduler.
 await page.evaluate(id=>{Game.NPC.randomForChat=()=>Game.__S.players[id];},npcId);
 const messageId=ownerId+":own-reaction:"+npcId;
 let observed=null;
 for(let n=0;n<50&&!observed;n++){
  await page.clock.runFor(1000);
  observed=await page.evaluate(({ownerId,messageId,npcId,opponentId})=>{
   const S=Game.__S,owner=S.events.find(x=>x.id===ownerId),row=S.chat.find(x=>x.id===messageId);
   return row&&owner?.ordinaryOwnReactionIds?.[npcId]===messageId?{id:row.id,text:row.text,speakerId:row.speakerId,opponentName:S.players[opponentId].name,count:S.chat.filter(x=>x.id===messageId).length,battleId:row.battleId}:null;
  },{ownerId,messageId,npcId,opponentId});
 }
 assert.ok(observed,"native ambient memory reaction missing");assert.equal(observed.speakerId,npcId);assert.equal(observed.count,1);assert.equal(observed.battleId,null);
 assert.ok(observed.text.startsWith("@"+observed.opponentName+", наш прошлый спор "+expected));
 const selector=await page.evaluate(id=>"#chatLog .bubble[data-msg-id="+CSS.escape(id)+"]",messageId);
 const bubble=page.locator(selector);await bubble.waitFor({state:"visible",timeout:10000});
 // UI.renderMentionsLocal intentionally displays @nick as a highlighted nick.
 // Verify the actual visible message body, exact highlighted recipient, and speaker.
 assert.equal(await bubble.getAttribute("data-speaker-id"),npcId);
 assert.equal(await bubble.locator(".txt .mention").first().innerText(),observed.opponentName);
 assert.equal((await bubble.locator(".txt").innerText()).trim(),observed.text.replace(/^@/,"").trim());
 return observed;
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});try{
 for(const tree of ["docs","AsyncScene/Web"]){
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});const origin="http://127.0.0.1:"+server.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await controlledPairAndChoices(page,[0,1,1,1],"y");const owner=await waitNewRound(page,"A_WIN",null);assert.equal(owner.stage,"complete");await showRows(page,owner.id,5);
   await page.evaluate(()=>{
    const x=window.__fixtureNpcCycle;if(x){Game.NPC.getAll=x.originalAll;Game.Data.pick=x.originalPick;delete window.__fixtureNpcCycle;}
    const S=Game.__S;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
   });
   const before=await page.evaluate(()=>Game._ConflictEconomy.sumPointsSnapshot().total);
   const winner=await reactAndObserve(page,owner.id,owner.a,owner.b,"остался за мной");
   const loser=await reactAndObserve(page,owner.id,owner.b,owner.a,"остался за тобой");
   assert.equal(await page.evaluate(()=>Game._ConflictEconomy.sumPointsSnapshot().total),before);
   console.log(tree+" OWN_NPC_MEMORY_PARTICIPANTS_VISIBLE");
   // Give unrelated preexisting events time to settle without starting another.
   let settled=false;for(let i=0;i<65&&!settled;i++){
    settled=await page.evaluate(()=>{const S=Game.__S;return S.battles.every(b=>b.finished&&b.resolved)&&S.events.every(e=>e.canonicalNpcRound?e.canonicalNpcStage==="complete":e.state==="resolved")&&S.vote?.active!==true;});
    if(!settled)await page.clock.runFor(1000);
   }
   assert.ok(settled,"ordinary fixture did not become settled");
   await page.evaluate(()=>Game.UI.stopLoops());
   const world=await page.evaluate(()=>Game._ConflictEconomy.sumPointsSnapshot().total);
   const beforeReload=await page.evaluate(({ownerId,winnerId,loserId})=>{
    const S=Game.__S,e=S.events.find(x=>x.id===ownerId);return {markers:e.ordinaryOwnReactionIds,messages:S.chat.filter(m=>[winnerId,loserId].includes(m.id)).map(m=>m.text)};
   },{ownerId:owner.id,winnerId:winner.id,loserId:loser.id});
   await page.reload({waitUntil:"domcontentloaded"});await normal(page);
   const restored=await page.evaluate(({ownerId,winnerId,loserId})=>{
    const S=Game.__S,e=S.events.find(x=>x.id===ownerId),key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name);
    return {markers:e?.ordinaryOwnReactionIds,messages:S.chat.filter(m=>[winnerId,loserId].includes(m.id)).map(m=>m.text),world:Game._ConflictEconomy.sumPointsSnapshot().total,checkpoint:!!JSON.parse(localStorage.getItem(key))?.checkpoint};
   },{ownerId:owner.id,winnerId:winner.id,loserId:loser.id});
   assert.deepEqual(restored.markers,beforeReload.markers);assert.deepEqual(restored.messages,beforeReload.messages);assert.equal(restored.world,world);assert.equal(restored.checkpoint,true);
   await page.evaluate(id=>{const S=Game.__S;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;Game.NPC.randomForChat=()=>S.players[id];},owner.a);
   const seenBefore=await page.evaluate(id=>Game.__S.chat.filter(m=>m.speakerId===id).map(m=>m.id),owner.a);
   let newAmbient=false;for(let i=0;i<50&&!newAmbient;i++){
    await page.clock.runFor(1000);newAmbient=await page.evaluate(({npcId,seenBefore})=>Game.__S.chat.some(m=>m.speakerId===npcId&&m.sourceTag==="ambient_npc_chat"&&!seenBefore.includes(m.id)),{npcId:owner.a,seenBefore});
   }
   assert.ok(newAmbient,"ordinary ambient fallback after memory absent");
   assert.equal(await page.evaluate(id=>Game.__S.chat.filter(m=>m.id===id).length,winner.id),1);
   assert.equal(await page.evaluate(id=>Game.__S.chat.filter(m=>m.id===id).length,loser.id),1);
   assert.deepEqual(errors,[]);console.log(tree+" OWN_NPC_MEMORY_RELOAD_NO_DUPLICATE");
   // Real native pruning removes old events; the two ordinary participants
   // keep their own last result and their emitted marker in the existing world.
   await page.evaluate(()=>Game.UI.stopLoops());
   await page.clock.runFor(3000);
   const durableBefore=await page.evaluate(({ownerId,a,b})=>{
    const S=Game.__S;Game.Events.pruneResolved();
    const memory=[S.players[a].ordinaryOwnMemory?.[b],S.players[b].ordinaryOwnMemory?.[a]];
    return {memory,removed:!S.events.some(e=>e.id===ownerId),capture:Game.OrdinaryWorld.captureConfirmed(),total:Game._ConflictEconomy.sumPointsSnapshot().total};
   },{ownerId:owner.id,a:owner.a,b:owner.b});
   assert.equal(durableBefore.removed,true);assert.equal(durableBefore.capture.kind,"saved");
   assert.deepEqual(durableBefore.memory.map(x=>x.reactionId),[winner.id,loser.id]);
   await page.reload({waitUntil:"domcontentloaded"});await normal(page);
   const durableAfter=await page.evaluate(({ownerId,a,b})=>{
    const S=Game.__S;return {memory:[S.players[a].ordinaryOwnMemory?.[b],S.players[b].ordinaryOwnMemory?.[a]],removed:!S.events.some(e=>e.id===ownerId),fact:Game.NPC.ownOrdinaryRoundFact(S.players[a]),total:Game._ConflictEconomy.sumPointsSnapshot().total};
   },{ownerId:owner.id,a:owner.a,b:owner.b});
   assert.equal(durableAfter.removed,true);assert.deepEqual(durableAfter.memory,durableBefore.memory);assert.equal(durableAfter.fact.eventId,owner.id);assert.equal(durableAfter.fact.reactionId,winner.id);assert.equal(durableAfter.total,durableBefore.total);
   assert.deepEqual(errors,[]);console.log(tree+" OWN_NPC_MEMORY_PRUNED_RELOAD");

  }finally{await context.close();}
  // Independent ordinary game profile: no fabricated memory or battle outcome.
  const relationContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await relationContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await relationContext.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await controlledPairAndChoices(page,[0,1,1,1],"y",["npc_weak","npc_hot"]);const owner=await waitNewRound(page,"A_WIN",null);assert.equal(owner.stage,"complete");await showRows(page,owner.id,5);
   await page.evaluate(()=>{
    const x=window.__fixtureNpcCycle;Game.NPC.getAll=x.originalAll;Game.Data.pick=x.originalPick;delete window.__fixtureNpcCycle;
    const S=Game.__S;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
   });
   await reactAndObserve(page,owner.id,owner.b,owner.a,"остался за тобой");
   const candidates=owner.b==="npc_hot"?["не забыл наш прошлый спор","до сих пор бесит тот спор"]:["не хочу снова с тобой спорить","ладно с тобой лучше не спорить"];
   assert.ok(["npc_weak","npc_hot"].includes(owner.b));
   const before=await page.evaluate(({a,b})=>{
    const S=Game.__S,original=Game.NPC.generateChatLine,all=Game.NPC.getAll;
    Game.NPC.randomForChat=()=>S.players[b];
    // Select the existing NPC-address branch and exact real opponent only;
    // the actual chat generator and push path remain active.
    Game.NPC.generateChatLine=(npc,opts)=>{const random=Math.random;try{Math.random=()=>0.01;Game.NPC.getAll=()=>[S.players[a],S.players[b]];return original(npc,opts);}finally{Math.random=random;Game.NPC.getAll=all;}};
    return {ids:S.chat.map(m=>m.id),total:Game._ConflictEconomy.sumPointsSnapshot().total,events:S.events.map(e=>e.id),battles:S.battles.map(e=>e.id)};
   },owner);
   let relation=null;for(let i=0;i<50&&!relation;i++){
    await page.clock.runFor(1000);relation=await page.evaluate(({a,b,candidates,ids})=>{const S=Game.__S,expected=candidates.map(x=>"@"+S.players[a].name+", "+x);const row=S.chat.find(m=>m.speakerId===b&&m.sourceTag==="ambient_npc_chat"&&!ids.includes(m.id)&&expected.includes(m.text));return row?{id:row.id,text:row.text,name:S.players[a].name,total:Game._ConflictEconomy.sumPointsSnapshot().total,events:S.events.map(e=>e.id),battles:S.battles.map(e=>e.id)}:null;},{a:owner.a,b:owner.b,candidates,ids:before.ids});
   }
   assert.ok(relation,"character relation not emitted through normal ambient scheduler");
   const selector=await page.evaluate(id=>"#chatLog .bubble[data-msg-id="+CSS.escape(id)+"]",relation.id);const bubble=page.locator(selector);await bubble.waitFor({state:"visible",timeout:10000});
   assert.equal(await bubble.getAttribute("data-speaker-id"),owner.b);assert.equal(await bubble.locator(".txt .mention").first().innerText(),relation.name);assert.equal((await bubble.locator(".txt").innerText()).trim(),relation.text.replace(/^@/,"").trim());
   assert.equal(relation.total,before.total);assert.deepEqual(relation.events,before.events);assert.deepEqual(relation.battles,before.battles);assert.deepEqual(errors,[]);
   console.log(tree+" OWN_NPC_CHARACTER_RELATION_VISIBLE");
  }finally{await relationContext.close();}
  const witnessContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await witnessContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await witnessContext.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await controlledPairAndChoices(page,[0,0,0,0],"y");
   // Pin just the fictional pair/random pre-round choices. The native scheduler
   // still creates, reveals and settles the real canonical round. An incidental
   // escape event must not be able to consume the witness fixture's moves.
   await page.evaluate(()=>{
    const S=Game.__S,x=window.__fixtureNpcCycle;let slot=0;
    x.originalRandom=Math.random;Math.random=()=>0.8;
    Game.NPC.getAll=()=>[S.players[(slot++%2===0)?"npc_weak":"npc_sad"]];
    Game.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr[0]===0&&arr[1]===1&&arr[2]===2?0:x.originalPick(arr);
   });
   const first=await waitNewRound(page,"DRAW",null);assert.equal(first.stage,"voting");
   await page.evaluate(()=>{const x=window.__fixtureNpcCycle;Game.NPC.getAll=x.originalAll;Game.Data.pick=x.originalPick;Math.random=x.originalRandom;delete window.__fixtureNpcCycle;const S=Game.__S;S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;});
   let actual=null;for(let i=0;i<80&&!actual;i++){
    await page.clock.runFor(1000);actual=await page.evaluate(id=>{const S=Game.__S,e=S.events.find(x=>x.id===id);if(e?.canonicalNpcStage!=="complete")return null;const c=e.crowd,ids=c.npcCountedIds.filter(x=>c.npcPaidOrder.includes(x)&&S.players[x]?.role==="crowd"&&["a","b"].includes(c.voters[x])&&![e.aId,e.bId].includes(x));return {ids,memoryIds:Object.values(S.players).filter(p=>p.ordinaryWitnessMemory?.eventId===id).map(p=>p.id),a:e.aId,b:e.bId,outcome:e.canonicalLocalTerminal.recognizedOutcome,side:c.voters[ids[0]],total:Game._ConflictEconomy.sumPointsSnapshot().total};},first.id);
   }
   assert.ok(actual,"actual canonical crowd never settled");assert.ok(actual.ids.length>0);assert.deepEqual([...actual.memoryIds].sort(),[...actual.ids].sort());
   const witnessId=actual.ids[0],msgId=first.id+":witness-reaction:"+witnessId;
   const expected=await page.evaluate(({a,b,side,outcome,witnessId})=>{const S=Game.__S;Game.NPC.randomForChat=()=>S.players[witnessId];const voted=S.players[side==="a"?a:b].name,winner=outcome==="DRAW"?null:S.players[outcome==="A_WIN"?a:b].name;return {text:"мой голос был за @"+voted+", "+(winner?"итог — победа @"+winner:"спор закончился вничью"),voted,winner};},{...actual,witnessId});
   let row=null;for(let i=0;i<50&&!row;i++){
    await page.clock.runFor(1000);row=await page.evaluate(({witnessId,msgId})=>{const S=Game.__S,p=S.players[witnessId],m=S.chat.find(x=>x.id===msgId);return m&&p.ordinaryWitnessMemory?.reactionId===msgId?{text:m.text,speakerId:m.speakerId,count:S.chat.filter(x=>x.id===msgId).length,battleId:m.battleId,total:Game._ConflictEconomy.sumPointsSnapshot().total}:null;},{witnessId,msgId});
   }
   assert.ok(row,"witness did not speak through actual ambient scheduler");assert.equal(row.text,expected.text);assert.equal(row.speakerId,witnessId);assert.equal(row.count,1);assert.equal(row.battleId,null);assert.equal(row.total,actual.total);
   const selector=await page.evaluate(id=>"#chatLog .bubble[data-msg-id="+CSS.escape(id)+"]",msgId),bubble=page.locator(selector);await bubble.waitFor({state:"visible",timeout:10000});assert.equal(await bubble.getAttribute("data-speaker-id"),witnessId);assert.equal((await bubble.locator(".txt").innerText()).trim(),expected.text.replace(/@/g,"").trim());
   assert.deepEqual(await bubble.locator(".txt .mention").allInnerTexts(),expected.winner?[expected.voted,expected.winner]:[expected.voted]);console.log(tree+" OWN_NPC_WITNESS_VISIBLE");
   await page.evaluate(()=>Game.UI.stopLoops());await page.clock.runFor(3000);
   const saved=await page.evaluate(({eventId,witnessId})=>{const S=Game.__S;Game.Events.pruneResolved();return {absent:!S.events.some(e=>e.id===eventId),memory:S.players[witnessId].ordinaryWitnessMemory,capture:Game.OrdinaryWorld.captureConfirmed()};},{eventId:first.id,witnessId});assert.equal(saved.absent,true);assert.equal(saved.capture.kind,"saved");assert.equal(saved.memory.reactionId,msgId);
   await page.reload({waitUntil:"domcontentloaded"});await normal(page);const recovered=await page.evaluate(({eventId,witnessId,msgId})=>{const S=Game.__S;return {absent:!S.events.some(e=>e.id===eventId),memory:S.players[witnessId].ordinaryWitnessMemory,count:S.chat.filter(m=>m.id===msgId).length};},{eventId:first.id,witnessId,msgId});assert.equal(recovered.absent,true);assert.deepEqual(recovered.memory,saved.memory);assert.equal(recovered.count,1);assert.deepEqual(errors,[]);console.log(tree+" OWN_NPC_WITNESS_PRUNED_RELOAD");
  }finally{await witnessContext.close();}
  // A fresh ordinary profile: call the existing scheduler smoke tick at
  // normal elapsed cooldown intervals; all results and visible cards are native.
  const selectionContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await selectionContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await selectionContext.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await page.evaluate(()=>{Game.UI.stopLoops();for(const id of ["npc_hot","npc_weak","npc_meme","npc_rin","npc_veteran"])Game.__S.players[id].influence=2;});
   async function tick(ids,baseline){
    await page.clock.runFor(65000);
    const result=await page.evaluate(({ids,baseline})=>{
     const S=Game.__S,oldAll=Game.NPC.getAll,oldPick=Game.Data.pick,oldRandom=Math.random;
     const pool=ids.map(id=>S.players[id]),idx=ids.indexOf(baseline);
     let randoms=[0.01,(idx+0.1)/pool.length,0.9,0.4],choices=[0,1,1,1];
     S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;
     const before=S.events.length,total=Game._ConflictEconomy.sumPointsSnapshot().total;
     try{
      Game.NPC.getAll=()=>pool;Math.random=()=>randoms.length?randoms.shift():0.9;
      Game.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&choices.length?choices.shift():oldPick(arr);
      const result=Game.__DEV.__eventGenTickOnce(),e=S.events.find(e=>e.id===result.event?.eventId);
      return {result,eventCount:S.events.length-before,delta:Game._ConflictEconomy.sumPointsSnapshot().total-total,stage:e?.canonicalNpcStage,winner:e?.canonicalLocalTerminal?.recognizedOutcome};
     }finally{Game.NPC.getAll=oldAll;Game.Data.pick=oldPick;Math.random=oldRandom;}
    },{ids,baseline});
    assert.equal(result.result.event?.type,"npc_canonical_round",JSON.stringify(result));assert.equal(result.result.event.sourceId,ids[0]);assert.equal(result.eventCount,1);assert.equal(result.delta,0);assert.equal(result.stage,"complete");assert.equal(result.winner,"A_WIN");
    return result.result.event;
   }
   const first=await tick(["npc_meme","npc_hot"],"npc_hot");assert.equal(first.targetId,"npc_hot");
   const intervening=await tick(["npc_hot","npc_meme","npc_rin","npc_veteran"],"npc_rin");assert.equal(intervening.targetId,"npc_rin");
   const revenge=await tick(["npc_hot","npc_meme","npc_rin","npc_veteran"],"npc_veteran");assert.equal(revenge.targetId,"npc_meme");await showRows(page,revenge.eventId,5);
   const weakLoss=await tick(["npc_meme","npc_weak"],"npc_weak");assert.equal(weakLoss.targetId,"npc_weak");
   const avoidance=await tick(["npc_weak","npc_meme","npc_rin"],"npc_meme");assert.equal(avoidance.targetId,"npc_rin");await showRows(page,avoidance.eventId,5);
   assert.deepEqual(errors,[]);console.log(tree+" OWN_NPC_MEMORY_TARGET_VISIBLE");
  }finally{await selectionContext.close();}
  const territoryContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await territoryContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await territoryContext.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await page.evaluate(()=>{Game.UI.stopLoops();});
   const before=await page.evaluate(()=>{const S=Game.__S,T=Game.OrdinaryTerritory;return {zone:T.current(),location:S.me.locationId,points:S.me.points,battles:S.battles.length,ledger:JSON.stringify(Game.__D.moneyLog)};});
   assert.equal(before.zone,"pond");
   const denied=await page.evaluate(()=>{const S=Game.__S;S.players.npc_veteran.influence=15;S.players.npc_hot.influence=7;const a=Game.UI.startOrdinaryNpcChatChallenge("npc_veteran"),b=Game.Conflict.incoming("npc_hot",{inlineDraftExchange:true});return {a,b,points:S.me.points,battles:S.battles.length,ledger:JSON.stringify(Game.__D.moneyLog)};});
   assert.equal(denied.a.reason,"territory_gap");assert.equal(denied.b.ok,false);assert.equal(denied.points,before.points);assert.equal(denied.battles,before.battles);assert.equal(denied.ledger,before.ledger);
   await page.locator("#btnMenu").click();const select=page.locator("#ordinaryTerritorySelect");await select.waitFor({state:"visible",timeout:10000});assert.equal(await select.inputValue(),"pond");
   await select.selectOption("yard");
   assert.equal(await select.inputValue(),"yard");assert.ok((await page.locator("#ordinaryTerritoryStatus").innerText()).includes("сохранён"));
   const saved=await page.evaluate(()=>{const S=Game.__S,k="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name);return {zone:JSON.parse(localStorage.getItem(k)).checkpoint.state.me.territoryId,location:S.me.locationId,points:S.me.points};});
   assert.deepEqual(saved,{zone:"yard",location:before.location,points:before.points});
   await page.reload({waitUntil:"domcontentloaded"});await normal(page);await page.evaluate(()=>Game.UI.stopLoops());
   await page.locator("#btnMenu").click();await select.waitFor({state:"visible",timeout:10000});assert.equal(await select.inputValue(),"yard");
   const allowed=await page.evaluate(()=>{const S=Game.__S,r=Game.Conflict.startWith("npc_hot",{inlineDraftExchange:true});return {ok:r.ok,op:r.battle?.opponentId,zone:Game.OrdinaryTerritory.current(),location:S.me.locationId};});
   assert.deepEqual(allowed,{ok:true,op:"npc_hot",zone:"yard",location:before.location});
   await select.selectOption("district");assert.equal(await select.inputValue(),"yard");assert.ok((await page.locator("#ordinaryTerritoryStatus").innerText()).includes("заверши"));
   assert.deepEqual(errors,[]);console.log(tree+" ORDINARY_TERRITORY_MENU_RELOAD_VISIBLE");
  }finally{await territoryContext.close();}
  const availabilityContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await availabilityContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await availabilityContext.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await page.evaluate(()=>{Game.UI.stopLoops();});
   await page.clock.runFor(65000);
   const observed=await page.evaluate(()=>{
    const S=Game.__S,T=Game.OrdinaryTerritory,oldRandom=Math.random,oldIncoming=Game.Conflict.incoming,calls=[];
    for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd")p.influence=15;
    S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
    const before=S.battles.length,ledger=JSON.stringify(Game.__D.moneyLog);
    try{
     Math.random=()=>0.99;Game.Conflict.incoming=(id,opts)=>{calls.push(id);return oldIncoming(id,opts);};
     const none=Game.__DEV.__eventGenTickOnce(),noChange=before===S.battles.length&&ledger===JSON.stringify(Game.__D.moneyLog),noneCalls=calls.slice();
     S.players.npc_weak.influence=1;
     const result=Game.__DEV.__eventGenTickOnce(),battle=S.battles.find(b=>b.id===result.battle?.battleId);
     return {zone:T.current(),none:none.battle,noneCalls,noChange,result:result.battle,calls,newCount:S.battles.length-before,battleId:battle?.id,opponent:battle?.opponentId};
    }finally{Math.random=oldRandom;Game.Conflict.incoming=oldIncoming;}
   });
   assert.equal(observed.zone,"pond");assert.equal(observed.none?.reason,"no_opponent");assert.deepEqual(observed.noneCalls,[]);assert.ok(observed.noChange);
   assert.equal(observed.result?.created,true,JSON.stringify(observed));assert.deepEqual(observed.calls,["npc_weak"]);assert.equal(observed.newCount,1);assert.equal(observed.opponent,"npc_weak");
   const card=page.locator(await page.evaluate(id=>"#chatLog .inlineNpcChatDuel[data-inline-npc-duel="+CSS.escape(id)+"]",observed.battleId));
   await card.waitFor({state:"visible",timeout:10000});assert.ok((await card.innerText()).includes("Слабак"));assert.deepEqual(errors,[]);console.log(tree+" ORDINARY_TERRITORY_AVAILABLE_NPC_VISIBLE");
  }finally{await availabilityContext.close();}
  const inviteContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await inviteContext.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await inviteContext.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
   await page.evaluate(()=>Game.UI.stopLoops());
   await page.locator("#btnMenu").click();const select=page.locator("#ordinaryTerritorySelect");await select.waitFor({state:"visible",timeout:10000});await select.selectOption("yard");assert.equal(await select.inputValue(),"yard");await page.evaluate(()=>Game.UI.hideMenu?.());
   const prior=await page.evaluate(()=>{const S=Game.__S;for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd")p.influence=p.id==="npc_hot"?7:15;return {count:S.battles.length,points:S.me.points,ledger:JSON.stringify(Game.__D.moneyLog)};});
   async function offerTick(){
    await page.clock.runFor(181000);
    return page.evaluate(()=>{const S=Game.__S,old=Math.random;S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;try{Math.random=()=>0.99;const r=Game.__DEV.__eventGenTickOnce();return {result:r.battle,offer:Game.OrdinaryTerritory.currentOffer(),count:S.battles.length,points:S.me.points,ledger:JSON.stringify(Game.__D.moneyLog)};}finally{Math.random=old;}});
   }
   const first=await offerTick();assert.equal(first.result.type,"ordinary_territory_offer");assert.equal(first.offer.opponentId,"npc_hot");assert.equal(first.count,prior.count);assert.equal(first.points,prior.points);assert.equal(first.ledger,prior.ledger);
   const panel=page.locator("#ordinaryTerritoryOffer");await panel.waitFor({state:"visible",timeout:10000});assert.ok((await panel.innerText()).includes("Горячий"));
   const decline=panel.getByRole("button",{name:"Отказаться от спора",exact:true});
   assert.equal(await decline.innerText(),"Отказаться от спора");await decline.click();await panel.waitFor({state:"hidden"});
   assert.equal(await page.evaluate(()=>JSON.stringify(Game.__D.moneyLog)),prior.ledger);
   const second=await offerTick();assert.equal(second.result.type,"ordinary_territory_offer");assert.equal(second.count,prior.count);assert.equal(second.ledger,prior.ledger);
   await panel.waitFor({state:"visible",timeout:10000});const accept=panel.getByRole("button",{name:"Принять приглашение",exact:true});assert.equal(await accept.innerText(),"Принять");await accept.click();await panel.waitFor({state:"hidden"});
   const after=await page.evaluate(()=>{const S=Game.__S,b=S.battles.find(x=>x.opponentId==="npc_hot"&&x.fromThem);return {id:b?.id,count:S.battles.length,offer:Game.OrdinaryTerritory.currentOffer()};});assert.ok(after.id);assert.equal(after.count,prior.count+1);assert.equal(after.offer,null);
   const card=page.locator(await page.evaluate(id=>"#chatLog .inlineNpcChatDuel[data-inline-npc-duel="+CSS.escape(id)+"]",after.id));await card.waitFor({state:"visible",timeout:10000});assert.ok((await card.innerText()).includes("Горячий"));assert.deepEqual(errors,[]);console.log(tree+" ORDINARY_TERRITORY_INVITATION_CONSENT_VISIBLE");
  }finally{await inviteContext.close();await new Promise(resolve=>server.close(resolve));}
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
