"use strict";
// Ordinary personal full-page loopback play with fictional choices.
// The game's actual scheduler, shared lifecycle, event crowd, wallet and DOM are not replaced.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function'&&typeof window.TacticalCombatLifecycleV1?.createLifecycle==='function'&&typeof Game?.Events?.tick==='function',null,{timeout:15000});const already=await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true);if(!already){const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();}await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});}

async function runCase(browser,tree,mode){
 const server=serve(tree);await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const origin="http://127.0.0.1:"+server.address().port,context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
 await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 try{
  const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.text().startsWith("PERSONAL_PAGEHIDE"))console.log(tree+" "+mode+" "+m.text());});await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
  // Fixture controls ONLY which existing ordinary NPC appears naturally.
  // Its real scheduler still emits the message; no DOM or message injection.
  await page.evaluate(()=>{
    const S=Game.__S;window.__styleOriginalRandomForChat=Game.NPC.randomForChat;
    Game.NPC.randomForChat=()=>S.players.npc_sad;
    S.npc.lastBattleAt=Date.now();S.npc.battleCooldownMs=1e9;
    S.npc.lastEventAt=Date.now();S.npc.eventCooldownMs=1e9;
  });
  // Use a real visible ambient bubble and its ordinary challenge confirmation.
  let cue=null;for(let i=0;i<60&&!cue;i++){await page.clock.runFor(1000);cue=await page.evaluate(()=>{
    const S=Game.__S;for(const el of document.querySelectorAll("#chatLog .bubble[data-msg-id][data-speaker-id]")){
     const id=el.dataset.speakerId,p=S.players[id],m=S.chat.find(row=>String(row.id)===el.dataset.msgId&&String(row.speakerId)===id);
     if(!m||m.eventId||m.battleId||m.action!=null||m.sourceTag==="local_draft_invite")continue;
     if(m.sourceTag&&m.sourceTag!=="ambient_npc_chat"&&m.sourceTag!=="player_reaction")continue;
     const r=el.getBoundingClientRect();
     if(p?.npc===true&&p.role==="crowd"&&["npc_sad","npc_rin","npc_yuna","npc_queen"].includes(id)&&Game.UI.canStartOrdinaryNpcChatChallenge?.(id)&&r.width&&r.height)return {id,messageId:el.dataset.msgId};
    }return null;
  });}
  assert.ok(cue,"ordinary visible NPC cue missing");
  await page.evaluate(()=>{Game.NPC.randomForChat=window.__styleOriginalRandomForChat;});
  const npcChoices=[2,0];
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
  await groups.nth(0).locator("button").first().click();await groups.nth(1).locator("button").nth(1).click();
  if(mode==="authored"){
   await card.locator(".localDraftPreview").first().click();await card.locator("textarea").fill("Моя отдельная вымышленная реплика.");await card.locator("textarea").press("Enter");
  }
  await card.getByRole("button",{name:"Раскрыть бой",exact:true}).click();await host.locator(".localDraftResult").waitFor({state:"visible",timeout:10000});
  const mechanical=await page.evaluate(id=>{const b=Game.__S.battles.find(x=>x.id===id),x=b.localDraftExchange;return {verdict:x.verdict,version:x.rulesVersion,attack:x.npcAttack,defense:x.npcDefense,authored:x.authoredText,status:b.status,finished:b.finished,judgeVersion:b.crowd?.ordinaryStyleJudgesVersion};},id);
  assert.equal(mechanical.version,"tactical_v1");assert.equal(mechanical.attack,npcChoices[0]);assert.equal(mechanical.defense,npcChoices[1]);assert.equal(mechanical.verdict,"draw");assert.equal(mechanical.authored,true);assert.equal(mechanical.judgeVersion,"ordinary_style_v1");assert.ok((await host.locator(".localDraftResultDetails").innerText()).includes("Смысл собственных слов отдельно не оценивается."));
  assert.equal(mechanical.status,"crowd");assert.equal(mechanical.finished,false);
  const voters=await page.evaluate(id=>{const b=Game.__S.battles.find(x=>x.id===id),S=Game.__S;
   const list=["npc_hot","npc_meme","npc_weak","npc_troll","npc_veteran","npc_rin","npc_yuna","npc_queen","npc_sad"].filter(x=>x!==b.opponentId).slice(0,7);
   window.__ordinaryStyleOriginalGetAll=Game.NPC.getAll;return list;
  },id);
  for(const voter of voters){
   await page.evaluate(v=>{Game.NPC.getAll=()=>[Game.__S.players[v]];},voter);
   let voted=false;for(let i=0;i<10&&!voted;i++){await page.clock.runFor(1000);voted=await page.evaluate(({id,voter})=>!!Game.__S.battles.find(b=>b.id===id)?.crowd?.voters[voter],{id,voter});}
   assert.ok(voted,"native voice missing: "+voter);
  }
  await page.evaluate(()=>{Game.NPC.getAll=window.__ordinaryStyleOriginalGetAll;});
  for(let i=0;i<65;i++){if(await page.evaluate(id=>Game.__S.battles.find(x=>x.id===id)?.finished,id))break;await page.clock.runFor(1000);}

  const result=await page.evaluate(id=>{const b=Game.__S.battles.find(x=>x.id===id),x=b.localDraftExchange;return {finished:b.finished,resolved:b.resolved,result:b.result,sequence:x.sequence,verdict:x.verdict,votes:Object.keys(b.crowd?.voters||{}).length,choices:b.crowd.voters,version:x.rulesVersion,mePoints:Game.__S.me.points,npcPoints:Game.__S.players[b.opponentId].points};},id);
  assert.equal(result.finished,true);assert.equal(result.resolved,true);assert.equal(result.votes,7);assert.equal(result.choices.npc_hot,"a");assert.equal(result.choices.npc_meme,"b");assert.equal(result.choices.npc_weak,"b");assert.equal(result.choices.npc_rin,"a");
  assert.equal(await host.locator(".localDraftResult").count(),1);assert.deepEqual(await host.locator(".localDraftTurns .localDraftBubble p").allInnerTexts(),result.sequence.map(x=>x[2]));
  const history=await page.evaluate(id=>Game.OrdinaryHistory.forState(Game.__S).read().rows.find(x=>x.id===id),id);
  assert.equal(history.result,result.result);assert.deepEqual(history.lines,result.sequence);
  console.log(tree+" PERSONAL_STYLE_JUDGES_VISIBLE");
  // Normal reload of the existing world checkpoint. Both permitted paths must
  // preserve the exact historical spoken lines and outcome without duplicates.
  const settled=await page.evaluate(()=>{const S=Game.__S;
   return {active:S.battles.filter(x=>!x.finished||!x.resolved).map(x=>x.status),events:S.events.filter(x=>x.canonicalNpcRound===true?x.canonicalNpcStage!=="complete":x.state!=="resolved").map(x=>x.state),vote:S.vote?.active===true,jailed:Object.keys(S.jailed||{}).length,victims:Object.keys(S.victimByRole||{}).length};
  });console.log(tree+" PERSONAL_SETTLED "+mode+" "+JSON.stringify(settled));
  assert.deepEqual(settled,{active:[],events:[],vote:false,jailed:0,victims:0});
  await page.evaluate(()=>window.addEventListener("pagehide",()=>{const S=Game.__S,key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name);const w=JSON.parse(localStorage.getItem(key)||"null");console.log("PERSONAL_PAGEHIDE "+JSON.stringify({capture:Game.OrdinaryWorld.captureStatus(),dirty:w?.dirty,checkpoint:!!w?.checkpoint}));}));
  await page.reload({waitUntil:"domcontentloaded"});
  const recovery=page.locator("#ordinaryWorldRecoveryNotice");
  if(await recovery.count())throw Error("unexpected recovery after a fully settled personal battle: "+await recovery.innerText());
  try{await normal(page);}catch(e){if(await recovery.count())throw Error("unexpected settled recovery: "+await recovery.innerText());throw e;}
  let restored=null;
  for(let i=0;i<15&&!restored;i++){await page.clock.runFor(1000);restored=await page.evaluate(id=>{
   const b=Game.__S.battles.find(x=>x.id===id),live=[...document.querySelectorAll("#chatLog .inlineNpcChatDuel")].filter(x=>x.dataset.inlineNpcDuel===id),archived=[...document.querySelectorAll("#chatLog [data-archived-ordinary-duel]")].filter(x=>x.dataset.archivedOrdinaryDuel===id);
   if(live.length+archived.length!==1)return null;const row=Game.OrdinaryHistory.forState(Game.__S).read().rows.find(x=>x.id===id);return {row,live:live.length,archived:archived.length,version:b?.localDraftExchange?.rulesVersion,actualResult:b?.result,choices:b?.crowd?.voters,mePoints:Game.__S.me.points,npcPoints:b?Game.__S.players[b.opponentId]?.points:null,liveLines:live[0]?[...live[0].querySelectorAll(".localDraftTurns .localDraftBubble p")].map(x=>x.textContent):null};
  },id);}
  assert.ok(restored,"one restored card required");assert.equal(restored.row.result,result.result);assert.deepEqual(restored.row.lines,result.sequence);assert.equal(restored.version,"tactical_v1");assert.equal(restored.actualResult,result.result);assert.deepEqual(restored.choices,result.choices);assert.equal(restored.mePoints,result.mePoints);assert.equal(restored.npcPoints,result.npcPoints);if(restored.live){assert.equal(restored.version,"tactical_v1");assert.deepEqual(restored.liveLines,result.sequence.map(x=>x[2]));}
  assert.deepEqual(errors,[]);console.log(tree+" PERSONAL_STYLE_JUDGES_RELOAD");
 }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
}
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

