// Existing saved-result renderer shell, actual social client startup/refresh, and
// actual local service output. Test fixture transport only; no real account or route.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {ordinaryTopbarPresentation} from '../docs/ui/ordinary-progress-topbar.local.mjs';
import {openOwnClientFixture} from './ordinary-own-client-fixture.local.mjs';
const binary=process.env.CHROMIUM;assert.ok(binary);
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/social-battles.css"></head>
<body><main><div id="chatLog"></div><section id="battlesBlock"><div id="battlesBody"></div></section></main>
<script>
const fixtureReads={me:0,meDone:0,list:0,get:0};window.fixtureReads=fixtureReads;
window.Game={
 SocialConfig:{read:()=>({enabled:true,apiOrigin:'fictional-local-fixture'})},
 SocialSession:{getSession:async()=>({sessionId:'fictional-ui-fixture'})},
 SocialApi:{create:()=>({
  me:async()=>{fixtureReads.me++;try{return await window.fixtureOwnProfile();}finally{fixtureReads.meDone++;}},
  players:async()=>({players:[]}),
  listBattles:async()=>{fixtureReads.list++;const view=await window.fixtureBattle();return {battles:view?[{battleId:view.battleId,opponentName:view.participantNames.opponent,phase:view.phase,awaitingMyAction:false}]:[],awaitingMyAction:0};},
  getBattle:async(id)=>{fixtureReads.get++;const view=await window.fixtureBattle();if(!view||id!==view.battleId)throw Error('fixture mismatch');return view;}
 })},UI:{requestRenderAll(){}}
};
</script><script src="/tactical-resolver.js"></script><script src="/social/social-battles-ui.js"></script></body></html>`;
const root=new URL('../',import.meta.url);
function serve(tree){const assets={
 '/social/social-battles-ui.js':[tree+'/social/social-battles-ui.js','application/javascript'],
 '/social-battles.css':[tree+'/social/social-battles.css','text/css'],
 '/tactical-resolver.js':['docs/conflict/tactical-resolver.js','application/javascript'],
 '/ui/ordinary-progress-topbar.local.mjs':[tree+'/ui/ordinary-progress-topbar.local.mjs','text/javascript']
 };return createServer((req,res)=>{if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return;}
 const asset=assets[req.url];if(!asset){res.writeHead(404).end();return;}const data=readFileSync(new URL(asset[0],root));res.writeHead(200,{'Content-Type':asset[1]+';charset=utf-8','Cache-Control':'no-store'});res.end(data);});}
async function waitPresentation(page,expected){
 await page.waitForFunction(expected=>JSON.stringify(Game.OrdinaryProgressTopbar?.read?.().textById)===JSON.stringify(expected),expected,{timeout:10000});
 assert.deepEqual(await page.evaluate(()=>Game.OrdinaryProgressTopbar.read().textById),expected);
}
// The fixture's transport finally is earlier than the controller's promise
// finally. Wait for the real transport to drain, then cross a browser task
// boundary before asking the existing refresh path to service any dirty read.
async function waitSettledOwnRead(page,minimum){
 await page.waitForFunction(minimum=>window.fixtureReads?.meDone>=minimum &&
   fixtureReads.meDone===fixtureReads.me,minimum,{timeout:10000});
 await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
}
const dash=ordinaryTopbarPresentation('server-owned',null).textById;
const browser=await chromium.launch({executablePath:binary,headless:true});
try{
 for(const tree of ['docs','AsyncScene/Web']){
  const service=await openOwnClientFixture();let view=null,online=true;
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
   const page=await context.newPage();
   await page.exposeFunction('fixtureOwnProfile',async()=>{
    if(!online)throw Error('fictional own progress unavailable');
    return {actorId:service.id,displayName:'Фиктивный житель',allowedColors:['y'],ranklessFirstBattle:false,ordinaryProgressMode:'server-owned',ordinaryProgress:await service.read()};
   });
   await page.exposeFunction('fixtureBattle',()=>view);
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   const initial=await service.read();assert.equal(initial.progress.points,10);
   await waitPresentation(page,ordinaryTopbarPresentation('server-owned',initial).textById);
   assert.equal(await page.evaluate(()=>Game.OrdinaryProgressMode),'server-owned');
   const final=await service.settle();
   view={...final,selfSide:'A',participantNames:{self:'Фиктивный житель',opponent:'Слабак'},committedTexts:{A:{attack:{text:'Атака А',offerId:'attack_N'},defense:{text:'Защита А',offerId:'defense_S'}},B:{attack:{text:'Атака Б',offerId:'attack_N'},defense:{text:'Защита Б',offerId:'defense_C'}}}};
   online=false;
   await page.evaluate(()=>Game.SocialBattles.controller.refresh());await waitPresentation(page,dash);
   await waitSettledOwnRead(page,2);
   const result=page.locator('.sb-recognized-outcome');await result.waitFor({state:'visible',timeout:10000});assert.ok((await result.innerText()).includes('Фиктивный житель'));
   online=true;await page.evaluate(()=>Game.SocialBattles.controller.refresh());
   const won=await service.read();assert.equal(won.progress.points,12);assert.equal(won.progress.wins,1);
   await waitPresentation(page,ordinaryTopbarPresentation('server-owned',won).textById);
   const before=await page.evaluate(()=>fixtureReads.me),saved=await service.snapshot();
   await page.evaluate(()=>Game.SocialBattles.controller.refresh());await waitPresentation(page,ordinaryTopbarPresentation('server-owned',won).textById);
   assert.equal(await page.evaluate(()=>fixtureReads.me),before);assert.deepEqual(await service.snapshot(),saved);
   // Actual client startup after reload, not explicit mode injection.
   await page.reload({waitUntil:'domcontentloaded'});
   // Startup can see the recognized result before the async presentation
   // module settles. Its first refresh may correctly discard a dirty read.
   // Require the reloaded real result and both startup own reads, then let
   // the normal refresh path service that dirty marker (no state injection).
   await result.waitFor({state:'visible',timeout:10000});
   assert.ok((await result.innerText()).includes('Фиктивный житель'));
   await page.waitForFunction(()=>!!Game.OrdinaryProgressTopbar?.read?.().textById,{},{timeout:10000});
   await waitSettledOwnRead(page,2);
   await page.evaluate(()=>Game.SocialBattles.controller.refresh());
   await waitPresentation(page,ordinaryTopbarPresentation('server-owned',won).textById);
   assert.deepEqual(await service.snapshot(),saved);
   console.log(tree+' ORDINARY_OWN_ME_NATIVE_SERVICE_REFRESH PASS');
  }finally{await context.close();await new Promise(r=>server.close(r));service.close();}
 }
}finally{await browser.close();}
