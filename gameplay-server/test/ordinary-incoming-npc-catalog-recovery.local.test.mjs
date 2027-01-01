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

// All cases are separate disposable fictional databases; injected producer
// failures are only at ordinary business callbacks, never at signed request verification.
for(const mode of ['normal','expired','race-expiry','partial','wrong-version','ready-fails'])test('catalog only recovery '+mode,async()=>{
 const {db,dispose}=await openNative();
 const execute=(q,...v)=>db.prepare(q).bind(...v).run(),row=(q,...v)=>db.prepare(q).bind(...v).first(),rows=async(q,...v)=>(await db.prepare(q).bind(...v).all()).results.map(x=>({...x}));
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=Date.now(),sample=0.1,n=1;
  const a=await insertFictionalProfileSession(db,{personId:'fictional_incoming_a',tag:'incoming_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'fictional_incoming_b',tag:'incoming_b',now:clock,origin});
  const people=new Map([[a.personId,{personId:a.personId,role:'citizen',displayName:'Fictional A'}],[b.personId,{personId:b.personId,role:'citizen',displayName:'Fictional B'}]]);
  const roster=[{id:'npc_weak',role:'crowd',npc:true},{id:'npc_hot',role:'crowd',npc:true},{id:'npc_villain',role:'crowd',npc:true}];
  for(const [id,rank] of [['npc_weak',1],['npc_hot',7],['npc_villain',1]])await execute("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,?)",id,rank);
  for(const id of ['sink','worldBank'])await execute("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)",id);
  await execute("UPDATE ordinary_draft_progress SET points=30 WHERE actor_id='npc_weak'");
  const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>clock,resolveOrdinaryAdmission:id=>people.get(id),isOrdinaryPairAvailable:()=>false,checkPair:box.Game.OrdinaryTerritory.checkPair,ordinaryNpcRoster:roster};
  const owner=createOrdinaryProfileAdmissionDraft(args);
  const req=(person,path,body,method='POST')=>signedProfileFixtureRequest(person,{n:n++,now:clock,origin,path,body,method});
  for(const person of [a,b])assert.equal((await owner.enter(await req(person,'/v1/ordinary-profile','{"action":"enter"}'))).status,200);
  await execute('UPDATE ordinary_draft_progress SET points=0 WHERE actor_id=?','ordinary-network-'+a.personId);
  const actualReady=createOrdinaryPlayerNpcReadyDraft({db,now:()=>clock,pick:values=>values[0]});
  const actualCatalog=prepareNativeChatCatalogForWorker({DB:db},playerLine,{allowTypedOrdinaryNpc:true});
  let catalogCalls=0,readyCalls=0,lateArmed=false;
  const guarded=new WeakSet(),wrapped={prepare(sql){const p=db.prepare(sql);if(!sql.includes('UPDATE ordinary_draft_npc_initiative_receipt')||!sql.includes('AND EXISTS('))return p;return {bind(...v){const q=p.bind(...v);guarded.add(q);return q;}};},async batch(stmts){const result=await db.batch(stmts);if(lateArmed&&stmts.some(x=>guarded.has(x))){lateArmed=false;clock+=61000;}return result;}};
  const incoming=createOrdinaryIncomingNpcDraft({...args,db:wrapped,random:()=>sample,ensureCatalog:async id=>{catalogCalls++;return catalogCalls===1?false:actualCatalog(id);},prepareNpcTurn:async id=>{readyCalls++;return mode==='ready-fails'?false:actualReady(id);},
   buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  const post=async(person,payload)=>incoming(await req(person,'/v1/ordinary/npc-initiative',JSON.stringify(payload)));
  const op='catalog-recovery-first',recover=(p,id=op)=>post(p,{clientOperationId:id,recoverCatalogOnly:true});
  const image=async()=>({battles:await rows('SELECT * FROM gameplay_battles ORDER BY battle_id'),receipts:await rows('SELECT * FROM ordinary_draft_npc_initiative_receipt ORDER BY actor_id,operation_id'),creates:await rows('SELECT * FROM ordinary_draft_chat_battle_creates ORDER BY battle_id'),ledger:await rows('SELECT * FROM ordinary_draft_ledger ORDER BY sequence'),progress:await rows('SELECT * FROM ordinary_draft_progress ORDER BY actor_id'),results:await rows('SELECT * FROM ordinary_draft_result ORDER BY sequence'),catalogs:await rows('SELECT * FROM gameplay_battle_text_catalogs ORDER BY battle_id'),offers:await rows('SELECT * FROM gameplay_battle_text_offers ORDER BY battle_id,side,channel,offer_id'),commits:await rows('SELECT * FROM gameplay_battle_text_commits ORDER BY battle_id,side')});
  const empty=await image();
  let response=await recover(a);assert.equal(response.status,404);assert.deepEqual(await response.json(),{error:'NOT_FOUND'});assert.deepEqual(await image(),empty);assert.equal(catalogCalls,0);
  response=await post(a,{clientOperationId:op});assert.equal(response.status,503,await response.clone().text());assert.deepEqual(await response.json(),{error:'NPC_CATALOG_PENDING'});
  const before=await image();assert.equal(before.battles.length,1);assert.equal(before.receipts.length,1);assert.equal(before.creates.length,1);assert.equal(before.receipts[0].kind,'created');assert.equal(before.receipts[0].npc_id,'npc_weak');
  const id=before.receipts[0].battle_id,deadline=JSON.parse(before.battles[0].state_json).deadlineAt;
  assert.equal(before.battles[0].battle_id,id);assert.equal(before.ledger.length,2);assert.equal(before.ledger.filter(r=>r.entry_id===id+':entry-debit:fee').length,1);
  assert.equal(before.results.length,0);assert.deepEqual(before.catalogs,[]);assert.deepEqual(before.offers,[]);assert.deepEqual(before.commits,[]);assert.equal(catalogCalls,1);assert.equal(readyCalls,0);
  response=await recover(b);assert.equal(response.status,404);assert.deepEqual(await response.json(),{error:'NOT_FOUND'});
  response=await recover(a,'absent-after-create');assert.equal(response.status,404);assert.deepEqual(await response.json(),{error:'NOT_FOUND'});
  response=await post(a,{clientOperationId:op,recoverOnly:true});assert.equal(response.status,409);assert.deepEqual(await image(),before);
  const assertEconomy=async()=>{const v=await image();for(const k of ['receipts','creates','ledger','progress','results'])assert.deepEqual(v[k],before[k],k);assert.equal(v.battles.length,1);assert.equal(v.battles[0].battle_id,id);assert.equal(JSON.parse(v.battles[0].state_json).deadlineAt,deadline);return v;};
  if(mode==='partial'||mode==='wrong-version'){
   const version=mode==='partial'?'ordinary-chat-existing-lines-v1':'fictional-other-catalog-v1';
   await execute("INSERT INTO gameplay_battle_text_catalogs(battle_id,catalog_version,normalization_version,expected_offer_count,manifest_sha256,sealed,created_at_ms) VALUES(?,?,?,4,?,0,?)",id,version,'chat01-unicode-words-ucd-15.0.0-v2','0'.repeat(64),clock);
   if(mode==='wrong-version'){
    for(const side of ['A','B'])for(const channel of ['attack','defense'])await execute('INSERT INTO gameplay_battle_text_offers(battle_id,side,channel,offer_id,phrase_text,word_signature) VALUES(?,?,?,?,?,?)',id,side,channel,'fixture-offer','fictional','[]');
    await execute('UPDATE gameplay_battle_text_catalogs SET sealed=1 WHERE battle_id=?',id);
   }
  }
  if(mode==='expired')clock=deadline+1;
  if(mode==='race-expiry')lateArmed=true;
  const failedImage=await image();
  response=await recover(a);
  if(mode==='race-expiry'){assert.equal(lateArmed,false,'actual signed effect completed before injected expiry');assert.ok(clock>deadline);}
  if(mode==='normal'){
   assert.equal(response.status,200,await response.clone().text());assert.deepEqual(await response.json(),{kind:'created',battleId:id,replayed:true});
   const saved=await assertEconomy();assert.equal(saved.catalogs.length,1);assert.equal(saved.catalogs[0].sealed,1);assert.equal(saved.catalogs[0].catalog_version,'ordinary-chat-existing-lines-v1');assert.equal(saved.offers.length,12);assert.equal(saved.commits.length,1);assert.equal(saved.commits[0].side,'B');assert.equal(saved.commits[0].ordinary_npc_id,'npc_weak');assert.equal(catalogCalls,2);assert.equal(readyCalls,1);
   response=await recover(a);assert.equal(response.status,200);assert.deepEqual(await response.json(),{kind:'created',battleId:id,replayed:true});assert.deepEqual(await image(),saved);
  }else if(mode==='ready-fails'){
   assert.equal(response.status,503,await response.clone().text());assert.deepEqual(await response.json(),{error:'COMMIT_REJECTED'});
   const saved=await assertEconomy();assert.equal(saved.catalogs.length,1);assert.equal(saved.catalogs[0].sealed,1);assert.equal(saved.offers.length,12);assert.deepEqual(saved.commits,[]);assert.equal(catalogCalls,2);assert.equal(readyCalls,1);
  }else{
   assert.equal(response.status,409,await response.clone().text());assert.deepEqual(await response.json(),{error:'COMMIT_REJECTED'});assert.deepEqual(await image(),failedImage);await assertEconomy();assert.equal(catalogCalls,1);assert.equal(readyCalls,0);
  }
  console.log('R234_CATALOG_ONLY_'+(process.env.ORDINARY_INCOMING_NPC_D1==='1'?'D1':'SQLITE')+' '+mode);
 }finally{await dispose();}
});
