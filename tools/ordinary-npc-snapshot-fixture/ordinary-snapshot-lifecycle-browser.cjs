"use strict";
// Browser fixture for the fictional ordinary-world contract only.
// Does not read/write the real game, actual player profiles or any other site.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http"),vm=require("node:vm");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,"../..");
const key="fictional-ordinary-world-v1";
const ordinaryModules=["data.js","conflict/local-draft-duel.js","conflict/conflict-core.js","conflict/conflict-economy.js","conflict/conflict-api.js"];
function completedFiction(){
 const state={me:{id:"me",name:"Сосед",influence:3,points:10,wins:0,winsSinceInfluence:0},rep:5,
  players:{npc_1:{id:"npc_1",npc:true,role:"crowd",name:"Книголюб",points:10,influence:3},npc_2:{id:"npc_2",npc:true,role:"crowd",name:"Соседка",points:10,influence:3}},
  chat:[{id:"message-one",speakerId:"npc_1",name:"Книголюб",text:"Обычная реплика",t:"12:00",sourceTag:"ambient_npc_chat"}],
  battles:[{id:"battle-one",opponentId:"npc_1",fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack",localChatAnchor:{messageId:"message-one",targetId:"npc_1"}}]};
 const Game={__S:state,UI:{}},ctx={Game,console:{log(){},warn(){},error(){}},setTimeout(){return 1;},clearTimeout(){},URLSearchParams};
 ctx.window=ctx;vm.createContext(ctx);
 for(const name of ordinaryModules)vm.runInContext(fs.readFileSync(path.join(root,"docs",name),"utf8"),ctx,{filename:name});
 assert.equal(Game.Conflict.commitLocalDraftExchange("battle-one",2,0).ok,true);
 const second={id:"battle-two",opponentId:"npc_2",fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack",localChatAnchor:{messageId:"aged-out",targetId:"npc_2"}};
 state.battles.push(second);
 assert.equal(Game.Conflict.commitLocalDraftExchange("battle-two",0,2).ok,true);
 assert.equal(state.battles[0].result,"win");assert.equal(second.result,"lose");
 return JSON.parse(JSON.stringify(state));
}
const pageContent='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fictional snapshot fixture</title><div id="chatLog" style="height:420px;overflow:auto"></div><div id="battlesBlock" hidden><span id="battleCount">0</span><div id="battlesBody"></div></div><script type="module">import * as api from "/ordinary-snapshot-contract.mjs";window.snapshotAPI=api;</script>';
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,"http://127.0.0.1").pathname;
 if(pathname==="/")return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}).end(pageContent);
 if(pathname==="/ordinary-snapshot-contract.mjs")return res.writeHead(200,{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-store"}).end(fs.readFileSync(path.join(__dirname,"ordinary-snapshot-contract.mjs")));
 res.writeHead(404).end();
});
async function restoreFixture(page){
 await page.waitForFunction(()=>!!window.snapshotAPI);
 return page.evaluate(key=>window.snapshotAPI.resumeOrdinaryFixture(localStorage,key),key);
}
async function mountOrdinaryChat(page,state){
 await page.addStyleTag({path:path.join(root,"docs/ui/ui-local-draft-duel.css")});
 await page.evaluate(state=>{
  state.flags={battlesSize:"medium"};
  window.Game={__S:state,UI:{S:state,$:id=>document.getElementById(id),escapeHtml:s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]),nameHTMLWithPill:s=>String(s??""),isDevBalanceEnabled:()=>true,requestRenderAll(){}},Data:{t:k=>k}};
 },state);
 for(const name of ["conflict/local-draft-duel.js","ui/ui-chat.js","ui/ui-local-draft-duel.js","ui/ui-battles.js"])await page.addScriptTag({path:path.join(root,"docs",name)});
 await page.evaluate(()=>{Game.UI.__renderAllRunning=true;try{Game.UI.renderChatSmart();Game.UI.renderBattles();}finally{Game.UI.__renderAllRunning=false;}});
}
(async()=>{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const origin="http://127.0.0.1:"+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});
  const world=completedFiction();
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  await context.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  try{
   const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.goto(origin+"/");
   assert.equal((await restoreFixture(page)).kind,"missing");
   const payload=await page.evaluate(({key,world})=>snapshotAPI.writeOrdinaryFixture(localStorage,key,world),{key,world});
   assert.ok(payload);
   for(let i=0;i<2;i++){
    await page.reload();
    const resumed=await restoreFixture(page);
    assert.equal(resumed.kind,"ready");assert.equal(resumed.state.battles.length,2);
    assert.equal(resumed.state.me.points,world.me.points);assert.equal(resumed.state.me.wins,world.me.wins);assert.equal(resumed.state.rep,world.rep);
    for(const battle of world.battles){
      const row=resumed.state.battles.find(b=>b.id===battle.id);assert.ok(row);
      assert.deepEqual(row.localDraftExchange.sequence,battle.localDraftExchange.sequence);
    }
    await mountOrdinaryChat(page,resumed.state);
    assert.equal(await page.locator("#chatLog .localDraftResult").count(),2);
    assert.equal(await page.locator("#chatLog .inlineDuelNotice").count(),2);
    for(const battle of world.battles){
     const host=page.locator('#chatLog .inlineNpcChatDuel[data-inline-npc-duel="'+battle.id+'"]');
     const heading=host.locator(".localDraftResult h3");
     const npc=world.players[battle.opponentId];
     const expected=battle.result==="win"?"Победитель боя: Сосед":battle.result==="lose"?"Победитель боя: "+npc.name:"Бой закончился вничью";
     assert.equal(await heading.innerText(),expected);
     assert.deepEqual(await host.locator(".localDraftTurns .localDraftBubble p").allTextContents(),battle.localDraftExchange.sequence.map(row=>row[2]));
     const link=page.locator('#chatLog .inlineDuelNotice[href="#chat-duel-result-'+battle.id+'"]');
     await link.click();
     assert.equal(await heading.evaluate(el=>document.activeElement===el),true);
    }
    for(const npcId of Object.keys(world.players))assert.equal(resumed.state.players[npcId].points,world.players[npcId].points);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),payload);
   }
   const empty={me:{id:"me",name:"Сосед",points:10,wins:0,influence:3},rep:5,players:Object.fromEntries(Object.entries(world.players).map(([id,p])=>[id,{...p,points:10}])),chat:[],battles:[]};
   await page.evaluate(({key,empty})=>snapshotAPI.startNewOrdinaryFixture(localStorage,key,empty),{key,empty});
   await page.reload();
   const reset=await restoreFixture(page);assert.equal(reset.kind,"ready");assert.deepEqual(reset.state.battles,[]);assert.deepEqual(reset.state.chat,[]);
   await mountOrdinaryChat(page,reset.state);
   assert.equal(await page.locator("#chatLog .localDraftResult").count(),0);
   assert.equal(await page.locator("#chatLog .inlineDuelNotice").count(),0);
   assert.equal(reset.state.me.points,10);assert.equal(reset.state.me.wins,0);assert.equal(reset.state.rep,5);
   assert.ok(Object.values(reset.state.players).every(npc=>npc.points===10));
   assert.deepEqual(errors,[]);
   console.log("FICTIONAL_ORIGIN_LOCALSTORAGE_TWO_RELOADS_AND_EXPLICIT_RESET_PASS");
  }finally{await context.close();}
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
