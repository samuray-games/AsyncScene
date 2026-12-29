import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';

const origin='https://ordinary-admission.example';
const entrypointFixture=process.env.ORDINARY_COMBINED_ENTRYPOINT==='1';
const dailyRepUtcDraft=process.env.ORDINARY_DAILY_REP_UTC==='1';
if(dailyRepUtcDraft&&entrypointFixture)throw Error('Daily REP local config only');
const chatFixtureFiles=['ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql','ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'];
function fixtureScript(file){
 const source=readFileSync(file,'utf8');
 if(!String(file).endsWith('/ordinary-private-npc-pending-draft.sql'))return source;
 // Controlled fixture seed, original random capture separately tested.
 const token='(random() & 9007199254740991)';assert.equal(source.split(token).length-1,2);
 return source.replace(token,'4503599627370496').replace(token,'0');
}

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

test('native paid ordinary spectator vote fails after session revocation before atomic batch',async()=>{
 assert.equal(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1,'1');assert.equal(entrypointFixture,true);assert.equal(dailyRepUtcDraft,false);
 const {db,dispose}=await openCombinedFixture();
 const realNow=Date.now,realRandom=Math.random;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow(),n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const entrypoint=process.env.ORDINARY_COMBINED_ENTRYPOINT==='1';
  const people=[];
  for(const [i,tag] of ['alpha','bravo','viewer'].entries())people.push(await insertFictionalProfileSession(db,{personId:entrypoint?'a2000000-0000-4000-8000-00000000000'+(i+1):'fictional_cycle_'+tag,tag:'cycle_'+tag,now:clock,origin}));
  const [a,b,viewer]=people;
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  if(dailyRepUtcDraft)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES ('daily_pool','pool',0,3,0,0)").run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople:people.map(p=>({personId:p.personId,role:'citizen',displayName:'Fictional '+p.personId})),now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config:{...config,dailyRepUtcDraft},humanPairCooldown:true,mixed:true,combinedPaidVotes:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,playerNpcIncomingDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const stageEnv={...env,ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4'};
  const createApp=()=>entrypoint?createOrdinaryFictionalEntrypoint({now:()=>clock}):createOrdinaryStagingCompositionDraft(opts);
  let app=createApp();
  const call=async(p,method,path,body)=>app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}),stageEnv);
  const enter=async p=>{const r=await call(p,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(r.status,200,await r.clone().text());return r.json();};
  const read=async(p,path)=>{const r=await call(p,'GET',path);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const commit=(p,id,op,attackType,defenseType,finalText)=>call(p,'POST','/v1/battles/'+id+'/commit',JSON.stringify({commandId:op,selection:{attackColor:'y',defenseColor:'y',attackType,defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType,...(finalText?{finalText}:{})},defense:{offerId:'defense_'+defenseType}}}));
  if(entrypoint){
   // This is a correctly seeded personal-v3-shaped fixture, but without the
   // planned repeat viewer overlay it must reject v4 before admitting anyone.
   const rejected=await call(a,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(rejected.status,503);
   assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,0);
   const {installOrdinaryRepeatViewerEffect}=await import('../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs');await installOrdinaryRepeatViewerEffect(db);
  }
  const p0=await enter(a),q0=await enter(b),v0=await enter(viewer);assert.equal(p0.ordinaryProgress.progress.points,10);assert.equal(q0.ordinaryProgress.progress.points,10);assert.equal(v0.ordinaryProgress.progress.points,10);
  const firstResponse=await call(a,'POST','/v1/battles',JSON.stringify({opponentActorId:b.personId,clientOperationId:'cycle-human-first'}));assert.equal(firstResponse.status,201,await firstResponse.clone().text());const first=(await firstResponse.json()).battleId;
  assert.equal((await read(a,'/v1/me')).ordinaryProgress.progress.points,9);
  for(const [p,t,d] of [[a,'N','C'],[b,'T','S']]){const r=await commit(p,first,'cycle-human-'+t,t,d);assert.equal(r.status,200,await r.clone().text());}
  const firstVote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',first);assert.ok(firstVote);
  const publicDirectory=await read(viewer,'/v1/battles?scope=public');assert.ok(publicDirectory.battles.some(x=>x.battleId===first));
  const eligibility=await read(viewer,'/v1/battles/'+first+'/votes');assert.equal(eligibility.eligible,true);

  // Frozen actual composition and active viewer: hold exactly the native
  // four-statement signed paid-ballot batch before its authority claim.
  // Only this fresh generated fixture is revoked; no real identities or host.
  let hit=0,arrival,release,started=0;const reached=new Promise(r=>arrival=r),wait=new Promise(r=>release=r);const meta=new WeakMap();
  function wrap(st,sql){const proxy={bind(...a){return wrap(st.bind(...a),sql)}};for(const op of ['first','all','run','raw'])proxy[op]=(...a)=>st[op](...a);meta.set(proxy,{st,sql});return proxy;}
  const gateDb={prepare(sql){return wrap(db.prepare(sql),sql)},async batch(stmts){const m=stmts.map(s=>meta.get(s));assert.ok(m.every(Boolean));if(m.some(s=>s.sql.includes('INSERT INTO ordinary_draft_viewer_vote_charge'))){assert.equal(m.length,4);assert.ok(m[0].sql.includes('INSERT INTO gameplay_identity_consumed_nonces'));hit++;arrival();await wait;started++;}return db.batch(m.map(x=>x.st));}};
  const image=async()=>{const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY name").all()).results;const r=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);const rows=(await db.prepare('SELECT * FROM "'+name+'"').all()).results;r.push([name,rows.map(x=>JSON.stringify(x)).sort()])}return r;};
  const before=await image();const beforeView=await readOrdinaryProgressSnapshot(db);
  const signed=await signedProfileFixtureRequest(viewer,{n:n++,now:clock,origin,method:'POST',path:'/v1/battles/'+first+'/votes',body:JSON.stringify({choice:'B'})});
  const heldApp=createOrdinaryFictionalEntrypoint({now:()=>clock});
  const pending=heldApp.fetch(signed,{...stageEnv,DB:gateDb});
  let timeout;
  try{
   await Promise.race([reached,new Promise((_,rej)=>{timeout=setTimeout(()=>rej(Error('GATE_NOT_REACHED')),15000)})]);
   assert.equal(hit,1);assert.equal(started,0);
   // Use existing schema's monotonic revocation on the locally generated viewer session only.
   const revoked=await db.prepare('UPDATE gameplay_identity_sessions SET revoked_at_ms=? WHERE session_id=? AND revoked_at_ms IS NULL').bind(clock,viewer.sessionId).run();
   assert.equal(revoked.meta.changes,1);
   assert.equal((await row('SELECT revoked_at_ms FROM gameplay_identity_sessions WHERE session_id=?',viewer.sessionId)).revoked_at_ms,clock);
   const afterRevoke=await image();
   assert.deepEqual(afterRevoke.filter((x,i)=>JSON.stringify(x)!==JSON.stringify(before[i])).map(x=>x[0]),['gameplay_identity_sessions']);
   release();
   const response=await pending;assert.equal(started,1);assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'COMMIT_REJECTED'});
   assert.deepEqual(await image(),afterRevoke);assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeView);
   assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?',firstVote.vote_id)).n,0);
   assert.equal((await row('SELECT status FROM gameplay_social_votes WHERE vote_id=?',firstVote.vote_id)).status,'open');
   const retry=await call(viewer,'POST','/v1/battles/'+first+'/votes',JSON.stringify({choice:'B'}));assert.equal(retry.status,401);
   const participant=await read(a,'/v1/battles/'+first);assert.ok(participant&&participant.phase!=='final');
   assert.deepEqual(await image(),afterRevoke);assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
   console.log(JSON.stringify({marker:'R54_PAID_VIEWER_REVOKE_BEFORE_NATIVE_BATCH_D1_PASS',eligibleBefore:true,actualFourStatementBatchHeld:true,oneSyntheticSessionRevoked:true,nativeDenied503:true,retryDenied401:true,noBallotChargeNonceGuardOrProgressChange:true,otherParticipantReadsOpen:true,localFictionalOnly:true}));
  }catch(err){release();await Promise.allSettled([pending]);throw err;}finally{clearTimeout(timeout);}
 }finally{Date.now=realNow;Math.random=realRandom;await dispose();}
});
