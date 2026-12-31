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
 if(old)await ctx.addInitScript(()=>{if(!localStorage.getItem("AsyncScene_direct_default_nickname_v1"))localStorage.setItem("AsyncScene_direct_default_nickname_v1","Existing_test_player");});
 return ctx;
};
const waitPhase=(p,phase)=>p.waitForFunction(phase=>Game?.__S?.progress?.lightOnboarding?.phase===phase,phase,{timeout:15000});
const row=(p,id)=>p.locator('[data-msg-id="light-ob-v1:'+id+'"]');
async function answer(page){
 await page.locator("#chatInput").fill("Привет");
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
  await waitPhase(p,"greeting");await row(p,"greeting").waitFor({state:"visible"});
  assert.ok(await row(p,"greeting").innerText().then(x=>x.includes("Райхан")));
  assert.equal(await p.evaluate(()=>Game.__S.battles.length),0);
  await p.locator("#chatFocusToggle").tap();
  const initialChat=await p.evaluate(()=>Game.__S.chat.map(x=>x.id));
  const oldLastPlayerAt=await p.evaluate(()=>Game.__S.lastPlayerMessageAt??null);
  await answer(p);
  assert.equal(await row(p,"reminder").count(),0);
  const afterReply=await p.evaluate(()=>Game.__S.chat.map(x=>x.id));
  assert.deepEqual(afterReply.filter(x=>!initialChat.includes(x)).sort(),["light-ob-v1:challenge","light-ob-v1:reply"]);
  assert.equal(await p.evaluate(()=>Game.__S.chat.some(x=>x.sourceTag==="player_reaction")),false);
  assert.equal(await p.evaluate(()=>Game.__S.lastPlayerMessageAt??null),oldLastPlayerAt);
  await row(p,"challenge").tap();
  const call=p.locator('[data-chat-challenge-action="confirm"]');await call.waitFor({state:"visible"});await call.tap();
  await waitPhase(p,"choosing");
  await p.locator("#lightObCard").waitFor({state:"visible"});
  await p.locator("#lightObBattleLink").waitFor({state:"visible"});
  assert.ok(await p.locator("#chatLog").isVisible());
  await p.waitForFunction(()=>!document.getElementById("app").hasAttribute("data-chat-focus"));
  assert.equal(await p.locator("#mobileTabDm").isVisible(),false);
  assert.equal(await p.locator("#mobileTabEvents").isVisible(),false);
  assert.equal(await p.locator("#lightObCard textarea").count(),0);
  await p.locator('[data-light-ob-choice="attack-1"]').tap();
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.attack===1);
  assert.equal(await p.locator("#lightObReveal").isDisabled(),true);
  // Real reload: saved selection must survive; no second greeting, no fee yet.
  await p.reload({waitUntil:"domcontentloaded"});await waitPhase(p,"choosing");
  await p.locator('[data-light-ob-choice="attack-1"]').waitFor({state:"visible"});
  assert.equal(await p.locator('[data-light-ob-choice="attack-1"]').getAttribute("aria-pressed"),"true");
  assert.equal(await row(p,"greeting").count(),1);
  assert.equal(await p.evaluate(()=>Game.__S.battles.length),0);
  await p.locator('[data-light-ob-choice="defense-2"]').tap();
  const reveal=p.locator("#lightObReveal");assert.equal(await reveal.isEnabled(),true);await reveal.tap();
  await p.waitForFunction(()=>Game.__S.progress.lightOnboarding.sceneClosed===true,null,{timeout:15000});
  await row(p,"farewell").waitFor({state:"visible"});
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
  const p=await idle.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});await waitPhase(p,"greeting");
  await row(p,"reminder").waitFor({state:"visible",timeout:16000});
  await answer(p);assert.equal(await row(p,"reminder").count(),1);
  console.log(tree+" LIGHT_OB_REMINDER_ONCE_BROWSER_PASS");
 }finally{await idle.close();}
 const old=await freshContext(browser,origin,true);
 try{
  const p=await old.newPage();await p.goto(url,{waitUntil:"domcontentloaded"});
  await p.waitForFunction(()=>Game?.__S?.flags?.started===true);
  assert.equal(await p.evaluate(()=>Game.__S.progress.lightOnboarding===undefined),true);
  assert.equal(await row(p,"greeting").count(),0);
  assert.ok(await p.locator("#mobileTabDm").isVisible());
  console.log(tree+" LIGHT_OB_OLD_PROFILE_BYPASS_BROWSER_PASS");
 }finally{await old.close();}
 }finally{await new Promise(ok=>server.close(ok));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==="webkit"?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});try{for(const tree of ["docs","AsyncScene/Web"])await run(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
