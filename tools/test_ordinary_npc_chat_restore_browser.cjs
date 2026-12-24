"use strict";
const assert=require("node:assert/strict"),path=require("node:path");
const root=process.env.POLEMIA_REPO || path.resolve(__dirname,"..");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright");
const executablePath=process.env.CHROMIUM || undefined;
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true});
 try{
  for(const tree of ["docs","AsyncScene/Web"]) for(const width of [320,390,900]){
   const context=await browser.newContext({viewport:{width,height:844},hasTouch:width<500,serviceWorkers:"block"});
   await context.route("**/*",route=>route.abort());
   try{
    const page=await context.newPage(); const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><main id="app"><div id="chatLog" style="height:420px;overflow:auto"></div><div id="battlesBlock" hidden><span id="battleCount">0</span><div id="battlesBody"></div></div></main>');
    await page.addStyleTag({path:path.join(root,tree,"ui/ui-local-draft-duel.css")});
    await page.evaluate(()=>{
     const fixture={id:"npc-fixture",fromThem:false,opponentId:"npc_fixture",localDraftMode:"two-role-v1",status:"finished",finished:true,resolved:true,result:"win",localChatAnchor:{messageId:"original",targetId:"npc_fixture"}};
     const npc={id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd"};
     const chat=[{id:"original",speakerId:npc.id,name:npc.name,text:"Первая обычная реплика",t:"12:00"}];
     for(let n=1;n<=30;n++)chat.push({id:"message-"+n,speakerId:npc.id,name:npc.name,text:"Обычная реплика "+n,t:"12:01"});
     const state={chat,battles:[fixture],players:{[npc.id]:npc},me:{id:"me",name:"Сосед",points:10,wins:1},rep:5,flags:{battlesSize:"medium"}};
     window.Game={__S:state,UI:{S:state,$:id=>document.getElementById(id),escapeHtml:s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]),nameHTMLWithPill:s=>String(s??""),isDevBalanceEnabled:()=>true,requestRenderAll(){}},Data:{t:k=>k}};
     window.renderPair=()=>{Game.UI.__renderAllRunning=true;try{Game.UI.renderChatSmart();Game.UI.renderBattles();}finally{Game.UI.__renderAllRunning=false;}};
    });
    for(const name of ["conflict/local-draft-duel.js","ui/ui-chat.js","ui/ui-local-draft-duel.js","ui/ui-battles.js"])await page.addScriptTag({path:path.join(root,tree,name)});
    await page.evaluate(()=>{Game.__S.battles[0].localDraftExchange=Game.LocalDraftDuel.reveal(2,0,false);window.renderPair();});
    const result=page.locator("#chatLog .localDraftResult"),link=page.locator("#chatLog .inlineDuelNotice");
    assert.equal(await result.count(),1);assert.equal(await link.count(),1);
    const expected="Победитель боя: Сосед";
    assert.equal(await result.locator("h3").innerText(),expected);
    const initial=await page.evaluate(()=>JSON.stringify({battle:Game.__S.battles[0],me:Game.__S.me,rep:Game.__S.rep}));
    await link.click();
    assert.equal(await page.evaluate(()=>document.activeElement?.tagName),"H3");
    await page.getByRole("button",{name:"Свернуть бой"}).click();
    assert.equal(await result.locator("h3").isVisible(),true);
    assert.equal(await page.locator("#chatLog .localDraftTurns").isVisible(),false);
    await page.getByRole("button",{name:"Развернуть бой"}).click();
    assert.equal(await page.locator("#chatLog .localDraftTurns .localDraftBubble").count(),4);
    for(let i=0;i<2;i++){
     await page.evaluate(i=>{Game.__S.chat.push({id:"new-"+i,speakerId:"npc_fixture",name:"Книголюб",text:"Новое обычное сообщение",t:"12:02"});window.renderPair();},i);
     assert.equal(await result.count(),1);assert.equal(await link.count(),1);assert.equal(await result.locator("h3").innerText(),expected);
    }
    assert.equal(await page.evaluate(()=>JSON.stringify({battle:Game.__S.battles[0],me:Game.__S.me,rep:Game.__S.rep})),initial);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"no whole-page horizontal overflow");
    await page.evaluate(()=>{Game.__S.battles=[];Game.UI.renderChatSmart();Game.UI.renderBattles();});
    assert.equal(await result.count(),0);assert.equal(await link.count(),0);assert.deepEqual(errors,[]);
    // Ordinary source-defined event link fixture. No live game/player data.
    await page.evaluate(()=>{
     const id="ordinary_61__62",old="ordinary_61__63";
     Game.__S.events=[{id,type:"ordinary",category:"ordinary"}];
     Game.__S.chat=[
      {id:"current-event-msg",name:"Система",text:"Действующее событие",t:"12:03",isSystem:true,eventId:id,action:"event"},
      {id:"aged-event-msg",name:"Система",text:"Старое событие",t:"12:04",isSystem:true,eventId:old,action:"event"}
     ];
     window.eventNav=[];
     Game.UI.openEventsPanel=()=>eventNav.push("open");
     Game.UI.selectEvent=id=>eventNav.push(id);
     Game.UI.scrollToEvent=id=>eventNav.push("scroll:"+id);
     Game.UI.renderChatSmart();
    });
    const current=page.locator('[data-msg-id="current-event-msg"]');
    const aged=page.locator('[data-msg-id="aged-event-msg"]');
    const eventButton=current.getByRole("button",{name:"К событию"});
    const agedStatus=aged.getByRole("status");
    assert.equal(await eventButton.count(),1);
    assert.equal(await aged.getByRole("button",{name:"К событию"}).count(),0);
    assert.equal(await agedStatus.innerText(),"Событие больше недоступно");
    assert.ok((await aged.innerText()).includes("Старое событие"));
    await eventButton.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    const navigation=["open","ordinary_61__62","scroll:ordinary_61__62"];
    assert.deepEqual(await page.evaluate(()=>eventNav),[...navigation,...navigation]);
    await eventButton.click();
    assert.deepEqual(await page.evaluate(()=>eventNav),[...navigation,...navigation,...navigation]);
    await aged.click();await aged.click();
    assert.deepEqual(await page.evaluate(()=>eventNav),[...navigation,...navigation,...navigation]);
    await eventButton.focus();
    await page.evaluate(()=>{Game.__S.events=[];});
    await page.keyboard.press("Enter");
    const currentStatus=current.getByRole("status");
    assert.equal(await currentStatus.innerText(),"Событие больше недоступно");
    assert.equal(await eventButton.count(),0);
    assert.equal(await currentStatus.evaluate(el=>document.activeElement===el),true);
    assert.deepEqual(await page.evaluate(()=>eventNav),[...navigation,...navigation,...navigation]);
    await page.evaluate(()=>{Game.__S.events=[{id:"ordinary_61__62",type:"ordinary",category:"ordinary"}];Game.UI.renderChatSmart();});
    assert.equal(await eventButton.count(),1);
    assert.equal(await current.getByRole("status").count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log(tree+" "+width+"px ordinary event link fixture PASS");
    console.log(tree+" "+width+"px browser fixture PASS");
   }finally{await context.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
