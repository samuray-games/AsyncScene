import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {readOrdinaryProgressSnapshot,createOrdinaryProgressStore} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {projectOrdinaryPlayerProgress} from '../src/ordinary-progress/ordinary-progress-view.local.mjs';
import {ordinaryNetworkActorId} from '../src/ordinary-progress/ordinary-network-entry.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';

const origin='https://ordinary-admission.example';
const entrypointFixture=process.env.ORDINARY_COMBINED_ENTRYPOINT==='1';
const dailyRepUtcDraft=process.env.ORDINARY_DAILY_REP_UTC==='1';
if(dailyRepUtcDraft&&entrypointFixture)throw Error('Daily REP local config only');
const chatFixtureFiles=['ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql','ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'];
function fixtureScript(file){return readFileSync(file,'utf8');}

function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql',...(dailyRepUtcDraft?['ordinary-daily-rep-utc-draft.sql']:[])])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
async function openCombinedFixture(){
 if(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1!=='1'){
  const {db,sql}=open();
  for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  if(entrypointFixture)for(const f of chatFixtureFiles)sql.exec(fixtureScript(new URL('./fixtures/ordinary-progress/'+f,import.meta.url)));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-combined-equal-votes-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-combined-equal-votes-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-combined-equal-votes',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql',...(dailyRepUtcDraft?['ordinary-daily-rep-utc-draft.sql']:[])].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...(entrypointFixture?chatFixtureFiles.map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)):[]),
   ...['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'].map(f=>new URL(f,import.meta.url))];
  for(const file of files){
   const script=fixtureScript(file);
   const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for char in sys.stdin.read():
 buffer+=char
 if char==';' and sqlite3.complete_statement(buffer):
  out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:script,encoding:'utf8'}));
   for(const st of statements){const effective=st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;await db.prepare(st).run();}
  }
  return {db,async dispose(){await proxy.dispose();rmSync(dir,{recursive:true,force:true});}};
 }catch(error){if(proxy)await proxy.dispose();rmSync(dir,{recursive:true,force:true});throw error;}
}


import {performance} from 'node:perf_hooks';
 function instrumentation(real){
  let metrics={};const raw=new WeakMap();
  const record=async(category,operation,statements,fn)=>{
   const start=performance.now();try{return await fn();}finally{
    const name=category+':'+operation,v=metrics[name]??={calls:0,statements:0,ms:0};
    v.calls++;v.statements+=statements;v.ms+=performance.now()-start;
   }
  };
  function category(sql){
   if(/PRAGMA table_info|sqlite_master/i.test(sql))return 'schema';
   if(/SELECT COUNT\(\*\)|credential_enrollment_receipts|foreignSessions/i.test(sql))return 'fixture';
   if(/ordinary_draft_ledger|ordinary_draft_win_award|ordinary_draft_revision/i.test(sql))return 'world';
   if(/gameplay_identity_sessions|gameplay_identity_devices|gameplay_identity_actors/i.test(sql))return 'identity';
   return 'other';
  }
  function wrap(stmt,kind){const proxy={bind(...v){return wrap(stmt.bind(...v),kind)}};
   for(const op of ['first','all','run','raw'])proxy[op]=(...a)=>record(kind,op,1,()=>stmt[op](...a));
   raw.set(proxy,{stmt,kind});return proxy;
  }
  const binding={prepare(sql){return wrap(real.prepare(sql),category(sql))},batch(stmts){
   const entries=stmts.map(x=>raw.get(x));assert.ok(entries.every(Boolean));
   const kind=entries.some(x=>x.kind==='world')?'world':'mixed';
   return record(kind,'batch',entries.length,()=>real.batch(entries.map(x=>x.stmt)));
  }};
  return {binding,reset(){metrics={}},read(){return Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,{...v,ms:Math.round(v.ms*10)/10}]))}};
 }

