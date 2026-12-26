import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';

const origin='https://ordinary-admission.example';
function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
async function openHumanPairFixture(){
 if(process.env.ORDINARY_HUMAN_PAIR_COOLDOWN_D1!=='1'){
  const {db,sql}=open();
  for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-human-pair-cooldown-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-human-pair-cooldown-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-human-pair-cooldown',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql'].map(f=>new URL(f,import.meta.url))];
  for(const file of files){
   const script=readFileSync(file,'utf8');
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

test('ordinary signed human pair cooldown after real final and expiry',async()=>{
 const {db,dispose}=await openHumanPairFixture();
 const realNow=Date.now;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=realNow(),n=1;const start=clock;Date.now=()=>clock;
  const people=[];
  for(const tag of ['a','b','c'])people.push(await insertFictionalProfileSession(db,{personId:'fictional_cooldown_'+tag,tag:'cooldown_'+tag,now:clock,origin}));
  const [a,b,c]=people;
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,ADMIN_CONTROL_TOKEN:'fictional-test-only'.padEnd(32,'_'),SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople:people.map(p=>({personId:p.personId,role:'citizen',displayName:'Fictional '+p.personId})),now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;},namedJudgeRoster:[],config,humanPairCooldown:true};
  const app=createOrdinaryStagingCompositionDraft(opts);
  const call=async(p,method,path,body)=>app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}));
  const list=async p=>(await (await call(p,'GET','/v1/players?scope=challengeable')).json()).players.map(x=>x.actorId);
  const create=(p,q,op)=>call(p,'POST','/v1/battles',JSON.stringify({opponentActorId:q.personId,clientOperationId:op}));
  for(const p of people)assert.equal((await call(p,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  assert.ok((await list(a)).includes(b.personId));
  let r=await create(a,b,'first-pair');assert.equal(r.status,201,await r.clone().text());const first=(await r.json()).battleId;
  for(const [p,attackType] of [[a,'N'],[b,'T']]){
   r=await call(p,'POST','/v1/battles/'+first+'/commit',JSON.stringify({commandId:'first-'+attackType,selection:{attackColor:'y',defenseColor:'y',attackType,defenseType:'C',role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType},defense:{offerId:'defense_C'}}}));assert.equal(r.status,200,await r.clone().text());
  }
  await app.scheduled({});const fact=await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(first).first();assert.equal(fact.phase,'final');
  assert.ok(!(await list(a)).includes(b.personId));assert.ok(!(await list(b)).includes(a.personId));assert.ok((await list(a)).includes(c.personId));
  r=await create(a,b,'first-pair');assert.equal(r.status,200);assert.equal((await r.json()).battleId,first);
  const saved=await readOrdinaryProgressSnapshot(db);
  r=await create(b,a,'repeat-before-window');assert.equal(r.status,404);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  clock=start+1000;
  r=await create(a,c,'other-pair');assert.equal(r.status,201,await r.clone().text());const other=(await r.json()).battleId;
  clock=start+61001;await app.scheduled({});assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(other).first()).phase,'expired');
  assert.ok(!(await list(c)).includes(a.personId));r=await create(c,a,'after-expiry');assert.equal(r.status,404);
  clock=start+179999;assert.ok(!(await list(b)).includes(a.personId));r=await create(b,a,'repeat-at-179999');assert.equal(r.status,404);
  clock=start+180000;assert.ok((await list(a)).includes(b.personId));assert.ok((await list(b)).includes(a.personId));
  const concurrent=await Promise.all([create(b,a,'repeat-at-180000'),create(b,a,'repeat-at-180000')]);
  assert.ok(concurrent.every(r=>r.status===200||r.status===201));
  const acknowledgements=await Promise.all(concurrent.map(r=>r.json()));
  assert.equal(acknowledgements[0].battleId,acknowledgements[1].battleId);assert.notEqual(acknowledgements[0].battleId,first);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_chat_battle_creates').first()).n,3);
  console.log(process.env.ORDINARY_HUMAN_PAIR_COOLDOWN_D1==='1'?'ORDINARY_HUMAN_PAIR_COOLDOWN_D1_PASS':'ORDINARY_HUMAN_PAIR_COOLDOWN_SQLITE_PASS');
 }finally{Date.now=realNow;await dispose();}
});
