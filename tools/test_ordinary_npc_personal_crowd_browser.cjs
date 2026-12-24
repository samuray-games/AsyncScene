"use strict";
// Normal full game entry, either personal tie or authored decisive exchange, real local NPC crowd and historical card after reload.
// Only reads the fictional game state created by the application's own normal UI.
// No test/onboarding flags or state injection, no external requests and no real accounts.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,"..");
const authored=process.env.POLEMIA_TEST_AUTHORED==="1";
const reaction=process.env.POLEMIA_TEST_REACTION==="1";
const ownText="Давай обсудим то, что произошло.";
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8",".ico":"image/x-icon",".png":"image/png",".svg":"image/svg+xml"};
function serve(tree){
 const base=path.resolve(root,tree);
 return http.createServer((req,res)=>{
   let pathname;
   try{pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);}catch(_){return res.writeHead(400).end();}
   if(pathname==="/AsyncScene/")pathname="/AsyncScene/index.html";
   if(!pathname.startsWith("/AsyncScene/"))return res.writeHead(404).end();
   const relative=pathname.slice("/AsyncScene/".length);
   const file=path.resolve(base,relative);
   if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
   fs.readFile(file,(err,bytes)=>{
    if(err)return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":(relative==="ordinary-history.mjs"?"text/javascript; charset=utf-8":mime[path.extname(file)])||"application/octet-stream","Cache-Control":"no-store"});
    res.end(bytes);
   });
 });
}
async function observeOrdinaryArchiveOwner(page,tree,phase){
 const snapshot=await page.evaluate(()=>{
  const S=Game.__S;let config=null,configReadFailed=false,nickname=null,storageReadFailed=false,storageMethods=false,encoded=false;
  try{config=Game.SocialConfig?.read?.()??null;}catch(_){configReadFailed=true;}
  try{storageMethods=typeof localStorage.getItem==="function"&&typeof localStorage.setItem==="function";nickname=localStorage.getItem("AsyncScene_direct_default_nickname_v1");}catch(_){storageReadFailed=true;}
  try{if(typeof nickname==="string")encoded=typeof encodeURIComponent(nickname)==="string";}catch(_){}
  return {ownerPresent:!!Game.OrdinaryHistory?.forState?.(S),configReadFailed,configEnabled:config?.enabled??null,configReason:config?.reason??null,
    flagsStarted:S?.flags?.started===true,isStarted:S?.isStarted===true,historicDemo:S?.flags?.stage715Demo===true,
    nicknameNonempty:typeof nickname==="string"&&nickname.length>0,nicknameMatches:S?.me?.name===nickname,
    storageReadFailed,storageMethods,encoded,uiStateIsCanonical:Game.UI?.S===S};
 }).catch(()=>({diagnosticUnavailable:true}));
 console.log("ORDINARY_ARCHIVE_OWNER",tree,phase,JSON.stringify(snapshot));
}
async function enterNormal(page){
 await page.waitForFunction(()=>typeof window.Game?.UI?.renderChatSmart==="function"&&typeof window.Game?.UI?.renderBattles==="function",null,{timeout:15000});
 const already=await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true);
 if(!already){
  const start=page.locator("#btnStart");
  await start.waitFor({state:"visible",timeout:12000});
  await start.click();
 }
 await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});
 // A distinct historical lesson must never be activated by this test.
 assert.equal(await page.evaluate(()=>Game.__S?.flags?.stage715Demo===true),false,"ordinary game, not historic onboarding");
 await page.locator("#chatLog").waitFor({state:"visible",timeout:12000});
}
async function waitOrdinaryWorld(page){
 await page.waitForFunction(()=>{
  const state=Game.__S;
  const live=state?.flags?.started===true||state?.isStarted===true;
  const normalResidents=Object.values(state?.players||{}).some(p=>p?.npc===true&&p.role==="crowd");
  return live&&normalResidents&&!Game.UI.__renderAllRunning&&!Game.UI.__renderQueued&&
    document.querySelectorAll("#chatLog .bubble").length>0;
 },null,{timeout:60000,polling:500});
}
async function observedResult(page,battleId){
 return page.evaluate(id=>{
  const battle=(Game.__S?.battles||[]).find(row=>String(row?.id)===id);
  const resultEls=[...document.querySelectorAll("#chatLog .localDraftResult")].filter(el=>el.id==="chat-duel-result-"+id);
  const host=[...document.querySelectorAll("#chatLog .inlineNpcChatDuel")].find(el=>el.dataset.inlineNpcDuel===id);
  const resultEl=resultEls[0];
  const visibleResult=resultEl?.getBoundingClientRect();
  if(!battle)return {kind:resultEls.length?"ORPHAN_CARD":"MISSING_BATTLE"};
  if(!battle.localDraftExchange||!battle.finished||!battle.resolved)return {kind:"UNFINISHED_BATTLE"};
  return {kind:resultEls.length===1&&visibleResult?.width&&visibleResult?.height?"COMPLETE_CARD":"MISSING_OR_DUPLICATE_CARD",
   id:String(battle.id),opponentId:String(battle.opponentId),verdict:battle.result,mechanical:battle.localDraftExchange.verdict,
   voteRows:Object.entries(battle.crowd?.voters||{}),opponentRole:Game.__S.players[battle.opponentId]?.role,
   crowdVotersOrdinary:Object.keys(battle.crowd?.voters||{}).every(id=>id!==battle.opponentId&&id!=="me"&&Game.__S.players[id]?.role==="crowd"),
   sequence:battle.localDraftExchange.sequence,
   heading:resultEl?.querySelector("h3")?.textContent||null,
   renderedTexts:[...(host?.querySelectorAll(".localDraftTurns .localDraftBubble p")||[])].map(el=>el.textContent),
   points:Game.__S?.me?.points??null,wins:Game.__S?.me?.wins??null,rep:Game.__S?.rep??null,
   cardCount:resultEls.length};
 },battleId);
}
function checkResult(result){
 assert.equal(result.kind,"COMPLETE_CARD");
 assert.equal(result.sequence.length,4);
 assert.deepEqual(result.renderedTexts,result.sequence.map(step=>step[2]));
 assert.ok(result.heading);
}
async function observedStableAfterReload(page,battleId){
 await waitOrdinaryWorld(page);
 // Observe over a bounded window after ordinary runtime and residents are ready.
 // This is not proof about all possible future asynchronous restorations.
 let observations=[];
 for(let i=0;i<10;i++){
   observations.push(await observedResult(page,battleId));
   if(i<9)await new Promise(resolve=>setTimeout(resolve,500));
 }
 const kinds=observations.map(row=>row.kind);
 const last=observations.at(-1);
 if(kinds.every(k=>k==="MISSING_BATTLE"))return {kind:"NOT_RESTORED_DURING_OBSERVATION"};
 if(kinds.slice(-3).every(k=>k===last.kind)&&last.kind==="COMPLETE_CARD")return last;
 if(kinds.every(k=>k==="MISSING_OR_DUPLICATE_CARD"))return {kind:"BATTLE_PRESENT_CARD_MISSING"};
 return {kind:"INCONCLUSIVE",observedKinds:[...new Set(kinds)]};
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});
 try{
 for(const tree of ["docs","AsyncScene/Web"]){
  const server=serve(tree);
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const origin="http://127.0.0.1:"+server.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
   // Standard entry point, no query parameters. Clean disposable browser context.
   await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});
   await enterNormal(page);
   await waitOrdinaryWorld(page);
   await observeOrdinaryArchiveOwner(page,tree,"entry");
   const handle=await page.waitForFunction(()=>{
    const state=Game.__S;
    const bubbles=[...document.querySelectorAll("#chatLog .bubble[data-msg-id][data-speaker-id]")];
    for(const el of bubbles){
     const id=el.dataset.speakerId,p=state?.players?.[id],m=(state?.chat||[]).find(row=>String(row?.id)===el.dataset.msgId&&String(row?.speakerId)===id);
     if(!m||m.eventId||m.battleId||m.action!=null||m.sourceTag==="local_draft_invite")continue;
     if(m.sourceTag&&m.sourceTag!=="ambient_npc_chat"&&m.sourceTag!=="player_reaction")continue;
     if(p?.npc===true&&p.role==="crowd"&&Game.UI.canStartOrdinaryNpcChatChallenge?.(id)){
      const r=el.getBoundingClientRect();
      if(r.width>0&&r.height>0)return {id:String(id),messageId:String(el.dataset.msgId)};
     }
    }return false;
   },null,{timeout:60000,polling:500});
   const cue=await handle.jsonValue();
   // Use CSS escaped IDs generated by the local app, and click through the actual ordinary chat UI.
   const selector=await page.evaluate(({id,messageId})=>"#chatLog .bubble[data-speaker-id="+CSS.escape(id)+"][data-msg-id="+CSS.escape(messageId)+"]",cue);
   const target=page.locator(selector).first();
   await target.click();
   const confirm=page.locator('[data-chat-challenge-action="confirm"]');
   await confirm.waitFor({state:"visible",timeout:5000});await confirm.click();
   const battleHandle=await page.waitForFunction(({id,messageId})=>{
     const battle=(Game.__S?.battles||[]).find(row=>row?.localDraftMode==="two-role-v1"&&row.fromThem===false&&String(row.opponentId)===id&&row.localChatAnchor?.messageId===messageId);
     return battle?String(battle.id):false;
   },cue,{timeout:10000});
   const battleId=await battleHandle.jsonValue();
   assert.ok(battleId);
   const ordinaryRoute=await page.evaluate(id=>{const b=Game.__S.battles.find(row=>String(row.id)===id);return {weak:b?.opponentId==="npc_weak",historic:Game.__S.flags?.stage715Demo===true,tutorialActive:Game.Stage715Demo?.getState?.()?.active===true,tutorialMarked:b?.meta?.stage715FirstIndependentBattle===true};},battleId);
   assert.equal(ordinaryRoute.historic,false,"ordinary challenge must not set old tutorial flag");
   assert.equal(ordinaryRoute.tutorialActive,false,"ordinary challenge must not activate old tutorial");
   assert.equal(ordinaryRoute.tutorialMarked,false,"ordinary challenge must not mark a tutorial battle");
   console.log(tree+" ORDINARY_CHALLENGE_ROUTE",JSON.stringify(ordinaryRoute));
   const hostSelector=await page.evaluate(id=>"#chatLog .inlineNpcChatDuel[data-inline-npc-duel="+CSS.escape(id)+"]",battleId);
   const host=page.locator(hostSelector);
   await host.waitFor({state:"visible",timeout:10000});
   const card=host.locator(".localDraftCard");
   await card.locator(".isPick .localDraftChoices").nth(0).locator("button").nth(authored?2:0).click();
   await card.locator(".isPick .localDraftChoices").nth(1).locator("button").first().click();
   if(authored){
    await card.locator(".isPick .localDraftPreview").first().click();
    const editor=card.locator(".localDraftPhraseEditor");
    await editor.fill(ownText);await editor.press("Enter");
    assert.equal(await card.locator(".isPick .localDraftPreview").first().textContent(),ownText);
   }
   await card.getByRole("button",{name:"Раскрыть бой"}).click();
   await host.locator(".localDraftResult").waitFor({state:"visible",timeout:10000});
   await host.getByRole("heading",{name:"Толпа решает",exact:true}).waitFor({state:"visible",timeout:10000});
   assert.equal(await page.getByText("Спор завершён",{exact:false}).count(),0,"pending crowd is not a finished notice");
   await page.waitForFunction(id=>Game.__S.battles.some(b=>String(b.id)===id&&b.finished&&b.resolved),battleId,{timeout:75000,polling:250});
   const before=await observedResult(page,battleId);
   assert.equal(before.mechanical,authored?"win":"draw");
   if(authored)assert.equal(before.sequence[0][2],ownText);
   assert.equal(before.opponentRole,"crowd");
   assert.equal(before.crowdVotersOrdinary,true);
   assert.equal(before.voteRows.length,7,"normal ordinary crowd supplies seven actual voters");
   const meVotes=before.voteRows.filter(([,side])=>side==="a").length, npcVotes=before.voteRows.length-meVotes;
   assert.equal(before.verdict,meVotes>npcVotes?"win":meVotes<npcVotes?"lose":"draw");
   assert.equal(await host.locator(".localDraftCrowdTally").textContent(),"Толпа: Я "+meVotes+" · "+await page.evaluate(id=>Game.__S.players[Game.__S.battles.find(b=>String(b.id)===id).opponentId]?.name,battleId)+" "+npcVotes);
   checkResult(before);
   assert.equal(before.cardCount,1);
   assert.deepEqual(errors,[]);
   console.log(tree+(authored?" NORMAL_ORDINARY_AUTHORED_CROWD_DECIDED":" NORMAL_ORDINARY_PERSONAL_CROWD_DECIDED"));
   // Ordinary runtime owns capture; this test never writes a prepared record.
   await observeOrdinaryArchiveOwner(page,tree,"terminal");
   try {
    await page.waitForFunction(id=>Game.OrdinaryHistory.forState(Game.__S)?.read().rows.some(row=>row.id===id),battleId,{timeout:10000});
   } catch(error) {
    await observeOrdinaryArchiveOwner(page,tree,"failure");
    // Record only structural state from this fictional disposable browser if the
    // existing real archive assertion fails. Never force capture or retry it.
    const diagnostic=await page.evaluate(id=>{
      const S=Game.__S, owner=Game.OrdinaryHistory?.forState?.(S), archived=owner?.read?.();
      const projected=Game.Conflict?.readOrdinaryLocalDraftCardHistory?.();
      const targetProjection=Game.Conflict?.readOrdinaryLocalDraftCardHistory?.(id);
      return {ownerPresent:!!owner,archiveKind:archived?.kind??null,archivedTarget:!!archived?.rows?.some(r=>String(r.id)===id),
        projectionKind:projected?.kind??null,targetProjectionKind:targetProjection?.kind??null,projectedTarget:projected?.cards?.some(r=>String(r.id)===id&&r.finished&&r.resolved)===true,
        profileMatches:S?.me?.name===localStorage.getItem("AsyncScene_direct_default_nickname_v1"),
        localDrafts:(S.battles||[]).filter(b=>b?.localDraftMode==="two-role-v1").map(b=>{
          const v=b.crowd, votes=Object.entries(v?.voters||{}), anchor=b.localChatAnchor, x=b.localDraftExchange;
          return {target:String(b.id)===id,fromThem:b.fromThem,status:b.status,finished:!!b.finished,resolved:!!b.resolved,
            anchorPresent:!!anchor,anchorMatches:anchor?.targetId===b.opponentId,opponentRole:S.players?.[b.opponentId]?.role,
            mechanical:x?.verdict??null,result:b.result??null,authored:x?.authoredText===true,crowdDecided:v?.decided===true,
            voters:votes.length,allVotersEligible:votes.every(([voter,side])=>voter!=="me"&&voter!==b.opponentId&&v?.votersIds?.includes(voter)&&["a","b"].includes(side)),
            winnerMatches:b.result==="win"?v?.winnerId==="me":b.result==="lose"?v?.winnerId===b.opponentId:v?.winnerId==null};
        })};
    },battleId).catch(()=>({diagnosticUnavailable:true}));
    console.error("ORDINARY_HISTORY_FAILURE_STATE",JSON.stringify(diagnostic));
    throw error;
   }
   assert.equal(await page.locator("#chatLog [data-archived-ordinary-duel]").count(),0);
   if(reaction){
    // One deterministic NPC selection in the disposable fixture. The real
    // ordinary player chat send, scheduler, reaction and visible chat are used.
    const fixture=await page.evaluate(id=>{
      const b=Game.__S.battles.find(row=>String(row.id)===id),npc=Game.__S.players[b.opponentId];
      const previous=Game.NPC.pickReactingNpc, speech=Game.NPCSpeech.generateRuntimeNpcLine;
      window.__ordinaryReactionFixture={seen:[],npcId:npc.id,restore:()=>{Game.NPC.pickReactingNpc=previous;Game.NPCSpeech.generateRuntimeNpcLine=speech;}};
      const oldIds=(Game.__S.chat||[]).filter(m=>m.sourceTag==="player_reaction"&&m.speakerId===npc.id).map(m=>String(m.id));
      Game.NPC.pickReactingNpc=()=>{Game.NPC.pickReactingNpc=previous;return npc;};
      Game.NPCSpeech.generateRuntimeNpcLine=function(ctx,fallback){const line=speech.call(this,ctx,fallback);if(ctx.source==="battle_reply")window.__ordinaryReactionFixture.seen.push({block:ctx.block,line});return line;};
      return {npcId:npc.id,oldIds};
    },battleId);
    try{
      await page.locator("#chatInput").fill("Что теперь?");await page.locator("#btnSend").click();
      const response=await page.waitForFunction(({npcId,oldIds})=>{
        const row=(Game.__S.chat||[]).find(m=>m.sourceTag==="player_reaction"&&m.speakerId===npcId&&!oldIds.includes(String(m.id)));
        if(!row)return false;const visible=[...document.querySelectorAll("#chatLog .bubble[data-msg-id]")].find(e=>e.dataset.msgId===String(row.id));
        if(!visible||!visible.getBoundingClientRect().height)return false;
        return {text:row.text,visible:visible.textContent,seen:window.__ordinaryReactionFixture.seen};
      },fixture,{timeout:10000});
      const observed=await response.jsonValue();const expected={win:"defeat",lose:"victory",draw:"neutral"}[before.verdict];
      assert.ok(observed.seen.some(r=>r.block===expected&&r.line&&observed.text.toLowerCase().includes(r.line.toLowerCase())&&observed.visible.toLowerCase().includes(r.line.toLowerCase())),"existing generated outcome reaction reached actual visible chat");
      console.log(tree+" ORDINARY_NPC_RESULT_REACTION_VISIBLE_PASS");
    }finally{await page.evaluate(()=>window.__ordinaryReactionFixture?.restore?.());}
   }
   await page.reload({waitUntil:"domcontentloaded"});await enterNormal(page);
   await waitOrdinaryWorld(page);
   const archived=page.locator("#chatLog [data-archived-ordinary-duel]").filter({hasText:"Прошлый спор"});
   const archivedId=await page.evaluate(id=>[...document.querySelectorAll("#chatLog [data-archived-ordinary-duel]")].filter(e=>e.dataset.archivedOrdinaryDuel===id).length,battleId);
   assert.equal(archivedId,1);
   const after=await page.evaluate(id=>{
    const el=[...document.querySelectorAll("#chatLog [data-archived-ordinary-duel]")].find(e=>e.dataset.archivedOrdinaryDuel===id);
    const row=Game.OrdinaryHistory.forState(Game.__S)?.read().rows.find(r=>r.id===id);
    return {row,summary:el.querySelector("summary").textContent,lines:[...el.querySelectorAll("p")].slice(1).map(p=>p.textContent),active:Game.__S.battles.some(b=>String(b.id)===id),liveCards:document.querySelectorAll("#chatLog [data-inline-npc-duel]").length};
   },battleId);
   assert.equal(after.row.result,before.verdict);
   assert.deepEqual(after.row.lines,before.sequence);
   assert.equal(after.active,false,"historical presentation is not an active battle");
   assert.deepEqual(after.lines, before.sequence.map(([side,role,phrase])=>(side==="me"?"Я":after.row.npcName)+" · "+role+": "+phrase));
   await page.evaluate(id=>{const row=[...document.querySelectorAll("#chatLog [data-archived-ordinary-duel]")].find(e=>e.dataset.archivedOrdinaryDuel===id);row.open=true;Game.UI.renderChatSmart();},battleId);
   assert.equal(await page.evaluate(id=>[...document.querySelectorAll("#chatLog [data-archived-ordinary-duel]")].find(e=>e.dataset.archivedOrdinaryDuel===id)?.open,battleId),true);
   const title=before.verdict==="win"?"Победа":before.verdict==="lose"?"Поражение":"Ничья";
   assert.equal(after.summary,"Прошлый спор с "+after.row.npcName+": "+title);
   console.log(tree+(authored?" ORDINARY_AUTHORED_CROWD_RESULT_RELOAD_PASS":" ORDINARY_PERSONAL_CROWD_RESULT_RELOAD_PASS"));
   assert.deepEqual(errors,[]);
  }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
