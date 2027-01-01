import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {createOrdinaryIncomingNpcDraft} from '../src/ordinary-progress/ordinary-incoming-npc-draft.mjs';
import {createOrdinaryPlayerNpcReadyDraft} from '../src/ordinary-progress/ordinary-player-npc-ready-draft.mjs';
import {ordinarySignedBattleLoader} from '../src/ordinary-progress/ordinary-signed-move-draft.mjs';
import {prepareSignedChatBattleReadForWorker,prepareNativeChatCatalogForWorker} from '../src/worker.js';
import {playerLine} from '../production/first-battle-existing-lines.mjs';
const origin='https://ordinary-incoming-fixture.example',settings={maxClockSkewMs:300000,maxBodyBytes:4096};
function open(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-entry-pricing-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
 for(const name of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'])sql.exec(read(name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,dispose:()=>sql.close()};
}
async function openNative(){
 if(process.env.ORDINARY_INCOMING_NPC_D1!=='1')return open();
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-incoming-npc-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-incoming-npc-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-incoming-npc',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(name=>new URL('../migrations/'+name,import.meta.url)),new URL('../production/identity-session-schema.sql',import.meta.url),
    ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-entry-pricing-draft.sql'].map(name=>new URL('./fixtures/ordinary-progress/'+name,import.meta.url)),
    ...['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'].map(name=>new URL(name,import.meta.url))];
  for(const file of files){
   const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for char in sys.stdin.read():
 buffer+=char
 if char==';' and sqlite3.complete_statement(buffer):
  out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:readFileSync(file,'utf8'),encoding:'utf8'}));
   for(const statement of statements){const effective=statement.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;await db.prepare(statement).run();}
  }
  return {db,async dispose(){await proxy.dispose();rmSync(dir,{recursive:true,force:true});}};
 }catch(error){if(proxy)await proxy.dispose();rmSync(dir,{recursive:true,force:true});throw error;}
}
for(const mode of ['normal','deadline-after-signed-effect','unsealed'])test('signed recover-only '+mode,async()=>{
 const {db,dispose}=await openNative();
 const execute=(q,...v)=>db.prepare(q).bind(...v).run(),row=(q,...v)=>db.prepare(q).bind(...v).first();
 try {
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=Date.now(),sample=0.9;
  const a=await insertFictionalProfileSession(db,{personId:'fictional_incoming_a',tag:'incoming_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'fictional_incoming_b',tag:'incoming_b',now:clock,origin});
  const people=new Map([[a.personId,{personId:a.personId,role:'citizen',displayName:'Fictional A'}],[b.personId,{personId:b.personId,role:'citizen',displayName:'Fictional B'}]]);
  const roster=[{id:'npc_weak',role:'crowd',npc:true},{id:'npc_hot',role:'crowd',npc:true},{id:'npc_villain',role:'crowd',npc:true}];
  for(const [id,rank] of [['npc_weak',1],['npc_hot',7],['npc_villain',1]])await execute("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,?)",id,rank);
  for(const id of ['sink','worldBank'])await execute("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)",id);
  await execute("UPDATE ordinary_draft_progress SET points=30 WHERE actor_id='npc_weak'");
  const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>clock,resolveOrdinaryAdmission:id=>people.get(id),isOrdinaryPairAvailable:()=>false,checkPair:box.Game.OrdinaryTerritory.checkPair,ordinaryNpcRoster:roster};
  const owner=createOrdinaryProfileAdmissionDraft(args);
  let n=1;const req=(p,path,body,method='POST')=>signedProfileFixtureRequest(p,{n:n++,now:clock,origin,path,body,method});
  for(const p of [a,b])assert.equal((await owner.enter(await req(p,'/v1/ordinary-profile','{"action":"enter"}'))).status,200);
  await execute('UPDATE ordinary_draft_progress SET points=0 WHERE actor_id=?','ordinary-network-'+a.personId);
  const actualReady=createOrdinaryPlayerNpcReadyDraft({db,now:()=>clock,pick:values=>values[0]});let failReady=true,catalogCalls=0,lateArmed=false;
  const actualCatalog=prepareNativeChatCatalogForWorker({DB:db},playerLine,{allowTypedOrdinaryNpc:true});
  const guarded=new WeakSet(),wrapped={prepare(sql){const p=db.prepare(sql);if(!sql.includes('UPDATE ordinary_draft_npc_initiative_receipt')||!sql.includes('AND EXISTS('))return p;return {bind(...v){const q=p.bind(...v);guarded.add(q);return q;}};},async batch(stmts){const result=await db.batch(stmts);if(lateArmed&&stmts.some(x=>guarded.has(x))){lateArmed=false;clock+=35000;}return result;}};
  const incoming=createOrdinaryIncomingNpcDraft({...args,db:wrapped,random:()=>sample,ensureCatalog:async id=>{catalogCalls++;return mode==='unsealed'?false:actualCatalog(id);},
   prepareNpcTurn:async id=>{if(failReady){failReady=false;return false;}return actualReady(id);},
   buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  const send=async(p,op)=>incoming(await req(p,'/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:op})));
  const recover=async(p,op,flag=true)=>incoming(await req(p,'/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:op,recoverOnly:flag})));
  const tally=async()=>({battles:(await row('SELECT COUNT(*) n FROM gameplay_battles')).n,receipts:(await row('SELECT COUNT(*) n FROM ordinary_draft_npc_initiative_receipt')).n,ledger:(await row('SELECT COUNT(*) n FROM ordinary_draft_ledger')).n});
  sample=0.1;
  const empty=await tally();assert.deepEqual(empty,{battles:0,receipts:0,ledger:0});
  let denied=await recover(a,'absent-before-create');assert.equal(denied.status,404);assert.deepEqual(await denied.json(),{error:'NOT_FOUND'});assert.deepEqual(await tally(),empty);
  denied=await recover(a,'absent-before-create',false);assert.equal(denied.status,400);assert.deepEqual(await tally(),empty);
  const first=await send(a,'postcommit-lost');assert.equal(first.status,503,await first.clone().text());assert.deepEqual(await first.json(),{error:mode==='unsealed'?'NPC_CATALOG_PENDING':'NPC_PREPARATION_PENDING'});assert.equal(catalogCalls,1);
  const saved=await row("SELECT battle_id,kind,npc_id FROM ordinary_draft_npc_initiative_receipt WHERE actor_id=? AND operation_id=?",a.personId,'npc-incoming/postcommit-lost');
  assert.equal(saved.kind,'created');const id=saved.battle_id;
  if(mode==='unsealed')assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battle_text_catalogs WHERE battle_id=?',id)).n,0);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'",id)).n,0);
  const read=prepareSignedChatBattleReadForWorker({DB:db,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'},()=>clock,ordinarySignedBattleLoader(args.resolveOrdinaryAdmission,roster));
  const view=await read(await req(a,'/v1/battles/'+id,'','GET'),id);
  assert.equal(view.npcInitiated,true);
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'",id)).n,0);
  const before=await row("SELECT points,rep,wins,influence FROM ordinary_draft_progress WHERE actor_id=?",saved.npc_id);
  assert.equal(saved.npc_id,'npc_weak');assert.equal(before.points,26);
  const economy=async()=>({npc:await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='npc_weak'"),sink:await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='sink'"),bank:await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='worldBank'"),ledger:await row("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=? AND result_ref IS NULL",id),result:await row("SELECT COUNT(*) n FROM ordinary_draft_result")});
  const paid=await economy();assert.equal(paid.sink.points,2);assert.equal(paid.bank.points,2);assert.equal(paid.ledger.n,2);assert.equal(paid.result.n,0);
  clock+=26000;
  const another=await send(a,'different-operation');assert.equal(another.status,200,await another.clone().text());assert.deepEqual(await another.json(),{kind:'skipped'});
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'",id)).n,0);
  assert.deepEqual(await row("SELECT points,rep,wins,influence FROM ordinary_draft_progress WHERE actor_id=?",saved.npc_id),before);
  assert.deepEqual(await economy(),paid);
  const beforeRecovery=await tally();
  denied=await recover(b,'postcommit-lost');assert.equal(denied.status,404);assert.deepEqual(await denied.json(),{error:'NOT_FOUND'});assert.deepEqual(await tally(),beforeRecovery);
  denied=await recover(a,'missing-after-create');assert.equal(denied.status,404);assert.deepEqual(await tally(),beforeRecovery);
  if(mode!=='normal'){lateArmed=mode==='deadline-after-signed-effect';const blocked=await recover(a,'postcommit-lost');assert.equal(blocked.status,409,await blocked.clone().text());assert.deepEqual(await tally(),beforeRecovery);assert.deepEqual(await economy(),paid);assert.equal(catalogCalls,1);assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'",id)).n,0);assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_catalogs WHERE battle_id=? AND sealed=1",id)).n,mode==='unsealed'?0:1);console.log('R232_SEALED_ONLY_NEGATIVE '+mode);return;}
  const retry=await recover(a,'postcommit-lost');assert.equal(retry.status,200,await retry.clone().text());assert.deepEqual(await retry.json(),{kind:'created',battleId:id,replayed:true});
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'",id)).n,1);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  assert.deepEqual(await row("SELECT points,rep,wins,influence FROM ordinary_draft_progress WHERE actor_id=?",saved.npc_id),before);
  assert.deepEqual(await economy(),paid);
  const recoveredAgain=await recover(a,'postcommit-lost');assert.equal(recoveredAgain.status,200);assert.deepEqual(await recoveredAgain.json(),{kind:'created',battleId:id,replayed:true});
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'",id)).n,1);assert.deepEqual(await economy(),paid);assert.deepEqual(await tally(),beforeRecovery);
  clock+=35000;const late=await recover(a,'postcommit-lost');assert.equal(late.status,409);assert.deepEqual(await tally(),beforeRecovery);assert.deepEqual(await economy(),paid);
  assert.equal(catalogCalls,1);console.log(process.env.ORDINARY_INCOMING_NPC_D1==='1'?'R232_SEALED_ONLY_NO_CREATE_OR_SECOND_FEE_D1':'R232_SEALED_ONLY_NO_CREATE_OR_SECOND_FEE_SQLITE');
 } finally {await dispose();}
});
