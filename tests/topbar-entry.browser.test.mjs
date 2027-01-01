// Actual ordinary public entry and existing DOM topbar; fictional presentation
// source only. No real transport, profile, routes, server or economy migration.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
import {ordinaryTopbarPresentation} from '../docs/ui/ordinary-progress-topbar.local.mjs';
import {projectOrdinaryPlayerProgress} from '../gameplay-server/src/ordinary-progress/ordinary-progress-view.local.mjs';
const root=process.env.POLEMIA_REPO||fileURLToPath(new URL('../',import.meta.url));
const bytes=readFileSync(new URL('./ordinary-native-draw-result.json',import.meta.url));
assert.equal(createHash('sha256').update(bytes).digest('hex'),'a8cbc3075fd5604f2934e9c6564f669b94f8ec2d8e1b0c823fcbc18cd9e3e034');
const saved=JSON.parse(bytes),snapshot=saved.progress.snapshot;
const snapshotBefore=structuredClone(snapshot);
const winner=saved.views.find(v=>v.selfSide===saved.vote.final_choice).participants.self;
const loser=saved.views.find(v=>v.selfSide!==saved.vote.final_choice).participants.self;
const canonical=id=>ordinaryTopbarPresentation('server-owned',projectOrdinaryPlayerProgress(snapshot,id));
const missing=ordinaryTopbarPresentation('server-owned',null);
const ids=['mePoints','meRep','meWins','meInfluence'];
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf'};
function serve(tree){const base=path.resolve(root,tree);return createServer((req,res)=>{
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
async function switchMode(page,mode,presentation,kind='normal'){
 // Exactly the proposed explicit presentation seam: no local wallet/state write,
 // no synthetic account/session, no inserted DOM. Real requestRenderAll.
 await page.evaluate(({mode,presentation,kind})=>{
  Game.OrdinaryProgressMode=mode;
  if(kind==='missing-source')delete Game.OrdinaryProgressTopbar;
  else if(kind==='throw-source')Game.OrdinaryProgressTopbar={read(){throw Error('fictional unavailable');}};
  else Game.OrdinaryProgressTopbar={read:()=>presentation};
  Game.UI.requestRenderAll();
 },{mode,presentation,kind});
}
const binary=process.env.CHROMIUM;assert.ok(binary,'Set CHROMIUM to existing Chromium runner binary');
const browser=await chromium.launch({executablePath:binary,headless:true});
try{
 for(const tree of ['docs','AsyncScene/Web']){
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  // This scenario exercises an existing ordinary profile, not the first lesson.
  // Start with only the fictional nickname; the ordinary owner creates its real save.
  await context.addInitScript(({origin})=>{const key='AsyncScene_direct_default_nickname_v1';if(location.origin===origin&&localStorage.getItem(key)===null)localStorage.setItem(key,'Existing_fixture_local');},{origin});
  try{
   const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
   // Existing local scheduler stop, used by earlier accepted browser fixtures.
   // Prevent unrelated ordinary actions changing balances mid-read; no wallet edits.
   await page.evaluate(()=>{if(typeof Game.UI.stopLoops!=='function')throw Error('existing scheduler stop unavailable');Game.UI.stopLoops();});
   const before=await readLocal(page);await waitStats(page,localText(before));
   const localTone=await page.locator('#argTierPill').innerText();assert.notEqual(localTone,'Твой тон: —');
   const id=tree==='docs'?winner:loser,view=canonical(id);
   assert.equal(view.kind,'canonical');
   assert.notDeepEqual(view.textById,localText(before),'fixture canonical balances must differ from local wallet');
   await switchMode(page,'server-owned',view);await waitStats(page,view.textById);
   assert.deepEqual(await readLocal(page),before);
   assert.equal(await page.locator('#mePointsOverflow').textContent(),'');
   assert.equal(await page.locator('#meRepNeed').textContent(),'—');
   assert.equal(await page.locator('#argTierPill').innerText(),'Твой тон: —');
   assert.equal(await page.locator('#mePoints').evaluate(el=>el.classList.contains('points-softcap')),false);
   await page.evaluate(()=>Game.UI.emitStatDelta('points',1));
   assert.equal(await page.locator('.statToast--delta').count(),0);
   await switchMode(page,'server-owned',missing);await waitStats(page,missing.textById);assert.equal(await page.locator('#argTierPill').innerText(),'Твой тон: —');
   await switchMode(page,'server-owned',null,'missing-source');await waitStats(page,missing.textById);
   await switchMode(page,'server-owned',null,'throw-source');await waitStats(page,missing.textById);
   await switchMode(page,'server-owned',view);await waitStats(page,view.textById);
   assert.deepEqual(await readLocal(page),before);
   await switchMode(page,'ordinary-local',null);await waitStats(page,localText(before));
   assert.equal(await page.locator('#argTierPill').innerText(),localTone);
   assert.deepEqual(await readLocal(page),before);
   console.log(tree+' NORMAL_INFLUENCE_CHIP_HIDDEN_TONE_VISIBLE PASS');
   console.log(tree+' EXPLICIT_ORDINARY_PROGRESS_TOPBAR_VISIBLE PASS');
  }finally{await context.close();await new Promise(r=>server.close(r));}
 }
}finally{await browser.close();}
assert.deepEqual(snapshot,snapshotBefore);
