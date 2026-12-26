// Product-only composition: native ordinary lifecycle -> saved SQLite row ->
// native public view -> original renderer. All names/texts are fictional.
// Not a real transport, server contract, document, profile or account test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const id='fictional_round_001', actors={A:'fictional_npc_a',B:'fictional_npc_b'}, now=1798000000000;
const names={A:'Первый',B:'Второй'};
const texts={A:{attack:{text:'Реплика А',offerId:'attack_N'},defense:{text:'Защита А',offerId:'defense_S'}},B:{attack:{text:'Реплика Б',offerId:'attack_N'},defense:{text:'Защита Б',offerId:'defense_S'}}};
const choices={A:{attackColor:'r',defenseColor:'o',attackType:'N',defenseType:'S',role:'crowd'},B:{attackColor:'o',defenseColor:'y',attackType:'N',defenseType:'S',role:'crowd'}};
function actualFinal(){
 let r=lifecycle.createBattle({battleId:id,deadlineAt:now+60000,participants:{A:{id:actors.A,role:'crowd'},B:{id:actors.B,role:'crowd'}},nowMs:now});
 assert.ok(r.ok);let state=r.state;
 for(const [type,actor,selection] of [['commit',actors.A,choices.A],['commit',actors.B,choices.B],['reveal','system',null],['finalize','system',null]]){
  const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:state.version};
  if(selection)cmd.selection=selection;
  if(type==='finalize')cmd.recognizedOutcome=state.mechanicalOutcome;
  r=lifecycle.execute(state,cmd,now);assert.ok(r.ok,JSON.stringify(r));state=r.state;
 }
 assert.equal(state.recognizedOutcome,'A_WIN');return state;
}
function writeFixture(file){
 const state=actualFinal(), db=new DatabaseSync(file);
 try{db.exec('CREATE TABLE result (id TEXT PRIMARY KEY, state_json TEXT, texts_json TEXT, names_json TEXT)');
  db.prepare('INSERT INTO result VALUES (?,?,?,?)').run(id,JSON.stringify(state),JSON.stringify(texts),JSON.stringify(names));
 }finally{db.close();}
}
function readFixture(file){
 const db=new DatabaseSync(file,{readOnly:true});
 try{const row=db.prepare('SELECT * FROM result WHERE id=?').get(id);assert.ok(row);
  return {id:row.id,state:JSON.parse(row.state_json),texts:JSON.parse(row.texts_json),names:JSON.parse(row.names_json)};
 }finally{db.close();}
}
function projection(saved,side){
 const rival=side==='A'?'B':'A';
 const view=lifecycle.getPublicView(saved.state,saved.state.participants[side].id);
 const selfSide=['A','B'].find(s=>saved.state.participants[s].id===view.participants.self);
 assert.equal(selfSide,side);
 // The side association, display names and fictional committed texts are fixture additions
 // to the pure native public view; outcome, selections and resolution are native.
 return {...view,selfSide,participantNames:{self:saved.names[side],opponent:saved.names[rival]},committedTexts:saved.texts};
}
function verifySaved(saved){
 const a=projection(saved,'A'), b=projection(saved,'B');
 for(const v of [a,b]){
  assert.equal(v.battleId,saved.id);assert.equal(v.phase,'final');assert.equal(v.revealed,true);assert.equal(v.recognizedOutcome,'A_WIN');
  assert.equal(v.socialVoteTrigger,'NONE');assert.equal(v.socialOutcome,'NONE');assert.equal(v.selfCommitted,true);assert.equal(v.opponentCommitted,true);
 }
 assert.equal(a.participants.self,actors.A);assert.equal(b.participants.self,actors.B);
 assert.equal(a.participants.opponent,actors.B);assert.equal(b.participants.opponent,actors.A);
 for(const k of ['selections','resolution','mechanicalOutcome','recognizedOutcome','committedTexts','version'])assert.deepEqual(a[k],b[k]);
 assert.deepEqual(a.committedTexts,saved.texts);
 return {A:a,B:b};
}
const assets={
 '/tactical-resolver.js':['../../docs/conflict/tactical-resolver.js','text/javascript; charset=utf-8'],
 '/social-battles-ui.js':['../../docs/social/social-battles-ui.js','text/javascript; charset=utf-8'],
 '/social-battles.css':['../../docs/social/social-battles.css','text/css; charset=utf-8']
};
const sha=v=>createHash('sha256').update(v).digest('hex');
const jsonScript=value=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
const template=readFileSync(new URL('./ordinary-saved-result-renderer.fixture.html',import.meta.url),'utf8');
function fixtureHtml(saved,side){
 const view=projection(saved,side);
 const fixtureData={view,me:{actorId:view.participants.self,displayName:view.participantNames.self,allowedColors:['y','o','r'],ranklessFirstBattle:false},summary:{battleId:view.battleId,opponentName:view.participantNames.opponent,phase:view.phase,awaitingMyAction:false}};
 return template.replace('__SAVED_FIXTURE_JSON__',()=>jsonScript(fixtureData));
}
function localServer(file){
 const pageReads={A:[],B:[]};
 const server=createServer((req,res)=>{
  try{
   if(req.method!=='GET')return res.writeHead(405).end();
   const asset=assets[req.url];
   if(asset)return res.writeHead(200,{'Content-Type':asset[1],'Cache-Control':'no-store'}).end(readFileSync(new URL(asset[0],import.meta.url)));
   const match=/^\/fixture\/([AB])$/.exec(req.url||'');if(!match)return res.writeHead(404).end();
   const side=match[1],saved=readFixture(file);
   pageReads[side].push(sha(JSON.stringify(saved)));
   return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(fixtureHtml(saved,side));
  }catch(error){console.error(error);res.writeHead(500).end();}
 });
 return {server,pageReads};
}
async function checkCard(page,saved,side){
 const rival=side==='A'?'B':'A';
 const card=page.locator('#chatLog .sb-card');
 const result=card.locator('.sb-recognized-outcome');await result.waitFor({state:'visible',timeout:15000});
 assert.equal(await card.count(),1);assert.equal(await card.getAttribute('data-battle-id'),saved.id);
 const head=card.locator('.sb-card-head');assert.equal(await head.getAttribute('aria-expanded'),'true');
 assert.equal(await result.innerText(),'Признанный победитель: '+saved.names[saved.state.recognizedOutcome[0]]);
 const mechanical=saved.state.mechanicalOutcome[0]===side?'Победа':'Поражение';assert.equal(await card.locator('.sb-outcome').innerText(),mechanical);
 assert.equal(await card.locator('.sb-support').innerText(),'Голосования не было.');
 const expected=[[side,'attack'],[rival,'defense'],[rival,'attack'],[side,'defense']];
 const slots=card.locator('.sb-slot');assert.equal(await slots.count(),4);
 for(const [i,[owner,channel]] of expected.entries()){
  const slot=slots.nth(i),plate=slot.locator('.sb-plate');assert.ok(await plate.isVisible());
  assert.equal(await slot.locator('.sb-slot-title').innerText(),saved.names[owner]);
  assert.equal(await plate.innerText(),saved.texts[owner][channel].text);
  assert.equal(await plate.getAttribute('contenteditable'),null);
 }
 assert.equal(await card.locator('.sb-commit').count(),0);
 assert.equal(await page.locator('.sb-error').count(),0);
 const read=await page.evaluate(()=>({...window.fixtureReads}));assert.ok(read.me>=1&&read.list>=1&&read.get>=1);assert.equal(read.writes,0);
 return head;
}
async function browserCheck(file,saved){
 const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined});
 const {server,pageReads}=localServer(file);let listening=false;
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');listening=true;
  const origin='http://127.0.0.1:'+server.address().port;
  for(const side of ['A','B']){
   const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
   try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/fixture/'+side,{waitUntil:'domcontentloaded'});
    const header=await checkCard(page,saved,side);
    await header.click();assert.equal(await header.getAttribute('aria-expanded'),'false');
    assert.ok((await header.innerText()).includes('Признанный победитель: '+saved.names[saved.state.recognizedOutcome[0]]));
    assert.equal(await page.locator('#chatLog .sb-body').count(),0);
    await header.click();await checkCard(page,saved,side);
    await page.reload({waitUntil:'domcontentloaded'});await checkCard(page,saved,side);
    assert.deepEqual(errors,[]);
    assert.deepEqual(pageReads[side],[sha(JSON.stringify(saved)),sha(JSON.stringify(saved))]);
    console.log(side+' NATIVE_SAVED_RESULT_RENDER_RELOAD PASS');
   }finally{await context.close();}
  }
 }finally{await browser.close();if(listening)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
const dir=mkdtempSync(join(tmpdir(),'polemia-renderer-fixture-')),file=join(dir,'fictional-result.sqlite');
try{
 writeFixture(file);const stored=readFixture(file),views=verifySaved(stored),dbHash=sha(readFileSync(file));
 assert.deepEqual(readFixture(file),stored);assert.equal(sha(readFileSync(file)),dbHash);
 for(const side of ['A','B']){
  const html=fixtureHtml(readFixture(file),side);
  const embedded=html.match(/<script id="fixture-data" type="application\/json">([^<]+)<\/script>/);
  assert.ok(embedded,'fixture page must contain the saved projection');
  const pageData=JSON.parse(embedded[1]);assert.deepEqual(pageData.view,views[side]);
  assert.equal(pageData.me.actorId,views[side].participants.self);
  assert.equal(pageData.summary.battleId,stored.id);
 }
 console.log('NATIVE_SAVED_RESULT_INPUTS PASS',JSON.stringify({battleId:stored.id,winner:stored.state.recognizedOutcome,views:{A:views.A.selfSide,B:views.B.selfSide},lines:Object.values(stored.texts).flatMap(v=>[v.attack.text,v.defense.text]),dbHash}));
 if(process.argv.includes('--prepare-only'))console.log('BROWSER NOT_RUN (prepare-only)');
 else{
  await browserCheck(file,stored);
  assert.deepEqual(readFixture(file),stored);assert.equal(sha(readFileSync(file)),dbHash);
  console.log('BOTH_PERSPECTIVES_RENDERED_FROM_UNCHANGED_SQLITE PASS');
 }
}finally{rmSync(dir,{recursive:true,force:true});}
