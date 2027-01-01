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
function open(mode){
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
async function openNative(mode){
 if(process.env.ORDINARY_INCOMING_NPC_D1!=='1')return open(mode);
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
for(const mode of ['before-deadline','after-deadline'])test('unsealed same-ID catalog retry '+mode,async()=>{
 const {db,dispose}=await openNative(mode);
 const execute=(q,...v)=>db.prepare(q).bind(...v).run(),row=(q,...v)=>db.prepare(q).bind(...v).first();
 try {
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=Date.now()-(mode==='after-deadline'?120000:0);
  const a=await insertFictionalProfileSession(db,{personId:'fictional_incoming_a',tag:'incoming_a',now:clock,origin});
  const people=new Map([[a.personId,{personId:a.personId,role:'citizen',displayName:'Fictional A'}]]);
  const roster=[{id:'npc_weak',role:'crowd',npc:true},{id:'npc_hot',role:'crowd',npc:true}];
  for(const [id,rank] of [['npc_weak',1],['npc_hot',7]])await execute("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,?)",id,rank);
  for(const id of ['sink','worldBank'])await execute("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)",id);
  await execute("UPDATE ordinary_draft_progress SET points=30 WHERE actor_id='npc_weak'");
  const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>clock,resolveOrdinaryAdmission:id=>people.get(id),isOrdinaryPairAvailable:()=>false,checkPair:box.Game.OrdinaryTerritory.checkPair,ordinaryNpcRoster:roster};
  const owner=createOrdinaryProfileAdmissionDraft(args);
  let n=1;const req=(p,path,body)=>signedProfileFixtureRequest(p,{n:n++,now:clock,origin,path,body,method:'POST'});
  assert.equal((await owner.enter(await req(a,'/v1/ordinary-profile','{"action":"enter"}'))).status,200);
  await execute('UPDATE ordinary_draft_progress SET points=0 WHERE actor_id=?','ordinary-network-'+a.personId);
  const actualReady=createOrdinaryPlayerNpcReadyDraft({db,now:()=>clock,pick:values=>values[0]});
  let catalogCalls=0;
  const actualCatalog=prepareNativeChatCatalogForWorker({DB:db},playerLine,{allowTypedOrdinaryNpc:true});
  const incoming=createOrdinaryIncomingNpcDraft({...args,random:()=>0.1,ensureCatalog:async id=>{catalogCalls++;if(catalogCalls===1)return false;return actualCatalog(id);},
   prepareNpcTurn:actualReady,
   buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  const sendSigned=async()=>incoming(await req(a,'/v1/ordinary/npc-initiative','{"clientOperationId":"unsealed-retry"}'));
  const first=await sendSigned();assert.equal(first.status,503,await first.clone().text());assert.deepEqual(await first.json(),{error:mode==='before-deadline'?'NPC_CATALOG_PENDING':'COMMIT_REJECTED'});
  const receipt=await row("SELECT battle_id,kind,npc_id FROM ordinary_draft_npc_initiative_receipt WHERE actor_id=? AND operation_id=?",a.personId,'npc-incoming/unsealed-retry');
  assert.equal(receipt.kind,'created');assert.equal(receipt.npc_id,'npc_weak');const id=receipt.battle_id;
  const count=async(table,where='',...v)=>(await row('SELECT COUNT(*) n FROM '+table+where,...v)).n;
  const snapshot=async()=>({battles:await count('gameplay_battles'),receipts:await count('ordinary_draft_npc_initiative_receipt'),ledger:await count('ordinary_draft_ledger',' WHERE battle_id=?',id),npc:(await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='npc_weak'")).points,sink:(await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='sink'")).points,bank:(await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='worldBank'")).points});
  const catalogs=async()=>({catalog:await count('gameplay_battle_text_catalogs',' WHERE battle_id=?',id),sealed:await count('gameplay_battle_text_catalogs',' WHERE battle_id=? AND sealed=1',id),offers:await count('gameplay_battle_text_offers',' WHERE battle_id=?',id),b:await count('gameplay_battle_text_commits'," WHERE battle_id=? AND side='B'",id)});
  assert.deepEqual(await catalogs(),{catalog:0,sealed:0,offers:0,b:0});
  const paid=await snapshot();assert.deepEqual(paid,{battles:1,receipts:1,ledger:2,npc:26,sink:2,bank:2});
  const state=JSON.parse((await row('SELECT state_json FROM gameplay_battles WHERE battle_id=?',id)).state_json);
  if(mode==='after-deadline') {clock=state.deadlineAt+1;assert.ok(Date.now()>state.deadlineAt);}
  else {clock+=1000;assert.ok(Date.now()<state.deadlineAt);}
  assert.equal((await row('SELECT phase FROM gameplay_battles WHERE battle_id=?',id)).phase,'created');
  const retry=await sendSigned();const result=await retry.json();const observed=await catalogs();
  assert.deepEqual(await snapshot(),paid);assert.deepEqual(await row("SELECT battle_id,kind,npc_id FROM ordinary_draft_npc_initiative_receipt WHERE actor_id=? AND operation_id=?",a.personId,'npc-incoming/unsealed-retry'),receipt);
  console.log('R233_NATIVE_OBSERVED '+JSON.stringify({mode,http:retry.status,result,observed,catalogCalls,deadline:state.deadlineAt,clock}));
  if(mode==='before-deadline'){assert.equal(retry.status,200);assert.deepEqual(result,{kind:'created',battleId:id,replayed:true});assert.deepEqual(observed,{catalog:1,sealed:1,offers:12,b:1});}
  else {assert.equal(retry.status,503);assert.deepEqual(result,{error:'COMMIT_REJECTED'});assert.deepEqual(observed,{catalog:0,sealed:0,offers:0,b:0});assert.deepEqual(JSON.parse((await row('SELECT state_json FROM gameplay_battles WHERE battle_id=?',id)).state_json),state);}
  console.log('R233_UNSEALED_CATALOG_DEADLINE_'+(process.env.ORDINARY_INCOMING_NPC_D1==='1'?'D1':'SQLITE')+'_PASS '+mode);
 } finally {await dispose();}
});
