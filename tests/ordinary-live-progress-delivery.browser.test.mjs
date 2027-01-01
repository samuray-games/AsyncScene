// Actual public UI entry and a sole read-only loopback fixture delivery of
// native persisted fictional progress. Never a production route or account.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
import {openFictionalProgressFixture} from './ordinary-live-progress-fixture.local.mjs';
import {ordinaryTopbarPresentation} from '../docs/ui/ordinary-progress-topbar.local.mjs';
import {projectOrdinaryPlayerProgress} from '../gameplay-server/src/ordinary-progress/ordinary-progress-view.local.mjs';
const root=process.env.POLEMIA_REPO||fileURLToPath(new URL('../',import.meta.url));
const ids=['mePoints','meRep','meWins','meInfluence'];
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf'};
function serve(tree,fixture){const base=path.resolve(root,tree);return createServer((req,res)=>{
 if(fixture.respond(req,res))return;
 // Existing pure display module, served unchanged as a fixture-only static resource
 // for both product mirrors; no actor data or route to a working server.
 if(req.url==='/__fictional-topbar-module.mjs'){
  const data=readFileSync(new URL('../docs/ui/ordinary-progress-topbar.local.mjs',import.meta.url));
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(data);return;
 }
 let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch{return res.writeHead(400).end();}
 if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';
 if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();
 const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));
 if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
 try{const content=readFileSync(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(content);}catch{if(!res.headersSent)res.writeHead(404);res.end();}
});}
async function normal(page){
 await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function'&&typeof Game?.Events?.tick==='function',null,{timeout:15000});
 if(!await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true)){
  const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();
 }
 await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});
 assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);
 assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
 assert.equal(await page.evaluate(()=>Game.LightOnboardingUI?.active?.()===true),false,'existing ordinary fixture must not run first lesson');
 await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});
}
const readLocal=page=>page.evaluate(()=>{const s=Game.__S;return {points:s.me.points,rep:s.rep,wins:s.me.wins,influence:s.me.influence};});
async function waitStats(page,expected){
 await page.waitForFunction(values=>Object.entries(values).every(([id,text])=>document.getElementById(id)?.textContent===text),expected,{timeout:10000});
 // Existing ordinary UI hides the raw influence chip at every width when
 // developer balance display is off; its user-facing surface is the tone pill.
 // Verify that deliberate hidden state AND exact underlying value, not a fake
 // visibility assertion or a developer-mode switch. Other three are visible.
 for(const id of ids){
  const el=page.locator('#'+id);
  if(id==='meInfluence'){
   assert.equal(await el.count(),1);await el.waitFor({state:'hidden',timeout:10000});
   assert.equal(await el.textContent(),expected[id]);
  }else{await el.waitFor({state:'visible',timeout:10000});assert.equal(await el.innerText(),expected[id]);}
 }
 const tone=page.locator('#argTierPill');await tone.waitFor({state:'visible',timeout:10000});
 assert.ok((await tone.innerText()).startsWith('Твой тон:'));
}
const localText=x=>({mePoints:String(x.points),meRep:String(x.rep),meWins:String(x.wins),meInfluence:String(x.influence)});
const binary=process.env.CHROMIUM;assert.ok(binary,'Set CHROMIUM to existing Chromium runner binary');
const browser=await chromium.launch({executablePath:binary,headless:true});
try{
 for(const tree of ['docs','AsyncScene/Web']){
  const side=tree==='docs'?'A':'B',actorId=side==='A'?'fictional_new_citizen':'npc_weak',fixture=openFictionalProgressFixture(side);
  const server=serve(tree,fixture);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  // This scenario exercises an existing ordinary profile, not the first lesson.
  // Start with only the fictional nickname; the ordinary owner creates its real save.
  await context.addInitScript(({origin})=>{const key='AsyncScene_direct_default_nickname_v1';if(location.origin===origin&&localStorage.getItem(key)===null)localStorage.setItem(key,'Existing_fixture_local');},{origin});
  try{
   const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
   await page.evaluate(()=>{if(typeof Game.UI.stopLoops!=='function')throw Error('existing scheduler stop unavailable');Game.UI.stopLoops();});
   const local=await readLocal(page);await waitStats(page,localText(local));
   const localTone=await page.locator('#argTierPill').innerText();
   const expected=()=>{const persisted=fixture.read();return projectOrdinaryPlayerProgress(persisted.snapshot,actorId);};
   // Explicit mode and test-only delivery source; no numeric DTO injection.
   // Browser fetches the sole fixed known fictional actor projection from
   // the temporary actual persisted ordinary fixture on each refresh.
   await page.evaluate(async()=>{
    const {ordinaryTopbarPresentation}=await import('/__fictional-topbar-module.mjs');
    let latest={kind:'unavailable'};
    Game.OrdinaryProgressMode='server-owned';
    Game.OrdinaryProgressTopbar={read:()=>ordinaryTopbarPresentation(Game.OrdinaryProgressMode,latest)};
    window.__fictionalRefreshOwnProgress=async()=>{
     try{const result=await fetch('/__fictional-own-progress',{cache:'no-store'});latest=result.ok?await result.json():{kind:'unavailable'};}catch{latest={kind:'unavailable'};}
     Game.UI.requestRenderAll();return latest;
    };
   });
   const refresh=async()=>page.evaluate(()=>window.__fictionalRefreshOwnProgress());
   const before=fixture.read();const beforeResponse=await refresh();assert.deepEqual(beforeResponse,expected());assert.equal(beforeResponse.progress.points,10);assert.equal(beforeResponse.progress.wins,0);
   await waitStats(page,ordinaryTopbarPresentation('server-owned',beforeResponse).textById);
   assert.deepEqual(fixture.read(),before);
   // Actually run the existing native domain and save to the same disposable
   // normalized store. No browser mutation or fixture write endpoint exists.
   assert.equal(fixture.settle().kind,'saved');const after=fixture.read();assert.equal(after.results[0].recognizedOutcome,'A_WIN');
   const response=await refresh();assert.deepEqual(response,expected());assert.equal(response.progress.points,side==='A'?12:8);assert.equal(response.progress.wins,side==='A'?1:0);
   assert.notDeepEqual(ordinaryTopbarPresentation('server-owned',response).textById,localText(local));
   await waitStats(page,ordinaryTopbarPresentation('server-owned',response).textById);
   assert.equal(await page.locator('#argTierPill').innerText(),'Твой тон: —');
   assert.deepEqual(await readLocal(page),local);assert.deepEqual(fixture.read(),after);
   assert.equal(fixture.settle().kind,'replayed');assert.deepEqual(await refresh(),response);assert.deepEqual(fixture.read(),after);
   fixture.setAvailable(false);assert.deepEqual(await refresh(),{kind:'unavailable'});await waitStats(page,ordinaryTopbarPresentation('server-owned',null).textById);
   fixture.setAvailable(true);assert.deepEqual(await refresh(),response);await waitStats(page,ordinaryTopbarPresentation('server-owned',response).textById);
   await page.evaluate(()=>{Game.OrdinaryProgressMode='ordinary-local';Game.UI.requestRenderAll();});
   await waitStats(page,localText(local));assert.equal(await page.locator('#argTierPill').innerText(),localTone);
   assert.deepEqual(await readLocal(page),local);assert.deepEqual(fixture.read(),after);
   console.log(tree+' NATIVE_PERSISTED_ORDINARY_PROGRESS_DELIVERY_VISIBLE PASS');
  }finally{await context.close();await new Promise(r=>server.close(r));fixture.close();}
 }
}finally{await browser.close();}
