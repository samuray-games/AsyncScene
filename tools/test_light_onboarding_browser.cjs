"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const root=path.resolve(__dirname,"..");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png",".svg":"image/svg+xml",".ico":"image/x-icon"};
function serve(tree){
 const base=path.resolve(root,tree);
 return http.createServer((req,res)=>{
  const pathname=new URL(req.url,"http://127.0.0.1").pathname;
  if(!pathname.startsWith("/AsyncScene/"))return res.writeHead(404).end();
  const file=path.resolve(base,pathname==="/AsyncScene/"?"index.html":pathname.slice("/AsyncScene/".length));
  if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
  fs.readFile(file,(e,b)=>{if(e)return res.writeHead(404).end();res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"});res.end(b);});
 });
}
const freshContext=async(browser,origin,old=false)=>{
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  window.lightObVisibleTimes={};window.lightObThinkingAt=null;
  new MutationObserver(()=>{
   for(const el of document.querySelectorAll('[data-msg-id^="light-ob-v1:"]')){
    const id=el.getAttribute("data-msg-id");if(!Object.hasOwn(window.lightObVisibleTimes,id))window.lightObVisibleTimes[id]=performance.now();
   }
   const status=document.querySelector('#lightObCard [role="status"]');
   if(window.lightObThinkingAt===null&&status?.textContent?.includes("Райхан думает на мгновение"))window.lightObThinkingAt=performance.now();
  }).observe(document,{childList:true,subtree:true});
 });
 if(old)await ctx.addInitScript(()=>{if(!localStorage.getItem("AsyncScene_direct_default_nickname_v1"))localStorage.setItem("AsyncScene_direct_default_nickname_v1","Кен");});
 return ctx;
};
const waitPhase=(p,phase)=>p.waitForFunction(phase=>Game?.__S?.progress?.lightOnboarding?.phase===phase,phase,{timeout:15000});
const row=(p,id)=>p.locator('[data-msg-id="light-ob-v1:'+id+'"]');
async function confirmFirstForm(page,explicit=false){
 const form=page.locator("#startScreen");await form.waitFor({state:"visible"});
 await page.locator("#nameInput").waitFor({state:"visible"});
 await page.locator("#startBirthYearPicker").waitFor({state:"visible"});
 await page.waitForFunction(()=>document.getElementById("btnStart")?.textContent?.trim());
 assert.equal(await page.evaluate(()=>Game.__S.flags.started===true||!!Game.__S.progress.lightOnboarding),false);
 assert.equal(await page.evaluate(()=>localStorage.getItem("AsyncScene_direct_default_nickname_v1")),null);
 if(explicit){
  await page.locator("#nameInput").fill("Fictional_form_player");
  assert.equal(await page.locator("#startBirthYearPicker").getAttribute("data-birth-year-value"),"90");
  await page.locator("#startBirthYear0Up").tap();
  for(let i=0;i<5;i++)await page.locator("#startBirthYear1Up").tap();
  assert.equal(await page.locator("#startBirthYearPicker").getAttribute("data-birth-year-value"),"05");
 }
 await page.locator("#btnStart").tap();
}
async function answer(page,text="Привет"){
 if(await page.locator("#btnSend").isDisabled()&&await page.evaluate(()=>!document.getElementById("app").hasAttribute("data-chat-focus")))await page.locator("#chatFocusToggle").tap();
 await page.waitForFunction(()=>document.getElementById("btnSend")?.disabled===false);
 await page.locator("#chatInput").fill(text);
 await page.locator("#btnSend").tap();
 await waitPhase(page,"challenge");
 await row(page,"challenge").waitFor({state:"visible"});
}
async function run(browser,tree){
 const server=serve(tree);await new Promise((ok,err)=>{server.once("error",err);server.listen(0,"127.0.0.1",ok);});
 const origin="http://127.0.0.1:"+server.address().port,url=origin+"/AsyncScene/?play=local";
 try{
 const ctx=await freshContext(browser,origin);
 try{
  const p=await ctx.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});
  await confirmFirstForm(p,true);
  await waitPhase(p,"greeting");
  assert.equal(await p.locator("#startScreen").isVisible(),false);
  assert.deepEqual(await p.evaluate(()=>({name:Game.__S.me.name,style:Game.Data.getUiProfile()})),{name:"Fictional_form_player",style:"zoomer"});
  const savedStyle=await p.evaluate(()=>{const raw=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(Game.__S.me.name)));return {style:raw.checkpoint.state.uiProfile,rawYear:Object.keys(raw.checkpoint.state).some(k=>/birth|year/i.test(k))};});
  assert.deepEqual(savedStyle,{style:"zoomer",rawYear:false});
  console.log(tree+" LIGHT_OB_EXPLICIT_FIRST_FORM_BROWSER_PASS");await row(p,"greeting").waitFor({state:"visible"});
  assert.ok(await row(p,"greeting").innerText().then(x=>x.includes("Райхан")));
  await row(p,"expand").waitFor({state:"visible"});
  assert.equal(await p.locator("#btnSend").isDisabled(),true);
  const observed=await p.evaluate(()=>lightObVisibleTimes["light-ob-v1:expand"]-lightObVisibleTimes["light-ob-v1:greeting"]);
  assert.ok(observed>=650,"guide greeting/expand were not delivered separately: "+observed);
  assert.equal(await p.evaluate(()=>Game.__S.battles.length),0);
  // A generic hint shown in an earlier ordinary visit must not swallow the once-only lesson hint.
  await p.evaluate(()=>localStorage.setItem("polemia.ui.chat-hint.v1.collapse","1"));
  await p.locator("#chatFocusToggle").tap();
  await p.waitForFunction(()=>document.getElementById("btnSend")?.disabled===false);
  const collapseHint=p.locator("#chatFocusHint");
  assert.equal(await collapseHint.isVisible(),true);
  assert.equal(await collapseHint.textContent(),"Нажми, чтобы свернуть");
  await p.locator("#chatFocusToggle").tap();
  await p.locator("#chatFocusToggle").tap();
  assert.equal(await collapseHint.isVisible(),false);
  const initialChat=await p.evaluate(()=>Game.__S.chat.map(x=>x.id));
  const oldLastPlayerAt=await p.evaluate(()=>Game.__S.lastPlayerMessageAt??null);
  const literalLessonReply="Привет Кен и Мика";
  await answer(p,literalLessonReply);
  await row(p,"reply").locator(".txt").waitFor({state:"visible"});
  assert.equal(await row(p,"reply").locator(".txt").textContent(),literalLessonReply);
  assert.equal(await p.evaluate(()=>Game.__S.chat.find(m=>m.id==="light-ob-v1:reply")?.text),literalLessonReply);
  assert.equal(await row(p,"reminder").count(),0);
  const afterReply=await p.evaluate(()=>Game.__S.chat.map(x=>x.id));
  assert.deepEqual(afterReply.filter(x=>!initialChat.includes(x)).sort(),["light-ob-v1:challenge","light-ob-v1:reply"]);
  assert.equal(await p.evaluate(()=>Game.__S.chat.some(x=>x.sourceTag==="player_reaction")),false);
  assert.equal(await p.evaluate(()=>Game.__S.lastPlayerMessageAt??null),oldLastPlayerAt);
  await row(p,"challenge").tap();
  const call=p.locator('[data-chat-challenge-action="confirm"]');await call.waitFor({state:"visible"});
  assert.equal(await call.innerText(),"Вызвать");
  assert.deepEqual(await call.evaluate(x=>[x.nextElementSibling.tagName,x.nextElementSibling.textContent]),["SPAN","Райхана на спор!"]);
  await call.tap();
  await waitPhase(p,"choosing");
  await p.locator("#lightObCard").waitFor({state:"visible"});
  assert.ok((await p.locator("#lightObCard").innerText()).includes("Емия (Ⓔ) — местная монета."));

  await p.waitForFunction(()=>document.getElementById("app").hasAttribute("data-chat-focus"));
  assert.equal(await p.locator("#lightObBattleLink").isVisible(),false);
  assert.ok(await p.locator("#chatLog").isVisible());
  // Measure the actual training card and chat surface, not CSS declarations.
  const measure=()=>p.evaluate(()=>{const rect=id=>document.getElementById(id).getBoundingClientRect();const l=rect("left"),c=rect("lightObCard"),m=rect("chatLog"),i=rect("chatInputRow");return {left:l.height,card:c.height,log:m.height,input:i.height,cardBottom:c.bottom,inputTop:i.top,focus:document.getElementById("app").hasAttribute("data-chat-focus")};});
  let geometry=await measure();
  assert.ok(geometry.focus&&geometry.card>geometry.left*.5&&geometry.log>=64&&geometry.input>0&&geometry.cardBottom<=geometry.inputTop+1,JSON.stringify(geometry));
  await p.setViewportSize({width:320,height:568});
  await p.waitForFunction(()=>{const l=document.getElementById("left"),c=document.getElementById("lightObCard");return c.getBoundingClientRect().height>l.getBoundingClientRect().height*.4;});
  geometry=await measure();
  assert.ok(geometry.focus&&geometry.card>geometry.left*.4&&geometry.log>=64&&geometry.input>0&&geometry.cardBottom<=geometry.inputTop+1,JSON.stringify(geometry));
  await p.locator('[data-light-ob-choice="defense-2"]').scrollIntoViewIfNeeded();
  assert.ok(await p.locator('[data-light-ob-choice="defense-2"]').isVisible());
  await p.setViewportSize({width:390,height:844});
  console.log(tree+" LIGHT_OB_EXPANDED_DISPUTE_GEOMETRY_BROWSER_PASS");
  assert.equal(await p.locator("#mobileTabDm").isVisible(),false);
  assert.equal(await p.locator("#mobileTabEvents").isVisible(),false);
  assert.equal(await p.locator("#lightObCard textarea").count(),0);
  await row(p,"explain1").waitFor({state:"attached"});
  await p.locator('[data-light-ob-choice="attack-1"]').tap();
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.attack===1);
  assert.equal(await p.locator("#lightObReveal").isDisabled(),true);
  // Real reload: saved selection must survive; no second greeting, no fee yet.
  await p.reload({waitUntil:"domcontentloaded"});await waitPhase(p,"choosing");
  await p.locator('[data-light-ob-choice="attack-1"]').waitFor({state:"visible"});
  assert.equal(await p.locator('[data-light-ob-choice="attack-1"]').getAttribute("aria-pressed"),"true");
  assert.equal(await p.evaluate(()=>document.getElementById("app").hasAttribute("data-chat-focus")),true);
  assert.equal(await p.locator("#chatFocusHint").isVisible(),false);
  assert.equal(await row(p,"greeting").count(),1);
  assert.equal(await row(p,"reply").locator(".txt").textContent(),literalLessonReply);
  assert.deepEqual(await p.evaluate(()=>({name:Game.__S.me.name,style:Game.Data.getUiProfile()})),{name:"Fictional_form_player",style:"zoomer"});
  assert.equal(await p.locator("#startScreen").isVisible(),false);
  console.log(tree+" LIGHT_OB_LITERAL_TEXT_BROWSER_PASS");
  assert.equal(await p.evaluate(()=>Game.__S.battles.length),0);
  await p.locator('[data-light-ob-choice="defense-2"]').tap();
  const reveal=p.locator("#lightObReveal");
  await row(p,"explain5").waitFor({state:"attached"});
  await p.waitForFunction(()=>document.getElementById("lightObReveal")?.disabled===false);
  assert.equal(await reveal.isEnabled(),true);await reveal.tap();
  const thinking=p.locator('#lightObCard [role="status"]').filter({hasText:"Райхан думает на мгновение"});
  await thinking.waitFor({state:"visible"});
  assert.deepEqual(await p.evaluate(()=>({phase:Game.__S.progress.lightOnboarding.phase,battles:Game.__S.battles.length,points:Game.__S.me.points,wins:Game.__S.me.wins})),{phase:"choosing",battles:0,points:10,wins:0});
  assert.equal(await p.locator('#lightObCard button').count(),0);
  await p.reload({waitUntil:"domcontentloaded"});await waitPhase(p,"choosing");
  await p.waitForFunction(()=>document.getElementById("lightObReveal")?.disabled===false);
  assert.deepEqual(await p.evaluate(()=>({battles:Game.__S.battles.length,points:Game.__S.me.points,wins:Game.__S.me.wins})),{battles:0,points:10,wins:0});
  await p.locator('#lightObReveal').tap();await thinking.waitFor({state:"visible"});
  const thinkingAt=await p.evaluate(()=>window.lightObThinkingAt);
  assert.ok(Number.isFinite(thinkingAt),"thinking status transition was not observed");
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.phase==="done",null,{timeout:10000});
  const elapsed=await p.evaluate(start=>performance.now()-start,thinkingAt);
  assert.ok(elapsed>=1250,"visible thinking pause too short: "+elapsed);
  console.log(tree+" LIGHT_OB_REVEAL_PAUSE_RELOAD_BROWSER_PASS");
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.sceneClosed===true,null,{timeout:15000});
  await row(p,"farewell").waitFor({state:"visible"});
  // The normal panels are accessible after the player's own collapse, never a forced collapse.
  assert.equal(await p.evaluate(()=>document.getElementById("app").hasAttribute("data-chat-focus")),true);
  await p.locator("#chatFocusToggle").tap();
  const coin=p.locator('#balance [data-profile-stat="points"] .emiaCoin');
  assert.equal(await coin.textContent(),"Е");
  const info=await coin.evaluate(el=>({bg:getComputedStyle(el).backgroundImage,aria:el.getAttribute("aria-label"),w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height}));
  assert.ok(info.bg.includes("linear-gradient")&&info.aria.includes("емия")&&info.w>0&&info.h>0);
  assert.deepEqual(await p.evaluate(()=>Game.__S.chat.filter(x=>/^light-ob-v1:explain[1-5]$/.test(x.id)).map(x=>x.id)),["light-ob-v1:explain1","light-ob-v1:explain2","light-ob-v1:explain3","light-ob-v1:explain4","light-ob-v1:explain5"]);
  for(const id of ["greeting","expand","challenge","explain1","explain2","explain3","explain4","explain5","farewell"])assert.equal(await row(p,id).count(),1);
  assert.ok(await p.locator("#mobileTabDm").isVisible());assert.ok(await p.locator("#mobileTabEvents").isVisible());
  await p.evaluate(()=>Game.UI.stopLoops?.());
  const proof=await p.evaluate(()=>{const S=Game.__S,r=S.progress.lightOnboarding,b=S.battles.find(b=>b.id===r.battleId);return {id:b.id,result:b.result,points:S.me.points,rep:S.rep,wins:S.me.wins,history:Game.OrdinaryHistory.forState(S).read().rows.filter(x=>x.id===b.id).length,guide:S.players[r.guide.id].name,verified:r.historyVerified,ordinaryNpc:Game.NPC.getAll().some(x=>x.id===r.guide.id)};});
  assert.equal(proof.result,"win");assert.equal(proof.points,11);assert.equal(proof.rep,2);assert.equal(proof.wins,1);assert.equal(proof.history,1);assert.equal(proof.guide,"Райхан");assert.equal(proof.verified,true);assert.equal(proof.ordinaryNpc,false);
  assert.equal(await p.evaluate(()=>Game.Conflict.settleLightOnboarding().ok),false);
  await p.reload({waitUntil:"domcontentloaded"});
  try {
   await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true,null,{timeout:15000});
  } catch(error) {
   const diagnostic=await p.evaluate(()=>{const name=localStorage.getItem("AsyncScene_direct_default_nickname_v1");const w=JSON.parse(localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name||""))||"null");return {boot:window.__uiBootDiagLines?.slice(-8),notice:document.getElementById("ordinaryWorldRecoveryNotice")?.textContent,dirty:w?.dirty,storedSceneClosed:w?.checkpoint?.state?.progress?.lightOnboarding?.sceneClosed,resolver:typeof Game?.TacticalCombatV1?.resolve,history:!!Game?.OrdinaryHistory};});
   console.error(tree+" LIGHT_OB_RELOAD_DIAG "+JSON.stringify(diagnostic));
   throw error;
  }
  await p.evaluate(()=>Game.UI.stopLoops?.());
  assert.equal(await row(p,"farewell").count(),1);assert.equal(await p.evaluate(()=>Game.__S.me.wins),1);
  assert.equal(await p.evaluate(id=>Game.__S.battles.filter(b=>b.id===id&&b.result==="win").length,proof.id),1);
  assert.equal(await p.locator("#lightObCard").isVisible(),false);
  console.log(tree+" LIGHT_OB_NEW_REAL_BROWSER_PASS");
 }finally{await ctx.close();}
 const idle=await freshContext(browser,origin);
 try{
  const p=await idle.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});await confirmFirstForm(p);await waitPhase(p,"greeting");
  await row(p,"expand").waitFor({state:"visible"});
  await p.waitForTimeout(10500);
  assert.equal(await row(p,"reminder").count(),0);assert.equal(await row(p,"challenge").count(),0);
  assert.equal(await p.locator("#btnSend").isDisabled(),true);
  await p.locator("#chatFocusToggle").tap();
  await row(p,"reminder").waitFor({state:"visible",timeout:16000});
  assert.ok(await p.evaluate(()=>Date.now()-Game.__S.progress.lightOnboarding.chatExpandedAt>=9900));
  await answer(p);assert.equal(await row(p,"reminder").count(),1);
  console.log(tree+" LIGHT_OB_REMINDER_ONCE_BROWSER_PASS");
  // A second genuine, uninterrupted browser run: no reload after choosing.
  await row(p,"challenge").tap();
  await p.locator('[data-chat-challenge-action="confirm"]').tap();
  await p.locator('[data-light-ob-choice="attack-2"]').tap();
  await p.locator('[data-light-ob-choice="defense-0"]').tap();
  if(await row(p,"explain5").count()===0)assert.equal(await p.locator("#lightObReveal").isDisabled(),true);
  await row(p,"explain5").waitFor({state:"attached"});
  await p.waitForFunction(()=>document.getElementById("lightObReveal")?.disabled===false);
  await p.locator("#lightObReveal").tap();
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.sceneClosed===true,null,{timeout:20000});
  await p.evaluate(()=>Game.UI.stopLoops?.());
  const proof=await p.evaluate(()=>({points:Game.__S.me.points,wins:Game.__S.me.wins,history:Game.OrdinaryHistory.forState(Game.__S).read().rows.filter(x=>x.id===Game.__S.progress.lightOnboarding.battleId).length}));
  assert.deepEqual(proof,{points:11,wins:1,history:1});
  assert.equal(await row(p,"farewell").count(),1);
  console.log(tree+" LIGHT_OB_UNINTERRUPTED_REVEAL_BROWSER_PASS");
 }finally{await idle.close();}
 const stale=await freshContext(browser,origin);
 try{
  const p=await stale.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});await confirmFirstForm(p);await waitPhase(p,"greeting");
  await row(p,"expand").waitFor({state:"visible"});await answer(p);
  await row(p,"challenge").tap();await p.locator('[data-chat-challenge-action="confirm"]').tap();
  await p.locator('[data-light-ob-choice="attack-0"]').tap();await p.locator('[data-light-ob-choice="defense-1"]').tap();
  await row(p,"explain5").waitFor({state:"attached"});
  // A competing same-origin writer has changed the valid saved wrapper; never
  // overwrite it or charge the stale tab. This is a fictional storage fixture.
  await p.locator("#lightObReveal").tap();
  await p.locator('#lightObCard [role="status"]').filter({hasText:"Райхан думает на мгновение"}).waitFor({state:"visible"});
  const raw=await p.evaluate(()=>{const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(localStorage.getItem("AsyncScene_direct_default_nickname_v1"));const w=JSON.parse(localStorage.getItem(key));w.checkpoint.savedAt+=1;const raw=JSON.stringify(w);localStorage.setItem(key,raw);return raw;});
  await p.locator("#lightObCard").getByRole("button",{name:"Перезагрузить"}).waitFor({state:"visible"});
  assert.ok((await p.locator("#lightObCard").innerText()).includes("checkpoint_conflict"));
  assert.deepEqual(await p.evaluate(()=>({battles:Game.__S.battles.length,points:Game.__S.me.points,wins:Game.__S.me.wins,raw:localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(localStorage.getItem("AsyncScene_direct_default_nickname_v1")))})),{battles:0,points:10,wins:0,raw});
  console.log(tree+" LIGHT_OB_STALE_REVEAL_RECOVERY_BROWSER_PASS");
 }finally{await stale.close();}
 const retained=await freshContext(browser,origin);
 try{
  const legacy=JSON.stringify({schemaVersion:2,onboardingFlowVersion:3,scenarioId:"first_experience_personal_conflict_v1",stateId:"accusation",onboardingUnlocked:false,preludeComplete:false,shownMessageIds:[]});
  await retained.addInitScript(raw=>{const k="AsyncScene_first_experience_v1";if(localStorage.getItem(k)===null)localStorage.setItem(k,raw);},legacy);
  const p=await retained.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});await confirmFirstForm(p);await waitPhase(p,"greeting");
  await row(p,"expand").waitFor({state:"visible"});
  assert.deepEqual(await p.evaluate(()=>[Game.Stage7FirstExperience.isPending(),Game.Stage7FirstExperience.isActivePending()]),[true,false]);
  await answer(p);await row(p,"challenge").tap();await p.locator('[data-chat-challenge-action="confirm"]').tap();
  await p.locator('[data-light-ob-choice="attack-1"]').tap();await p.locator('[data-light-ob-choice="defense-2"]').tap();
  await row(p,"explain5").waitFor({state:"attached"});await p.locator("#lightObReveal").tap();
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.sceneClosed===true,null,{timeout:20000});
  await p.evaluate(()=>Game.UI.stopLoops?.());
  assert.deepEqual(await p.evaluate(()=>({points:Game.__S.me.points,wins:Game.__S.me.wins,legacy:localStorage.getItem("AsyncScene_first_experience_v1"),red:Game.OrdinaryTerritory.checkPersonal("npc_veteran","player",true).ok,weak:Game.UI.canStartOrdinaryNpcChatChallenge("npc_weak")})),{points:11,wins:1,legacy,red:false,weak:true});
  console.log(tree+" LIGHT_OB_RETAINED_LEGACY_BROWSER_PASS");
 }finally{await retained.close();}
 // Inject exactly one failure in the real ordinary-world write sequence on
 // fresh fictional browser profiles. The recovery path must keep the first
 // identity's tutorial intent, without changing already existing profiles.
 for(const failNth of [1,2]){
  const interrupted=await freshContext(browser,origin);
  try{
   await interrupted.addInitScript(failNth=>{
    const nativeSet=Storage.prototype.setItem;let worldWrites=0;
    Storage.prototype.setItem=function(key,value){
      if(this===localStorage&&key.startsWith("AsyncScene_ordinary_world_v1:")&&!sessionStorage.getItem("r245-failure-injected")&&++worldWrites===failNth){
        nativeSet.call(sessionStorage,"r245-failure-injected","1");throw Error("fictional initial world write failure");
      }
      return nativeSet.call(this,key,value);
    };
   },failNth);
   const p=await interrupted.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});
   await confirmFirstForm(p);
   await p.locator("#ordinaryWorldRecoveryNotice").waitFor({state:"visible"});
   const before=await p.evaluate(()=>{const name=localStorage.getItem("AsyncScene_direct_default_nickname_v1");const raw=localStorage.getItem("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name));return {name,intent:localStorage.getItem("AsyncScene_light_ob_new_identity_v1"),raw:raw&&JSON.parse(raw),injected:sessionStorage.getItem("r245-failure-injected")};});
   assert.ok(before.name&&before.injected==="1");assert.deepEqual(JSON.parse(before.intent),{name:before.name,uiProfile:"millennial"});
   if(failNth===1)assert.equal(before.raw,null);
   else assert.deepEqual([before.raw.dirty,before.raw.checkpoint],[true,null]);
   await p.reload({waitUntil:"domcontentloaded"});
   if(failNth===2){
    const recover=p.getByRole("button",{name:"Начать новый мир",exact:true});
    await recover.waitFor({state:"visible"});await recover.tap();
   }
   await waitPhase(p,"greeting");await row(p,"greeting").waitFor({state:"visible"});
   assert.deepEqual(await p.evaluate(()=>({name:Game.__S.me.name,intent:localStorage.getItem("AsyncScene_light_ob_new_identity_v1"),points:Game.__S.me.points,wins:Game.__S.me.wins,battles:Game.__S.battles.length})),{name:before.name,intent:null,points:10,wins:0,battles:0});
   await p.reload({waitUntil:"domcontentloaded"});await waitPhase(p,"greeting");await row(p,"greeting").waitFor({state:"visible"});
   assert.equal(await row(p,"greeting").count(),1);
   console.log(tree+" "+(failNth===1?"LIGHT_OB_FIRST_NICKNAME_INTERRUPTION_BROWSER_PASS":"LIGHT_OB_EMPTY_INTERRUPTED_RECOVERY_BROWSER_PASS"));
  }finally{await interrupted.close();}
 }
 const old=await freshContext(browser,origin,true);
 try{
  const p=await old.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});
  await p.waitForFunction(()=>Game?.__S?.flags?.started===true);
  assert.equal(await p.evaluate(()=>Game.__S.progress.lightOnboarding===undefined),true);
  assert.equal(await row(p,"greeting").count(),0);
  assert.ok(await p.locator("#mobileTabDm").isVisible());
  console.log(tree+" LIGHT_OB_OLD_PROFILE_BYPASS_BROWSER_PASS");
  await p.evaluate(()=>Game.UI.stopLoops?.());
  const ordinaryText="привет Кен и Мика";
  await p.locator("#chatInput").fill(ordinaryText);
  await p.locator("#btnSend").tap();
  await p.waitForFunction(text=>Game.__S.chat.some(m=>m.speakerId==="me"&&m.text===text),ordinaryText);
  const ownId=await p.evaluate(text=>Game.__S.chat.find(m=>m.speakerId==="me"&&m.text===text).id,ordinaryText);
  const own=p.locator('[data-msg-id="'+ownId+'"]');
  const checkLiteral=async()=>{
   await own.waitFor({state:"visible"});
   assert.equal(await own.locator(".txt").textContent(),ordinaryText);
   assert.match(await own.locator(".name").textContent(),/^Кен(?:\s|$)/);
   assert.equal(await p.evaluate(id=>Game.__S.chat.find(m=>m.id===id)?.name,ownId),"Кен");
  };
  await checkLiteral();
  await p.evaluate(()=>Game.UI.renderChatSmart());await checkLiteral();
  await p.reload({waitUntil:"domcontentloaded"});
  await p.waitForFunction(()=>Game?.__S?.flags?.started===true);
  await p.evaluate(()=>Game.UI.stopLoops?.());await checkLiteral();
  console.log(tree+" ORDINARY_CHAT_LITERAL_IDENTITY_BROWSER_PASS");
 }finally{await old.close();}
 }finally{await new Promise(ok=>server.close(ok));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==="webkit"?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});try{for(const tree of ["docs","AsyncScene/Web"])await run(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