async function runEventCase(browser,tree){
 const server=serve(tree);await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const origin="http://127.0.0.1:"+server.address().port,context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
 await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 try{
  const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.clock.install();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});await normal(page);
  await controlledPairAndChoices(page,[0,1,2,0],"y");const e=await waitNewRound(page,"DRAW",null);assert.equal(e.stage,"voting");await showRows(page,e.id,5);
  const selected=await page.evaluate(id=>{const x=Game.__S.events.find(x=>x.id===id);return {version:x.crowd.ordinaryStyleJudgesVersion,a:x.canonicalFinalState.commits.A.selection,b:x.canonicalFinalState.commits.B.selection};},e.id);
  assert.equal(selected.version,"ordinary_style_v1");assert.equal(selected.a.attackType,"N");assert.equal(selected.b.attackType,"T");
  let terminal=null;for(let i=0;i<65&&!terminal;i++){await page.clock.runFor(1000);terminal=await page.evaluate(id=>{const x=Game.__S.events.find(x=>x.id===id);return x.canonicalLocalTerminal?{stage:x.canonicalNpcStage,result:x.canonicalLocalTerminal.recognizedOutcome,votes:x.crowd.voters}:null;},e.id);}
  assert.ok(terminal);assert.equal(terminal.stage,"complete");assert.equal(Object.keys(terminal.votes).length,7);
  assert.equal(terminal.votes.npc_hot,"a");assert.equal(terminal.votes.npc_meme,"b");assert.equal(terminal.votes.npc_veteran,"b");
  await showRows(page,e.id,6);assert.deepEqual(errors,[]);console.log(tree+" NPC_STYLE_JUDGES_VISIBLE");
 }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});try{
 for(const tree of ["docs","AsyncScene/Web"]){await runCase(browser,tree,"authored");await runEventCase(browser,tree);}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});