test('generated fictional ordinary signed profile and mailbox baseline versus grouped readiness',async()=>{
 assert.equal(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1,'1');assert.equal(entrypointFixture,true);
 const {db,dispose}=await openCombinedFixture();
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  const {installOrdinaryRepeatViewerEffect}=await import('../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs');
  // Exact prechange public staging source, deliberately fixture-only. Its four
  // original relative imports resolve as if still beside the staging module.
  const baselineBytes=readFileSync(new URL('./fixtures/ordinary-progress/r48-readiness-baseline.mjs.txt',import.meta.url));
  assert.equal(createHash('sha256').update(baselineBytes).digest('hex'),'adf0979f23d1a7a7ddb3952b692ed6d8263832a17c0b6f1dee67e1366c1006cb');
  const baselineSource=baselineBytes.toString('utf8'),stagingUrl=new URL('../staging/ordinary-fictional-entrypoint-draft.mjs',import.meta.url);
  const specifiers=[
   '../src/ordinary-progress/ordinary-staging-composition-draft.mjs',
   './ordinary-fictional-npc-rehearsal-draft.mjs',
   '../src/ordinary-progress/ordinary-npc-style-judges.local.mjs',
   '../test/ordinary-progress-plan-fictional.json'
  ];
  const importLines=baselineSource.split('\n').filter(line=>line.startsWith('import '));
  assert.equal(importLines.length,specifiers.length);
  let mappedBaseline=baselineSource;
  for(const specifier of specifiers){
   const matches=importLines.filter(line=>line.includes("from '"+specifier+"'"));
   assert.equal(matches.length,1);
   const line=matches[0],replacement=line.replace("from '"+specifier+"'","from '"+new URL(specifier,stagingUrl).href+"'");
   mappedBaseline=mappedBaseline.replace(line,replacement);
  }
  const {createOrdinaryFictionalEntrypoint:baseline}=await import('data:text/javascript;base64,'+Buffer.from(mappedBaseline).toString('base64'));
  const {createOrdinaryFictionalEntrypoint:candidate}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  let clock=Date.now(),nonce=900;
  // Existing accepted test-only P-256 generation; never an owner device key,
  // never the closed hosted adapter or actual login ceremony.
  const a=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000001',tag:'batch_latency_owner',now:clock,origin});
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  await installOrdinaryRepeatViewerEffect(db);
  const original=baseline({now:()=>clock}),improved=candidate({now:()=>clock});
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000',ORDINARY_STAGING_PRIVATE_NPC_REPLIES:'fictional-private-npc-replies-v1',ORDINARY_STAGING_PRIVATE_NPC_STICKERS:'fictional-private-npc-stickers-v1'};
  const entered=await original.fetch(await signedProfileFixtureRequest(a,{n:nonce++,now:clock,origin,method:'POST',path:'/v1/ordinary-profile',body:'{"action":"enter"}'}),env);
  assert.equal(entered.status,200);assert.equal((await entered.json()).ordinaryProgress.progress.points,10);
  const before=await readOrdinaryProgressSnapshot(db);
  // Compare all old application tables by exact typed projected row values;
  // no values/SQL arguments/identities printed. Exclude SQLite internal tables.
  async function image(){
   const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY name").all()).results;
   const out=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);
    const rows=(await db.prepare('SELECT * FROM "'+name+'"').all()).results;
    out.push([name,rows.map(r=>JSON.stringify(r)).sort()]);
   }return out;
  }
  const oldImage=await image(),metrics=[],m=instrumentation(db);
  const measure=async(app,label,path,flags=env)=>{
   const signed=await signedProfileFixtureRequest(a,{n:nonce++,now:clock,origin,method:'GET',path});m.reset();
   const start=performance.now();const response=await app.fetch(signed,{...flags,DB:m.binding});const ms=Math.round((performance.now()-start)*10)/10;
   const categories=m.read(),body=await response.json();metrics.push({label,status:response.status,ms,dbCalls:Object.values(categories).reduce((a,v)=>a+v.calls,0),dbStatements:Object.values(categories).reduce((a,v)=>a+v.statements,0),categories});return {status:response.status,body};
  };
  const me='/v1/me',mail='/v1/ordinary/private-messages?after=0';
  const first=await measure(original,'baseline-me',me),second=await measure(improved,'candidate-me',me);assert.deepEqual(second,first);
  assert.equal(first.status,200);assert.equal(first.body.role,'citizen');assert.equal(first.body.ordinaryProgressMode,'server-owned');assert.equal(first.body.ordinaryProgress.kind,'available');assert.equal(first.body.ordinaryProgress.progress.points,10);
  const ownId=ordinaryNetworkActorId(a),reader=createOrdinaryProgressStore(db);
  // Independent oracle: unchanged full-snapshot reader + original own role filter
  // and projection. Both R48 entrypoints import the current composition/store.
  assert.equal(before.snapshot.players.filter(p=>p.actorId===ownId&&p.role==='citizen').length,1);
  const oracle=await originalOwnProgressOracle(db,ownId);assert.equal(oracle.kind,'available');
  assert.deepEqual(await reader.readExistingOrdinaryCitizen(ownId),oracle);
  assert.equal(second.body.actorId,a.personId);
  assert.deepEqual(second.body.ordinaryProgress,oracle);
  const crowdId=Object.keys(npcNames)[0];assert.ok(before.snapshot.players.some(p=>p.actorId===crowdId&&p.role==='crowd'));
  for(const id of [crowdId,'worldBank',ordinaryNetworkActorId({personId:'fictional_missing_reader'})]){
   const unavailable=await originalOwnProgressOracle(db,id);
   assert.deepEqual(unavailable,{kind:'unavailable'});
   assert.deepEqual(await reader.readExistingOrdinaryCitizen(id),unavailable);
  }
  const box=await measure(original,'baseline-mailbox',mail),betterBox=await measure(improved,'candidate-mailbox',mail);assert.deepEqual(betterBox,box);
  assert.equal(box.status,200);assert.deepEqual(box.body.npcStickers,[]);assert.deepEqual(box.body.messages,[]);
  // Absent or false opt-ins retain existing mailbox and omit the sidecar.
  const {ORDINARY_STAGING_PRIVATE_NPC_REPLIES:_r,ORDINARY_STAGING_PRIVATE_NPC_STICKERS:_s,...off}=env;
  for(const [label,flags] of [['absent',off],['false',{...off,ORDINARY_STAGING_PRIVATE_NPC_REPLIES:'false',ORDINARY_STAGING_PRIVATE_NPC_STICKERS:'false'}]]){
   const x=await measure(original,'baseline-mailbox-'+label,mail,flags),y=await measure(improved,'candidate-mailbox-'+label,mail,flags);
   assert.deepEqual(x,y);assert.equal(x.status,200);assert.equal(Object.hasOwn(x.body,'npcStickers'),false);
  }
  assert.deepEqual(await image(),oldImage);assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  console.log('R121_NATIVE_OWN_PROGRESS_ORACLE_D1_PASS');
  // Disposable generated fixture only: remove required readiness trigger.
  await db.prepare('DROP TRIGGER ordinary_draft_npc_initiative_receipt_create').run();
  const rejectedBefore=await image();
  const requestBad=async app=>{const request=await signedProfileFixtureRequest(a,{n:nonce++,now:clock,origin,method:'GET',path:me});
   const response=await app.fetch(request,env);return {status:response.status,body:await response.text()};};
  const rejected=await requestBad(original),alsoRejected=await requestBad(improved);assert.deepEqual(rejected,alsoRejected);assert.equal(rejected.status,503);
  assert.deepEqual(await image(),rejectedBefore);assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  console.log('R48_SIGNED_COMPOSITION_EQUIVALENCE_D1_PASS');
  console.log(JSON.stringify({marker:'R48_SIGNED_COMPOSITION_EQUIVALENCE_D1_PASS',metrics,exactRowsUnchanged:true,canonicalMe:true,canonicalMailbox:true,flagsOff:true,missingSchema503:true,scope:'ordinary-fictional-composition-only',ownerLoginMeasured:false}));
 }finally{await dispose();}
});

