"use strict";
// Normal game entry, disposable no-bystander ordinary NPC event, actual expiry and UI result.
// Intentionally constrains the fictional roster only inside this disposable browser fixture.
// No onboarding flags, no real accounts, external requests blocked; native event generation in a disposable local browser.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,"..");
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

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true});
 try {
  for(const tree of ["docs","AsyncScene/Web"]){
   const server=serve(tree);
   await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
   const origin="http://127.0.0.1:"+server.address().port;
   const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block"});
   await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   try {
    const page=await context.newPage(), errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});
    await enterNormal(page);await waitOrdinaryWorld(page);
    // This disposable local test fixture deliberately has exactly two ordinary
    // residents, with nobody else available to vote. The native event factory,
    // normal timer and UI are unchanged; no real roster or account is touched.
    const id=await page.evaluate(()=>{
     const S=Game.__S;const residents=Object.values(S.players).filter(p=>p.npc===true&&p.role==="crowd");
     if(residents.length<2)throw Error("ordinary residents missing");
     const [a,b]=residents;for(const p of Object.values(S.players))if(p?.npc===true&&p.id!==a.id&&p.id!==b.id)delete S.players[p.id];
     const draw=Game.Events.makeNpcEvent(a.id,b.id);if(!draw)throw Error("ordinary draw missing");
     Game.Events.addEvent(draw);Game.UI.pushTieCtaToChat(draw.id,"");return draw.id;
    });
    const selector=await page.evaluate(id=>"#chatLog .bubble[data-event-id="+CSS.escape(id)+"]",id);
    const bubble=page.locator(selector);await bubble.waitFor({state:"visible",timeout:10000});
    await bubble.getByRole("button",{name:"К событию",exact:true}).click();
    const cardSelector=await page.evaluate(id=>"#eventsBody [data-event-id="+CSS.escape(id)+"]",id);
    const card=page.locator(cardSelector);await card.waitFor({state:"visible",timeout:10000});
    assert.equal(await page.locator("#mobileTabEvents").getAttribute("aria-selected"),"true");
    assert.equal(await page.evaluate(id=>Game.__S.flags.selectedEventId===id,id),true);
    await page.waitForFunction(id=>Game.__S.events.some(e=>e.id===id&&e.state==="resolved"&&e.resolved),id,{timeout:25000});
    const final=await page.evaluate(id=>{const e=Game.__S.events.find(x=>x.id===id);return {winner:e.crowd.winner,votes:Object.keys(e.crowd.voters).length,resolved:e.resolved,reason:e.crowd.endedBy,atOrAfterDeadline:e.resolveAt>=e.endsAt};},id);
    assert.deepEqual(final,{winner:null,votes:0,resolved:true,reason:"no_eligible_voter",atOrAfterDeadline:true});
    await card.getByText("Итог: 0:0",{exact:true}).waitFor({state:"visible",timeout:5000});
    assert.equal(await card.locator(".eventVoteBtn").count(),0);
    assert.deepEqual(errors,[]);
    console.log(tree+" ORDINARY_EMPTY_NPC_CROWD_NEUTRAL_RESULT_PASS");
   }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
