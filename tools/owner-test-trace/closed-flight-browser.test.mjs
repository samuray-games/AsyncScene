// Explicit CI prerequisite: exact complete main014869c3 closed-local overlay,
// both actual mirrored game roots. No fake DOM, no external requests.
// POLEMIA_CLOSED_FULL_GAME_ROOT = project root containing docs and AsyncScene/Web.
// Run only in existing approved CI/browser environment; do not install/download.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import {test} from "node:test";
import assert from "node:assert/strict";
import {validate,parseTrace} from "./trace-parser.mjs";
const root=process.env.POLEMIA_CLOSED_FULL_GAME_ROOT;if(!root)throw Error("POLEMIA_CLOSED_FULL_GAME_ROOT required (complete exact project overlay)");
const browserName=process.env.POLEMIA_BROWSER||"chromium";
assert.ok(["chromium","webkit"].includes(browserName));
const playwright=await import("playwright");
const OPT="polemia.ownerFlight.test.v1.enabled",PREFIX="polemia.ownerFlight.test.v1.slot.";
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript",".mjs":"application/javascript",".css":"text/css",".json":"application/json",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".svg":"image/svg+xml",".webp":"image/webp",".ico":"image/x-icon",".woff2":"font/woff2"};
const candidate=name=>fs.readFileSync(new URL(name==="index.html"?"./closed-flight-index.html":"./closed-flight-bundle.js",import.meta.url));
function serverFor(dir){
 const s=http.createServer((req,res)=>{
  try{const u=new URL(req.url,"http://localhost");if(!["GET","HEAD"].includes(req.method)||!u.pathname.startsWith("/AsyncScene/")){res.writeHead(404).end();return;}
   const target=path.resolve(dir,decodeURIComponent(u.pathname.slice("/AsyncScene/".length))||"index.html");
   if(target!==dir&&!target.startsWith(dir+path.sep)){res.writeHead(404).end();return;}
   const p=fs.statSync(target).isDirectory()?path.join(target,"index.html"):target;
   const bytes=fs.readFileSync(p);res.writeHead(200,{"Content-Type":mime[path.extname(p)]||"application/octet-stream","Cache-Control":"no-store"});
   res.end(req.method==="HEAD"?undefined:bytes);
  }catch(_){res.writeHead(404).end();}
 });
 return s;
}
async function rows(page){
 return page.evaluate(({OPT,PREFIX})=>({enabled:localStorage.getItem(OPT),slots:Array.from({length:4},(_,i)=>localStorage.getItem(PREFIX+i)).filter(Boolean).map(JSON.parse).sort((a,b)=>a.retentionOrder-b.retentionOrder)}),{OPT,PREFIX});
}
function checkTrace(trace){for(const slot of trace.slots){assert.ok(slot.events.length<=1000);assert.ok(slot.events.every(row=>validate(row)===null));assert.ok(slot.events.every(row=>!Object.hasOwn(row,"retentionStartedAt")));parseTrace(slot.events);}return trace;}
for(const mirror of ["docs","AsyncScene/Web"])test("R1012 R2 genuine full game closed-local "+mirror+" "+browserName,async()=>{
 const dir=path.resolve(root,mirror);
 assert.deepEqual(fs.readFileSync(path.join(dir,"index.html")),candidate("index.html"));
 assert.deepEqual(fs.readFileSync(path.join(dir,"owner-flight-recorder.closed-local.js")),candidate("owner-flight-recorder.closed-local.js"));
 const boot=fs.readFileSync(path.join(dir,"ui/ui-boot.js"),"utf8");
 assert.ok(fs.readFileSync(path.join(dir,"ordinary-world.js"),"utf8").includes("__closedOwnerFlightHooksV1?.bindOwnLocalScope?.("));
 assert.ok(boot.includes("function startDirectGameEntry(UI, firstForm=null) {")&&boot.includes("__closedOwnerFlightHooksV1?.entryBegin?.()")&&boot.includes("__closedOwnerFlightHooksV1?.entryEnd?.(true)"));
 for(const file of ["state.js","ordinary-world.js","conflict/conflict-core.js","ui/light-onboarding.js"])assert.ok(fs.statSync(path.join(dir,file)).size>0);
 const server=serverFor(dir);await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});
 const origin="http://127.0.0.1:"+server.address().port;
 let browser,context;
 try{
  browser=await playwright[browserName].launch({headless:true,...(browserName==="chromium"&&process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
  if(typeof context.routeWebSocket!=="function")throw Error("browser fixture requires WebSocket routing before launch");
  await context.routeWebSocket("**/*",socket=>socket.close());
  await context.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===origin?route.continue():route.abort("blockedbyclient");});
  const page=await context.newPage();await page.goto(origin+"/AsyncScene/",{waitUntil:"domcontentloaded"});
  const toggle=page.locator("#ownerFlightTestControl button");await toggle.waitFor({state:"visible"});
  await page.locator("#startScreen #ownerFlightTestControl button").waitFor({state:"visible"});
  assert.equal((await rows(page)).enabled,null);assert.equal((await rows(page)).slots.length,0);
  await toggle.click();assert.equal((await rows(page)).enabled,"on");
  await page.reload({waitUntil:"domcontentloaded"});
  // #659 requires the actual first-run form. No preseeded identity or
  // simulated game state; choose only a fictional name via genuine controls.
  await page.locator("#startScreen").waitFor({state:"visible"});
  await page.locator("#nameInput").waitFor({state:"visible"});
  await page.locator("#startBirthYearPicker").waitFor({state:"visible"});
  await page.waitForFunction(()=>document.getElementById("btnStart")?.textContent?.trim());
  assert.equal(await page.evaluate(()=>window.__closedOwnerFlightHooksV1?.localSessionConfirmed?.()),false);
  assert.equal(await page.evaluate(()=>window.Game.__S.flags.started===true),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem("AsyncScene_direct_default_nickname_v1")),null);
  assert.equal((await rows(page)).slots.some(s=>s.events.some(e=>e.eventCode==="BOOT.READY"&&e.outcome==="OK")),false);
  await page.locator("#nameInput").fill("Fictional_trace_player");
  await page.locator("#btnStart").tap();
  await page.waitForFunction(({PREFIX})=>Array.from({length:4},(_,i)=>JSON.parse(localStorage.getItem(PREFIX+i)||"null")).some(s=>s?.events?.some(e=>e.eventCode==="BOOT.READY"&&e.outcome==="OK")&&s.events.some(e=>e.eventCode==="IDENTITY.ENTRY"&&e.phase==="END"&&e.outcome==="OK")),{PREFIX},{timeout:30000});
  await page.waitForFunction(()=>window.__closedOwnerFlightHooksV1?.localSessionConfirmed?.()===true&&window.Game?.__S?.flags?.started===true);
  await page.waitForFunction(()=>document.getElementById("ownerFlightTestControl")?.parentNode===document.body);
  const before=checkTrace(await rows(page));assert.ok(!JSON.stringify(before).includes("Fictional_trace_player"));const newest=before.slots.at(-1);assert.ok(newest.events.some(r=>r.eventCode==="WORLD.RESTORE"));assert.ok(newest.events.some(r=>r.eventCode==="BOOT.LOAD"));
  // The genuine first-entry scene is greeting, before the ordinary tabs
  // or reveal are available. Follow the already established light-OB path:
  // expand its actual chat, then send one synthetic tutorial reply using
  // the existing allowlisted CHAT_SEND button. No invented state or action.
  await page.waitForFunction(()=>window.Game?.__S?.progress?.lightOnboarding?.phase==="greeting");
  await page.locator('[data-msg-id="light-ob-v1:greeting"]').waitFor({state:"visible"});
  await page.locator('[data-msg-id="light-ob-v1:expand"]').waitFor({state:"visible"});
  const send=page.locator("#btnSend");
  if(await send.isDisabled()&&await page.evaluate(()=>!document.getElementById("app").hasAttribute("data-chat-focus"))){
   const expand=page.locator("#chatFocusToggle");await expand.waitFor({state:"visible"});await expand.tap();
  }
  await page.waitForFunction(()=>document.getElementById("btnSend")?.disabled===false);
  assert.ok(await send.isVisible());
  const message="Привет, тестовый ответ";
  await page.locator("#chatInput").fill(message);
  const beforeSend=checkTrace(await rows(page));
  const oldClicks=beforeSend.slots.flatMap(s=>s.events.filter(e=>e.eventCode==="UI.CLICK"&&e.actionCode==="CHAT_SEND").map(e=>s.runId+":"+e.operationId));
  await send.tap();
  await page.waitForFunction(()=>window.Game?.__S?.progress?.lightOnboarding?.phase==="challenge");
  const reply=page.locator('[data-msg-id="light-ob-v1:reply"] .txt');await reply.waitFor({state:"visible"});assert.equal(await reply.textContent(),message);
  await page.locator('[data-msg-id="light-ob-v1:challenge"]').waitFor({state:"visible"});
  await page.waitForFunction(({PREFIX,oldClicks})=>Array.from({length:4},(_,i)=>JSON.parse(localStorage.getItem(PREFIX+i)||"null")).some(s=>s?.events?.some(e=>e.eventCode==="UI.CLICK"&&e.actionCode==="CHAT_SEND"&&!oldClicks.includes(s.runId+":"+e.operationId))),{PREFIX,oldClicks});
  const greetingTrace=checkTrace(await rows(page));assert.ok(!JSON.stringify(greetingTrace).includes(message));
  assert.equal(greetingTrace.slots.some(slot=>slot.events.some(e=>["UI.OWN_PUBLIC_APPEND","UI.OWN_DM_APPEND","WORLD.CHECKPOINT_READBACK"].includes(e.eventCode))),false,"tutorial click is not ordinary own append/checkpoint readback");
  await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.Game?.__S?.progress?.lightOnboarding?.phase==="challenge"&&window.__closedOwnerFlightHooksV1?.localSessionConfirmed?.()===true);
  const after=checkTrace(await rows(page));assert.ok(after.slots.some(s=>s.runId===newest.runId&&s.events.some(e=>e.eventCode==="UI.PAGE_HIDE")));
  await toggle.click();assert.equal((await rows(page)).enabled,"off");
  await page.waitForTimeout(400);const stopped=checkTrace(await rows(page));
  await page.reload({waitUntil:"domcontentloaded"});await toggle.waitFor({state:"visible"});await page.waitForTimeout(400);
  assert.deepEqual(await rows(page),stopped);
  console.log("R1012_R2_FULL_GAME_BROWSER_PASS",mirror,browserName);
 }finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
});
