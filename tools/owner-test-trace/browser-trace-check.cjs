"use strict";
// Real browser engines, locally served actual game files, fictional profile.
// Diagnostic modules served only by this test; no game index or product changes.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,"../.."),traceRoot=__dirname;
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png",".svg":"image/svg+xml",".ico":"image/x-icon",".webp":"image/webp"};
function serve(tree){
 const base=path.resolve(root,tree);
 return http.createServer((req,res)=>{
  let pathname;try{pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);}catch(_){return res.writeHead(400).end();}
  const traceMatch=pathname.match(/^\/__owner-test\/(trace-parser|recorder|browser-observers)\.mjs$/);
  let file;
  if(traceMatch)file=path.join(traceRoot,traceMatch[1]+".mjs");
  else if(pathname.startsWith("/AsyncScene/")){file=path.resolve(base,pathname==="/AsyncScene/"?"index.html":pathname.slice("/AsyncScene/".length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();}
  else return res.writeHead(404).end();
  fs.readFile(file,(e,b)=>{if(e)return res.writeHead(404).end();res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"});res.end(b);});
 });
}
const row=(p,id)=>p.locator('[data-msg-id="light-ob-v1:'+id+'"]');
async function run(browser,tree){
 const server=serve(tree);await new Promise((ok,err)=>{server.once("error",err);server.listen(0,"127.0.0.1",ok);});const origin="http://127.0.0.1:"+server.address().port;
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
 const external=[];await ctx.route("**/*",r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();external.push(u.origin);return r.abort();});
 try{
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.clock.install();
  await p.goto(origin+"/AsyncScene/?play=local",{waitUntil:"domcontentloaded"});
  const fitted=await p.evaluate(async()=>{
   const {createRecorder}=await import("/__owner-test/recorder.mjs");
   const {attachBrowserObservers}=await import("/__owner-test/browser-observers.mjs");
   const start=performance.now();
   const recorder=createRecorder({mode:"owner_test",runId:"run-00000053",build:"fixture-00000053",now:()=>performance.now()-start});
   const control=attachBrowserObservers({window,recorder,mode:"owner_test"});window.__ownerTestTrace={recorder,control};
   return control.kind;
  });
  assert.equal(fitted,"installed");
  await p.locator("#nameInput").waitFor({state:"visible"});await p.locator("#btnStart").tap();
  await row(p,"expand").waitFor({state:"visible",timeout:15000});
  await p.locator("#chatFocusToggle").tap();await p.waitForFunction(()=>document.getElementById("btnSend")?.disabled===false);
  await p.locator("#chatInput").fill("Вымышленный тест, нельзя записывать");await p.locator("#btnSend").tap();await row(p,"challenge").waitFor({state:"visible"});
  await row(p,"challenge").tap();await p.locator('[data-chat-challenge-action="confirm"]').tap();
  await p.locator('[data-light-ob-choice="attack-1"]').tap();await p.locator('[data-light-ob-choice="defense-2"]').tap();
  await row(p,"explain5").waitFor({state:"attached"});await p.waitForFunction(()=>document.getElementById("lightObReveal")?.disabled===false);
  await p.locator("#lightObReveal").tap();await p.waitForFunction(()=>Game.__S.progress.lightOnboarding?.sceneClosed===true,null,{timeout:20000});
  await p.evaluate(()=>Game.UI.stopLoops());
  const snap=await p.evaluate(()=>window.__ownerTestTrace.recorder.snapshot());
  assert.equal(snap.rejected,0);assert.equal(snap.dropped,0);
  assert.ok(snap.events.some(e=>e.actionCode==="CHAT_SEND"&&e.outcome==="UNKNOWN"));
  assert.ok(snap.events.some(e=>e.actionCode==="LIGHT_OB_REVEAL"&&e.outcome==="UNKNOWN"));
  assert.ok(snap.events.some(e=>e.eventCode==="BOOT.LOAD"));
  assert.equal(JSON.stringify(snap).includes("Вымышленный"),false);
  assert.equal(JSON.stringify(snap).includes(origin),false);
  assert.deepEqual(errors,[]);
  const before=snap.events.length;const disposed=await p.evaluate(()=>{
   const h=window.__ownerTestTrace;h.control.dispose();
   const btn=document.createElement("button");btn.id="fixture-trace-disposal";document.body.append(btn);btn.dispatchEvent(new MouseEvent("click",{bubbles:true}));btn.remove();
   return h.recorder.snapshot().events.length;
  });assert.equal(disposed,before);
  console.log(tree+" TEST_OWNER_BROWSER_TRACE_PASS "+snap.events.length+" safe observations");
 }finally{await ctx.close();await new Promise(r=>server.close(r));}
}
(async()=>{const engine=process.env.BROWSER_ENGINE||"chromium";const b=engine==="webkit"?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROMIUM});try{for(const tree of ["docs","AsyncScene/Web"])await run(b,tree);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
