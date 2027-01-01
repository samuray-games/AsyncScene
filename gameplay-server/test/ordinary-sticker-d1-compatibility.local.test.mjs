// Disposable native D1/workerd fixture only; never a hosted migration or server action.
// NOT_RUN candidate: requires existing local Wrangler runtime from current official harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';
const origin='https://ordinary-admission.example';
const source=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const fixture=f=>source('./fixtures/ordinary-progress/'+f);
const statements=script=>JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for char in sys.stdin.read():
 buffer+=char
 if char==';' and sqlite3.complete_statement(buffer):
  out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:script,encoding:'utf8'})).filter(st=>!/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim()));
const execute=async(db,script)=>{for(const st of statements(script))await db.prepare(st).run();};
const hashGit=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const receipt=fixture('ordinary-message-operation-draft.sql');
// Reconstruct the exact pre-sticker historical receipt, not a new schema.
const addedIdentityFence=`-- An outer INSERT OR IGNORE/REPLACE on a message can override the unique
-- index's conflict policy inside its receipt trigger. The explicit RAISE
-- retains original identity and aborts that whole outer statement.
CREATE TRIGGER ordinary_draft_message_operation_identity_fence
BEFORE INSERT ON ordinary_draft_message_operation
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_operation r
 WHERE r.author_actor_id=NEW.author_actor_id AND r.client_operation_id=NEW.client_operation_id)
 OR (NEW.kind IN ('public.create','private.create','npc-private-sticker.create') AND
 EXISTS(SELECT 1 FROM ordinary_draft_message_operation r WHERE r.entity_id=NEW.entity_id
   AND r.kind IN ('public.create','private.create','npc-private-sticker.create')))
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_IDENTITY_IMMUTABLE'); END;
`;
assert.equal(receipt.split(addedIdentityFence).length,2,'exact identity fence must be present once');
const preFenceReceipt=receipt.replace(addedIdentityFence,'');
assert.equal(hashGit(preFenceReceipt),'3325bba2940875a7903ede376bc21dac49e80ab4');
const oldReceipt=preFenceReceipt.replaceAll(",'npc-private-sticker.create'","");
const oldBlob='fbec1b3c5e641205e909834ec3e1f7d683ced17b',newBlob='f82f19dbdaea1c55d3620d1d74f7f741d51601fe';
const gameTables=['gameplay_battle_creations','gameplay_battle_creations_v6','gameplay_battle_persons','gameplay_battle_text_catalogs','gameplay_battle_text_commits','gameplay_battle_text_offers','gameplay_battles','gameplay_closed_draw_recognition','gameplay_command_receipts','gameplay_event_outbox','gameplay_social_ballots','gameplay_social_npc_ballots','gameplay_social_vote_deadlines','gameplay_social_votes'];
const qid=s=>{assert.match(s,/^[a-z][a-z0-9_]*$/);return '"'+s+'"';};
const sqls=async db=>(await db.prepare("SELECT type,name,sql FROM sqlite_master WHERE type IN ('trigger','view') ORDER BY name").all()).results;
const schema=async db=>(await db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name LIKE 'ordinary_draft_%' ORDER BY name").all()).results;
async function historicalFixture(db){
 assert.equal(hashGit(oldReceipt),oldBlob);assert.equal(hashGit(receipt),newBlob);
 const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>'../migrations/'+f),'../production/identity-session-schema.sql',
  ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql'].map(f=>'./fixtures/ordinary-progress/'+f)];
 for(const f of files)await execute(db,source(f));
 await execute(db,oldReceipt);
 for(const f of ['ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'])await execute(db,fixture(f));
 for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'])await execute(db,source(f));
}
async function logicalSnapshotColumns(db){
 const objects=(await db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') ORDER BY name").all()).results.map(r=>r.name).filter(n=>n.startsWith('ordinary_draft_')||gameTables.includes(n));
 const cols={};for(const name of objects){const first=await db.prepare('SELECT * FROM '+qid(name)+' LIMIT 1').first();cols[name]=first?Object.keys(first):(await db.prepare('PRAGMA table_info('+qid(name)+')').all()).results.map(r=>r.name);}
 return cols;
}
async function image(db,cols){
 const state={};for(const [name,columns] of Object.entries(cols))state[name]=(await db.prepare('SELECT '+columns.map(qid).join(',')+' FROM '+qid(name)).all()).results.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return state;
}
const newTables=['ordinary_draft_private_npc_reply','ordinary_draft_private_npc_pending','ordinary_draft_private_npc_followup','ordinary_draft_private_npc_sticker'];
// Transient fixture-only proof. Compare original typed row multisets in the
// SAME batch; no external SQL or caller-provided values/identifiers.
const guardRows='ordinary_draft_fixture_preservation_rows',guardCheck='ordinary_draft_fixture_preservation_check';
const preflightRows='ordinary_draft_fixture_preflight_rows',preflightCheck='ordinary_draft_fixture_preflight_check';
const guardTables=[guardRows,guardCheck,preflightRows,preflightCheck];
function fixtureRowMultiset(name,columns){
 assert.ok(columns.length>0&&columns.length<=63);
 const encoded=columns.flatMap(column=>{const c=qid(column);return ['typeof('+c+')',"CASE WHEN typeof("+c+")='real' THEN printf('%!.26g',"+c+") ELSE hex(CAST("+c+" AS BLOB)) END"];});
 return 'SELECT canonical_row,COUNT(*) multiplicity FROM (SELECT json_array('+encoded.join(',')+') canonical_row FROM '+qid(name)+') GROUP BY canonical_row';
}
// Read only self-generated fixture projections before the candidate batch.
// Keep canonical values private in process; no row logging or caller SQL.
async function readFixturePreflight(db,columns){
 const expected={};
 for(const [name,originalColumns] of Object.entries(columns)){
  const rows=(await db.prepare(fixtureRowMultiset(name,originalColumns)).all()).results;
  assert.ok(rows.every(r=>typeof r.canonical_row==='string'&&Number.isSafeInteger(r.multiplicity)&&r.multiplicity>0));
  expected[name]=Object.freeze(rows.map(r=>Object.freeze({canonical_row:r.canonical_row,multiplicity:r.multiplicity})));
 }
 return Object.freeze(expected);
}
function requireFixturePreflight(db,work,columns,expected){
 assert.deepEqual(Object.keys(expected).sort(),Object.keys(columns).sort());
 work.push(db.prepare('CREATE TABLE '+preflightRows+'(object_name TEXT NOT NULL,canonical_row TEXT NOT NULL,multiplicity INTEGER NOT NULL,PRIMARY KEY(object_name,canonical_row))'));
 work.push(db.prepare('CREATE TABLE '+preflightCheck+'(ok INTEGER NOT NULL CONSTRAINT fixture_preflight_equal CHECK(ok=1))'));
 for(const [name,originalColumns] of Object.entries(columns)){
  // Bound typed canonical multiset data only, one JSON array per fixture
  // object. Expected values never become SQL and no actual rows are logged.
  work.push(db.prepare("INSERT INTO "+preflightRows+"(object_name,canonical_row,multiplicity) SELECT ?,json_extract(value,'$.canonical_row'),json_extract(value,'$.multiplicity') FROM json_each(?)").bind(name,JSON.stringify(expected[name])));
  const current=fixtureRowMultiset(name,originalColumns);
  const saved='SELECT canonical_row,multiplicity FROM '+preflightRows+' WHERE object_name=?';
  work.push(db.prepare('INSERT INTO '+preflightCheck+'(ok) SELECT CASE WHEN NOT EXISTS('+saved+' EXCEPT '+current+') AND NOT EXISTS('+current+' EXCEPT '+saved+') THEN 1 ELSE 0 END').bind(name,name));
 }
 work.push(db.prepare('DROP TABLE '+preflightCheck),db.prepare('DROP TABLE '+preflightRows));
}
function openPreservationGuard(db,work,columns){
 work.push(db.prepare('CREATE TABLE '+guardRows+'(object_name TEXT NOT NULL,canonical_row TEXT NOT NULL,multiplicity INTEGER NOT NULL,PRIMARY KEY(object_name,canonical_row))'));
 work.push(db.prepare('CREATE TABLE '+guardCheck+'(ok INTEGER NOT NULL CONSTRAINT fixture_preservation_equal CHECK(ok=1))'));
 for(const [name,originalColumns] of Object.entries(columns)){
  const rows=fixtureRowMultiset(name,originalColumns);
  work.push(db.prepare('INSERT INTO '+guardRows+'(object_name,canonical_row,multiplicity) SELECT ?,canonical_row,multiplicity FROM ('+rows+')').bind(name));
 }
}
function closePreservationGuard(db,work,columns,{wrongExpected=false}={}){
 // Deliberately wrong expectation on a disposable proof copy only. No old
 // gameplay rows are altered: this changes only the transient expectation.
 if(wrongExpected)work.push(db.prepare('UPDATE '+guardRows+' SET multiplicity=multiplicity+1 WHERE object_name=?').bind('ordinary_draft_message_operation'));
 for(const [name,originalColumns] of Object.entries(columns)){
  const current=fixtureRowMultiset(name,originalColumns);
  const expected='SELECT canonical_row,multiplicity FROM '+guardRows+' WHERE object_name=?';
  work.push(db.prepare('INSERT INTO '+guardCheck+'(ok) SELECT CASE WHEN NOT EXISTS('+expected+' EXCEPT '+current+') AND NOT EXISTS('+current+' EXCEPT '+expected+') THEN 1 ELSE 0 END').bind(name,name));
 }
 work.push(db.prepare('DROP TABLE '+guardCheck),db.prepare('DROP TABLE '+guardRows));
}

// Not exported, hard-scoped to the disposable D1 fixture created below.
// Only existing ordinary receipt definitions in the separate synthetic copy
// are reconstructed; does not change auth, access or deployed configuration.
async function compatibleLocalFixture(db,{rollbackProof=false,preservationColumns=null,wrongExpected=false,preflightExpected=null}={}){
 const affected=(await db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND sql LIKE '%ordinary_draft_message_operation%'").all()).results;
 const previous=(await db.prepare('SELECT * FROM ordinary_draft_message_operation').all()).results;
 assert.ok(affected.length&&affected.every(r=>r.name.startsWith('ordinary_draft_')));
 const work=[];
 if(preflightExpected){assert.ok(preservationColumns);requireFixturePreflight(db,work,preservationColumns,preflightExpected);}
 if(preservationColumns)openPreservationGuard(db,work,preservationColumns);
 work.push(...affected.map(r=>db.prepare('DROP TRIGGER '+qid(r.name))));
 work.push(db.prepare('DROP TABLE ordinary_draft_message_operation'),...statements(receipt).map(st=>db.prepare(st)));
 for(const r of previous)work.push(db.prepare('INSERT INTO ordinary_draft_message_operation VALUES(?,?,?,?)').bind(r.author_actor_id,r.client_operation_id,r.kind,r.entity_id));
 for(const r of affected.filter(x=>!x.name.startsWith('ordinary_draft_message_operation_')))work.push(db.prepare(r.sql));
 // Reuse the accepted native positive fixture policy only for the newly
 // installed pending store on this disposable copy. Old messages have no
 // capture intent; the product trigger and source fixture are not modified.
 for(const f of ['ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql']){
  let script=fixture(f);
  if(!rollbackProof&&!preservationColumns&&f==='ordinary-private-npc-pending-draft.sql'){
   const token='(random() & 9007199254740991)';
   assert.equal(script.split(token).length-1,2);
   script=script.replaceAll(token,'0');
  }
  work.push(...statements(script).map(st=>db.prepare(st)));
 }
 if(preservationColumns)closePreservationGuard(db,work,preservationColumns,{wrongExpected});
 // A deliberate last-statement invariant failure on the separate rollback
 // copy only. The rollback run uses unconditioned exact pending fixture SQL.
 if(rollbackProof){
  work.push(db.prepare('CREATE TABLE ordinary_draft_fixture_rollback_probe(ok INTEGER NOT NULL CONSTRAINT fixture_rollback_only CHECK(ok=1))'));
  work.push(db.prepare('INSERT INTO ordinary_draft_fixture_rollback_probe(ok) VALUES(0)'));
 }
 await db.batch(work);
}
test('one disposable old native D1 world: preserve all logical history and a new ordinary contact sticker',async()=>{
 const {getPlatformProxy}=await import('wrangler');
 const folder=mkdtempSync(join(tmpdir(),'ordinary-sticker-d1-compatibility-')),cfg=join(folder,'wrangler.json');
 writeFileSync(join(folder,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-sticker-d1-compatibility-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-sticker-compatibility',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 const local=path=>getPlatformProxy({configPath:cfg,persist:{path},remoteBindings:false});
 const oldPath=join(folder,'old'),newPath=join(folder,'new'),recoveryPath=join(folder,'old-recovered'),rollbackPath=join(folder,'old-rollback-proof'),invariantPath=join(folder,'old-invariant-proof'),stalePath=join(folder,'old-stale-preflight-proof');
 let proxy=await local(oldPath),db=proxy.env.DB;
 const realNow=Date.now,realRandom=Math.random;
 try{
  await historicalFixture(db);
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow(),n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const people=[];
  for(const tag of ['alpha','bravo'])people.push(await insertFictionalProfileSession(db,{personId:'fictional_cycle_'+tag,tag:'cycle_'+tag,now:clock,origin}));
  const [a,b]=people;
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,publicChat:true,privateChat:true,revisionChat:true,moveChat:true,fixturePeople:people.map(p=>({personId:p.personId,role:'citizen',displayName:'Fictional '+p.personId})),now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config,humanPairCooldown:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,playerNpcIncomingDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  let app=createOrdinaryStagingCompositionDraft(opts);
  const call=async(p,method,path,body)=>app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}));
  const enter=async p=>{const r=await call(p,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(r.status,200,await r.clone().text());return r.json();};
  const read=async(p,path)=>{const r=await call(p,'GET',path);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const commit=(p,id,op,attackType,defenseType,finalText)=>call(p,'POST','/v1/battles/'+id+'/commit',JSON.stringify({commandId:op,selection:{attackColor:'y',defenseColor:'y',attackType,defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType,...(finalText?{finalText}:{})},defense:{offerId:'defense_'+defenseType}}}));
  const p0=await enter(a),q0=await enter(b);assert.equal(p0.ordinaryProgress.progress.points,10);assert.equal(q0.ordinaryProgress.progress.points,10);

  const created=await call(a,'POST','/v1/battles',JSON.stringify({opponentActorId:'npc_weak',clientOperationId:'preserve-npc-fight'}));assert.equal(created.status,201,await created.clone().text());const {battleId}=await created.json();
  const committed=await commit(a,battleId,'preserve-npc-commit','N','S','Я готов обсудить факты и ответить за свои слова.');assert.equal(committed.status,200,await committed.clone().text());
  const vote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',battleId);assert.ok(vote);
  clock=vote.deadline_at_ms+1;await app.scheduled({});
  const final=await read(a,'/v1/battles/'+battleId);assert.equal(final.phase,'final');
  const tally=await row('SELECT npc_count,human_count,count_a,count_b FROM gameplay_social_vote_deadlines WHERE vote_id=?',vote.vote_id);assert.equal(tally.npc_count,7);assert.equal(tally.human_count,0);assert.equal(tally.count_a+tally.count_b,7);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_npc_ballots WHERE vote_id=?',vote.vote_id)).n,7);
  const oldResponse=await call(a,'POST','/v1/ordinary/public-messages',JSON.stringify({type:'message.create',clientOperationId:'old_ordinary_text_001',content:{text:'Привет, Слабак. Хорошо поговорили.'}}));assert.equal(oldResponse.status,200,await oldResponse.clone().text());
  const oldAck=await oldResponse.json();assert.ok(oldAck.message.messageId);
  const oldHistory=await read(a,'/v1/battles?scope=public');assert.ok(oldHistory.ordinaryHistory.some(x=>x.battleId===battleId));
  const oldProgress=await readOrdinaryProgressSnapshot(db);
  const oldWitness=Object.fromEntries(await Promise.all(Object.keys(npcNames).map(async id=>[id,await app.readOwnNpcWitnessFact(id)])));
  const cols=await logicalSnapshotColumns(db),oldState=await image(db,cols),oldSchema=await schema(db),oldDefs=await sqls(db);
  const preflightExpected=await readFixturePreflight(db,cols);
  assert.ok(newTables.every(t=>!oldSchema.some(x=>x.name===t)));
  assert.ok(!cols.ordinary_draft_public_messages.includes('npc_reply_capture'));
  assert.ok(oldState.ordinary_draft_message_operation.some(r=>r.entity_id===oldAck.message.messageId&&r.kind==='public.create'));
  console.log('ORDINARY_STICKER_D1_OLD_NATIVE_GENERATED');
  await proxy.dispose();proxy=null;cpSync(oldPath,newPath,{recursive:true});cpSync(oldPath,recoveryPath,{recursive:true});cpSync(oldPath,rollbackPath,{recursive:true});cpSync(oldPath,invariantPath,{recursive:true});cpSync(oldPath,stalePath,{recursive:true});
  proxy=await local(recoveryPath);db=proxy.env.DB;
  assert.deepEqual(await image(db,cols),oldState);assert.deepEqual(await schema(db),oldSchema);assert.deepEqual(await sqls(db),oldDefs);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  console.log('ORDINARY_STICKER_D1_RECOVERY_PASS');
  await proxy.dispose();proxy=null;proxy=await local(rollbackPath);db=proxy.env.DB;
  assert.deepEqual(await image(db,cols),oldState);assert.deepEqual(await schema(db),oldSchema);assert.deepEqual(await sqls(db),oldDefs);
  await assert.rejects(compatibleLocalFixture(db,{rollbackProof:true}),/fixture_rollback_only/);
  const verifyRollback=async()=>{
   assert.deepEqual(await image(db,cols),oldState);assert.deepEqual(await schema(db),oldSchema);assert.deepEqual(await sqls(db),oldDefs);
   assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
   const rolledBack=await schema(db);
   assert.ok([...newTables,...guardTables,'ordinary_draft_fixture_rollback_probe'].every(t=>!rolledBack.some(x=>x.name===t)));
   assert.deepEqual((await db.prepare('SELECT * FROM ordinary_draft_message_operation').all()).results.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),oldState.ordinary_draft_message_operation);
  };
  await verifyRollback();
  await proxy.dispose();proxy=null;proxy=await local(rollbackPath);db=proxy.env.DB;await verifyRollback();
  console.log('ORDINARY_STICKER_D1_ATOMIC_ROLLBACK_PASS');
  // Separate unconditioned transition copy: deliberately wrong temporary
  // expectation must roll back; then demonstrate a real successful guard.
  await proxy.dispose();proxy=null;proxy=await local(invariantPath);db=proxy.env.DB;
  await verifyRollback();
  await assert.rejects(compatibleLocalFixture(db,{preservationColumns:cols,wrongExpected:true}),/fixture_preservation_equal/);
  await verifyRollback();
  await proxy.dispose();proxy=null;proxy=await local(invariantPath);db=proxy.env.DB;await verifyRollback();
  console.log('ORDINARY_STICKER_D1_IN_BATCH_INVARIANT_ROLLBACK_PASS');
  // Independent stale-preflight copy: one generated old logical value changes
  // between preflight and attempted transition; row counts remain unchanged.
  await proxy.dispose();proxy=null;proxy=await local(stalePath);db=proxy.env.DB;
  await verifyRollback();
  const beforeStale=await db.prepare('SELECT points FROM ordinary_draft_progress WHERE actor_id=?').bind('npc_weak').first();
  assert.ok(beforeStale);
  const changed=await db.prepare('UPDATE ordinary_draft_progress SET points=points+1 WHERE actor_id=?').bind('npc_weak').run();
  assert.equal(changed.meta.changes,1);
  const afterStale=await db.prepare('SELECT points FROM ordinary_draft_progress WHERE actor_id=?').bind('npc_weak').first();
  assert.equal(afterStale.points,beforeStale.points+1);
  const staleState=await image(db,cols);
  assert.notDeepEqual(staleState,oldState);
  assert.deepEqual(Object.fromEntries(Object.entries(staleState).map(([n,rows])=>[n,rows.length])),Object.fromEntries(Object.entries(oldState).map(([n,rows])=>[n,rows.length])));
  await assert.rejects(compatibleLocalFixture(db,{preservationColumns:cols,preflightExpected}),/fixture_preflight_equal/);
  const verifyStaleRejected=async()=>{
   // Preserve the now-current state BEFORE the attempted transition, including
   // the deliberate intervening fixture edit, not the stale expectation.
   assert.deepEqual(await image(db,cols),staleState);assert.deepEqual(await schema(db),oldSchema);assert.deepEqual(await sqls(db),oldDefs);
   assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
   const rolledBack=await schema(db);
   assert.ok([...newTables,...guardTables,'ordinary_draft_fixture_rollback_probe'].every(t=>!rolledBack.some(x=>x.name===t)));
  };
  await verifyStaleRejected();
  await proxy.dispose();proxy=null;proxy=await local(stalePath);db=proxy.env.DB;await verifyStaleRejected();
  console.log('ORDINARY_STICKER_D1_STALE_PREFLIGHT_REJECT_PASS');
  // Matching preflight: existing unconditioned invariant success path, not a
  // repeat of old random contact tests.
  await proxy.dispose();proxy=null;proxy=await local(invariantPath);db=proxy.env.DB;await verifyRollback();
  await compatibleLocalFixture(db,{preservationColumns:cols,preflightExpected});
  const verifyGuardSuccess=async()=>{
   assert.deepEqual(await image(db,cols),oldState);
   assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
   const current=await schema(db),defs=await sqls(db);
   assert.ok(guardTables.every(t=>!current.some(x=>x.name===t)));
   assert.ok(oldDefs.every(x=>defs.some(y=>x.name===y.name&&x.type===y.type&&x.sql===y.sql)));
   assert.ok(current.find(x=>x.name==='ordinary_draft_message_operation')?.sql.includes("'npc-private-sticker.create'"));
   assert.ok(current.find(x=>x.name==='ordinary_draft_message_entity_unique')?.sql.includes("'npc-private-sticker.create'"));
   const capture=(await db.prepare("PRAGMA table_info('ordinary_draft_public_messages')").all()).results.find(x=>x.name==='npc_reply_capture');
   assert.equal(capture?.notnull,1);assert.equal(String(capture?.dflt_value),'0');
   assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages WHERE npc_reply_capture<>0').first()).n,0);
   for(const table of newTables){assert.ok(current.some(x=>x.name===table&&x.type==='table'));assert.equal((await db.prepare('SELECT COUNT(*) n FROM '+qid(table)).first()).n,0);}
  };
  await verifyGuardSuccess();
  await proxy.dispose();proxy=null;proxy=await local(invariantPath);db=proxy.env.DB;await verifyGuardSuccess();
  console.log('ORDINARY_STICKER_D1_IN_BATCH_PRESERVATION_PASS',Object.keys(cols).length);
  console.log('ORDINARY_STICKER_D1_MATCHING_PREFLIGHT_PRESERVATION_PASS');
  await proxy.dispose();proxy=null;proxy=await local(newPath);db=proxy.env.DB;
  assert.deepEqual(await image(db,cols),oldState);
  await compatibleLocalFixture(db);
  assert.deepEqual(await image(db,cols),oldState);
  const current=await schema(db),defs=await sqls(db);
  const find=name=>current.find(x=>x.name===name)?.sql||'';
  assert.ok(find('ordinary_draft_message_operation').includes("'npc-private-sticker.create'"));
  assert.ok(find('ordinary_draft_message_entity_unique').includes("'npc-private-sticker.create'"));
  const capture=(await db.prepare("PRAGMA table_info('ordinary_draft_public_messages')").all()).results.find(x=>x.name==='npc_reply_capture');
  assert.equal(capture?.notnull,1);assert.equal(String(capture?.dflt_value),'0');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages WHERE npc_reply_capture<>0').first()).n,0);
  assert.ok(oldDefs.every(x=>defs.some(y=>x.name===y.name&&x.type===y.type&&x.sql===y.sql)));
  for(const table of newTables){assert.ok(current.some(x=>x.name===table&&x.type==='table'));assert.equal((await db.prepare('SELECT COUNT(*) n FROM '+qid(table)).first()).n,0);}
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  console.log('ORDINARY_STICKER_D1_TRANSITION_PRESERVES_OLD_STATE_PASS',Object.keys(cols).length,oldDefs.length);
  const nextOpts={...opts,env:{...env,DB:db}};
  app=createOrdinaryStagingCompositionDraft(nextOpts);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),oldProgress);
  assert.deepEqual((await read(a,'/v1/battles?scope=public')).ordinaryHistory,oldHistory.ordinaryHistory);
  assert.deepEqual(Object.fromEntries(await Promise.all(Object.keys(npcNames).map(async id=>[id,await app.readOwnNpcWitnessFact(id)]))),oldWitness);
  const disabled=await read(a,'/v1/ordinary/private-messages?after=0');assert.equal(Object.hasOwn(disabled,'npcStickers'),false);
  console.log('ORDINARY_STICKER_D1_DEFAULT_OFF_PASS');
  const enabled={...nextOpts,npcPrivateReplies:true,npcPrivateStickers:true};app=createOrdinaryStagingCompositionDraft(enabled);
  assert.deepEqual((await read(a,'/v1/ordinary/private-messages?after=0')).npcStickers,[]);
  clock++;
  const newText=await call(a,'POST','/v1/ordinary/public-messages',JSON.stringify({type:'message.create',clientOperationId:'new_ordinary_text_001',content:{text:'Ну что, продолжаем разговор.'}}));assert.equal(newText.status,200,await newText.clone().text());
  const newAck=await newText.json();
  const captured=await row('SELECT choice_sample,phrase_sample FROM ordinary_draft_private_npc_pending WHERE source_message_id=?',newAck.message.messageId);
  assert.ok(captured);assert.equal(captured.choice_sample,0);assert.equal(captured.phrase_sample,0);
  console.log('ORDINARY_STICKER_D1_NEW_CONTACT_CONTROLLED_SAMPLES');
  const newMail=await read(a,'/v1/ordinary/private-messages?after=0'),contact=(newMail.npcReplies||[]).find(x=>x.npcId==='npc_weak');
  if(!contact)console.log('ORDINARY_STICKER_D1_TYPED_STICKER_HOLD_NO_CONTACT');
  assert.ok(contact,'Required ordinary NPC contact was not produced; typed sticker acceptance is incomplete');
  const before=await image(db,cols);
  const stickerOp={type:'npc-private-sticker.create',clientOperationId:'native_preservation_sticker_001',npcId:contact.npcId,content:{stickerId:'046-0001'}};
  const sent=await call(a,'POST','/v1/ordinary/private-messages',JSON.stringify(stickerOp));assert.equal(sent.status,200,await sent.clone().text());const ack=await sent.json();
  assert.deepEqual((await (await call(a,'POST','/v1/ordinary/private-messages',JSON.stringify(stickerOp))).json()),ack);
  // Distinct valid catalogue B cannot reuse A's typed operation identity.
  // A fresh native signature is intentional, not a request-envelope replay.
  const stickerCols=await logicalSnapshotColumns(db),stickerImage=await image(db,stickerCols);
  assert.deepEqual(stickerImage.ordinary_draft_private_npc_sticker.map(x=>[x.message_id,x.npc_id,x.sticker_id,x.client_operation_id]),[[ack.message.messageId,contact.npcId,'046-0001',stickerOp.clientOperationId]]);
  const rejectedRequest=await signedProfileFixtureRequest(a,{n:n++,now:clock,origin,method:'POST',path:'/v1/ordinary/private-messages',body:JSON.stringify({...stickerOp,content:{stickerId:'046-0002'}})});
  const rejectedNonce=rejectedRequest.headers.get('Signature-Nonce');assert.ok(rejectedNonce);
  const rejectedSession=rejectedRequest.headers.get('Session-Id');assert.ok(rejectedSession);
  const consumed=()=>row('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces');
  const beforeConflictNonces=await consumed();
  const rejected=await app.fetch(rejectedRequest);assert.equal(rejected.status,403,await rejected.clone().text());assert.deepEqual(await rejected.json(),{error:'MESSAGE_REJECTED'});
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?',rejectedSession,rejectedNonce)).n,0);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_identity_effect_batch_guards WHERE session_id=? AND nonce=?',rejectedSession,rejectedNonce)).n,0);
  assert.deepEqual(await consumed(),beforeConflictNonces);assert.deepEqual(await image(db,stickerCols),stickerImage);
  const retryA=await call(a,'POST','/v1/ordinary/private-messages',JSON.stringify(stickerOp));assert.equal(retryA.status,200,await retryA.clone().text());assert.deepEqual(await retryA.json(),ack);
  assert.deepEqual(await image(db,stickerCols),stickerImage);
  await proxy.dispose();proxy=null;proxy=await local(newPath);db=proxy.env.DB;app=createOrdinaryStagingCompositionDraft({...enabled,env:{...env,DB:db}});
  assert.deepEqual((await read(a,'/v1/ordinary/private-messages?after=0')).npcStickers,[ack.message]);
  const reopenedA=await call(a,'POST','/v1/ordinary/private-messages',JSON.stringify(stickerOp));assert.equal(reopenedA.status,200,await reopenedA.clone().text());assert.deepEqual(await reopenedA.json(),ack);
  assert.deepEqual(await image(db,stickerCols),stickerImage);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?',rejectedSession,rejectedNonce)).n,0);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_identity_effect_batch_guards WHERE session_id=? AND nonce=?',rejectedSession,rejectedNonce)).n,0);
  console.log('ORDINARY_STICKER_D1_TYPED_PAYLOAD_CONFLICT_REOPEN_PASS');
  const after=await image(db,cols),newReceipt=after.ordinary_draft_message_operation.filter(x=>x.kind==='npc-private-sticker.create');
  assert.equal(newReceipt.length,1);assert.equal(newReceipt[0].entity_id,ack.message.messageId);after.ordinary_draft_message_operation=after.ordinary_draft_message_operation.filter(x=>x.kind!=='npc-private-sticker.create');
  assert.deepEqual(after,before);assert.deepEqual(await readOrdinaryProgressSnapshot(db),oldProgress);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  console.log('ORDINARY_STICKER_D1_TYPED_STICKER_PASS');
  console.log('ORDINARY_STICKER_D1_FULL_COMPATIBILITY_PASS');
 }finally{Date.now=realNow;Math.random=realRandom;if(proxy)await proxy.dispose();rmSync(folder,{recursive:true,force:true});}
});
