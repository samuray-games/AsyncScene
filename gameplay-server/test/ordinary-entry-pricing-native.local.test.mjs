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
test('native incoming price and tax once; skipped receipt and zero defender untouched',async()=>{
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
  const incoming=createOrdinaryIncomingNpcDraft({...args,random:()=>sample,ensureCatalog:prepareNativeChatCatalogForWorker({DB:db},playerLine,{allowTypedOrdinaryNpc:true}),
   prepareNpcTurn:createOrdinaryPlayerNpcReadyDraft({db,now:()=>clock,pick:values=>values[0]}),
   buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  const send=async(p,op)=>incoming(await req(p,'/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:op})));
  let r=await send(a,'skip-one');assert.equal(r.status,200,await r.clone().text());assert.deepEqual(await r.json(),{kind:'skipped'});
  clock+=26000;sample=0.1;
  r=await send(a,'skip-one');assert.equal(r.status,200);assert.deepEqual(await r.json(),{kind:'skipped'});
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,0);
  const responses=await Promise.all([send(a,'real-one'),send(a,'real-one')]);const results=await Promise.all(responses.map(x=>x.json()));
  assert.ok(responses.every(x=>x.status===200||x.status===201),JSON.stringify(results));
  assert.equal(results[0].kind,'created');assert.equal(results[0].battleId,results[1].battleId);
  const id=results[0].battleId;
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  assert.equal((await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='npc_weak'")).points,26);
  assert.equal((await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='sink'")).points,2);
  assert.equal((await row("SELECT points FROM ordinary_draft_progress WHERE actor_id='worldBank'")).points,2);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_result')).n,0);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=?',id)).n,2);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=? AND result_ref IS NULL',id)).n,2);
  assert.deepEqual({...await row('SELECT npc_incoming,npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',id)},{npc_incoming:1,npc_opponent_id:'npc_weak'});
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='A'",id)).n,0);
  assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND ordinary_npc_id='npc_weak'",id)).n,1);
  assert.equal((await row('SELECT points FROM ordinary_draft_progress WHERE actor_id=?','ordinary-network-'+a.personId)).points,0);
  const read=prepareSignedChatBattleReadForWorker({DB:db,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'},()=>clock,ordinarySignedBattleLoader(args.resolveOrdinaryAdmission,roster));
  const view=await read(await req(a,'/v1/battles/'+id,'','GET'),id);assert.equal(view.npcInitiated,true);
  assert.equal(await read(await req(b,'/v1/battles/'+id,'','GET'),id),null);
  r=await send(b,'busy-other');assert.equal(r.status,200);assert.deepEqual(await r.json(),{kind:'skipped'});
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  console.log(process.env.ORDINARY_INCOMING_NPC_D1==='1'?'ORDINARY_ENTRY_PRICING_SIGNED_D1_PASS':'ORDINARY_ENTRY_PRICING_SIGNED_SQLITE_PASS');
 } finally {await dispose();}
});
