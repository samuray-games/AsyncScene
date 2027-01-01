// No new game/projection logic. Captured original fictional product responses are
// rendered unchanged by the existing client in an offline test shell.
import assert from 'node:assert/strict';
import { readFileSync,mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const read=n=>readFileSync(new URL(n,import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const exact=read('ordinary-native-draw-result.json'), digest=sha(exact);
assert.equal(digest,'a8cbc3075fd5604f2934e9c6564f669b94f8ec2d8e1b0c823fcbc18cd9e3e034');
const stored=JSON.parse(exact);assert.equal(stored.vote.status,'closed');assert.equal(stored.vote.npc_count,7);assert.equal(stored.vote.human_count,0);
const views=Object.fromEntries(stored.views.map(v=>[v.selfSide,v]));
assert.deepEqual(views.A.committedTexts,views.B.committedTexts);
assert.equal(views.A.battleId,views.B.battleId);assert.equal(views.A.recognizedOutcome,views.B.recognizedOutcome);
const winner=stored.vote.final_choice,winView=views[winner],winnerName=winView.participantNames.self;
assert.equal(winView.recognizedOutcome,winner+'_WIN');assert.equal(winView.socialOutcome,winner+'_SUPPORT');
const template=read('ordinary-saved-result-renderer.fixture.html').toString().replaceAll('href="/','href="./').replaceAll('src="/','src="./');
const safeJSON=v=>JSON.stringify(v).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
const dir=mkdtempSync(join(tmpdir(),'polemia-vote-renderer-'));
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
let browser;
try{
 for(const [f,source] of Object.entries({'tactical-resolver.js':'../../docs/conflict/tactical-resolver.js','social-battles-ui.js':'../../docs/social/social-battles-ui.js','social-battles.css':'../../docs/social/social-battles.css'}))writeFileSync(join(dir,f),read(source));
 for(const side of ['A','B']){
  const v=views[side];assert.equal(v.phase,'final');assert.equal(v.mechanicalOutcome,'DRAW');
  const fixture={view:v,me:{actorId:v.participants.self,displayName:v.participantNames.self,allowedColors:['y','o','r'],ranklessFirstBattle:false},summary:{battleId:v.battleId,opponentName:v.participantNames.opponent,phase:v.phase,awaitingMyAction:false}};
  const page=template.replace('__SAVED_FIXTURE_JSON__',()=>safeJSON(fixture));writeFileSync(join(dir,side+'.html'),page);
  const embedded=JSON.parse(page.match(/<script id="fixture-data" type="application\/json">([^<]+)<\/script>/)[1]);assert.deepEqual(embedded.view,v);
 }
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined});
 for(const side of ['A','B']){
  const v=views[side],rival=side==='A'?'B':'A';
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  try{
   await context.route('**/*',r=>new URL(r.request().url()).protocol==='file:'?r.continue():r.abort());
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const card=page.locator('#chatLog .sb-card'),header=card.locator('.sb-card-head');
   async function verify(){
    const verdict=card.locator('.sb-recognized-outcome');await verdict.waitFor({state:'visible',timeout:15000});
    assert.equal(await card.count(),1);assert.equal(await card.getAttribute('data-battle-id'),v.battleId);
    assert.equal(await header.getAttribute('aria-expanded'),'true');
    assert.equal(await verdict.innerText(),'Признанный победитель: '+winnerName);
    assert.equal(await card.locator('.sb-outcome').innerText(),'Ничья');
    assert.equal(await card.locator('.sb-support').innerText(),'Голосование поддержало: '+winnerName);
    const slots=card.locator('.sb-slot');assert.equal(await slots.count(),4);
    for(const [i,[who,channel]] of [[side,'attack'],[rival,'defense'],[rival,'attack'],[side,'defense']].entries()){
     const slot=slots.nth(i),plate=slot.locator('.sb-plate');assert.ok(await plate.isVisible());
     assert.equal(await slot.locator('.sb-slot-title').innerText(),who===side?v.participantNames.self:v.participantNames.opponent);
     assert.equal(await plate.innerText(),v.committedTexts[who][channel].text);
     assert.equal(await plate.getAttribute('contenteditable'),null);
    }
    assert.equal(await card.locator('.sb-commit').count(),0);assert.equal(await page.locator('.sb-error').count(),0);
    const counts=await page.evaluate(()=>({...window.fixtureReads}));assert.ok(counts.me&&counts.list&&counts.get);assert.equal(counts.writes,0);
   }
   await page.goto(pathToFileURL(join(dir,side+'.html')).href,{waitUntil:'domcontentloaded'});await verify();
   await header.click();assert.equal(await header.getAttribute('aria-expanded'),'false');
   assert.ok((await header.innerText()).includes('Признанный победитель: '+winnerName));
   await header.click();await verify();await page.reload({waitUntil:'domcontentloaded'});await verify();assert.deepEqual(errors,[]);
   console.log(side+' REAL_LOCAL_PRODUCT_DRAW_RENDER_RELOAD PASS');
  }finally{await context.close();}
 }
 assert.equal(sha(read('ordinary-native-draw-result.json')),digest);
 console.log('BOTH_ORIGINAL_COMPLETE_VIEWS_RENDERED_UNCHANGED PASS',JSON.stringify({winner:winView.recognizedOutcome,votes:stored.vote.npc_count,sourceSha256:digest,browser:browser.version()}));
}finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