async function originalOwnProgressOracle(db,actorId){
 const {snapshot}=await readOrdinaryProgressSnapshot(db);
 if(snapshot.players.filter(p=>p.actorId===actorId&&p.role==='citizen').length!==1)return {kind:'unavailable'};
 return projectOrdinaryPlayerProgress(snapshot,actorId);
}

// Actual native D1, separate disposable fictional fixtures, not a hosted DB.
// The mutation is explicit test setup; after it neither reader may write.
test('native own-progress read fails closed for missing actual dependencies',async()=>{
 assert.equal(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1,'1');
 const actorId='fictional_r121_reader';
 const mutants=[
  ['table','DROP TABLE ordinary_draft_win_award'],
  ['column','ALTER TABLE ordinary_draft_ledger RENAME COLUMN amount TO r121_missing_amount'],
  ['revision','DELETE FROM ordinary_draft_revision WHERE singleton=1']
 ];
 for(const [label,mutation] of mutants){
  const {db,dispose}=await openCombinedFixture();
  try{
   await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence,weekly,awards_known,week_start) VALUES (?,'citizen',10,0,0,0,0,1,0)").bind(actorId).run();
   const reader=createOrdinaryProgressStore(db);
   const expected=await originalOwnProgressOracle(db,actorId);
   assert.equal(expected.kind,'available');
   assert.deepEqual(await reader.readExistingOrdinaryCitizen(actorId),expected);
   await db.prepare(mutation).run();
   async function progressImage(){
    const schema=(await db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name IN ('ordinary_draft_progress','ordinary_draft_ledger','ordinary_draft_result','ordinary_draft_win_award','ordinary_draft_revision') ORDER BY name").all()).results;
    const rows=[];
    for(const {name,sql} of schema){
     assert.match(name,/^[a-zA-Z0-9_]+$/);
     rows.push([name,sql,(await db.prepare('SELECT * FROM "'+name+'"').all()).results.map(r=>JSON.stringify(r)).sort()]);
    }
    return rows;
   }
   const before=await progressImage();
   await assert.rejects(()=>originalOwnProgressOracle(db,actorId),undefined,label+' original snapshot');
   await assert.rejects(()=>reader.readExistingOrdinaryCitizen(actorId),undefined,label+' own view');
   assert.deepEqual(await progressImage(),before,label+' read mutated state');
   assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  }finally{await dispose();}
 }
 console.log('R121_NATIVE_OWN_PROGRESS_FAILURE_PARITY_D1_PASS');
});
