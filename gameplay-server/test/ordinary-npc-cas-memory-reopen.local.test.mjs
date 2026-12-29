// Actual native battle lifecycle + SQL transitions and canonical ordinary
// settlement on disposable SQLite; no HTTP, real identities or new owner.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {createOrdinaryScopedBattlePersistence} from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
import {createOrdinaryNpcPairMemoryDraft,createOrdinaryNpcRelationshipDraft} from '../src/ordinary-progress/ordinary-npc-relationship-draft.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'npc-pair-memory-')),path=join(dir,'world.sqlite');
const useD1=process.env.ORDINARY_NPC_PAIR_D1==='1';
assert.equal(useD1,true,'Native local D1 only');
let sqlite=useD1?null:new DatabaseSync(path),now=1798000000000,platform=null,openD1=null;
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 const cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-npc-pair-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-pair-memory',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 openD1=()=>getPlatformProxy({configPath:cfg,remoteBindings:false,persist:{path:join(dir,'d1')}});
 platform=await openD1();
}
function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(r=>({...r}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
let holdNextNativeBatch=null;
const db={prepare(sql){return useD1?platform.env.DB.prepare(sql):bind(sql)},async batch(stmts){if(useD1){if(holdNextNativeBatch){const h=holdNextNativeBatch;if(h.skip>0){h.skip--;assert.equal(stmts.length,5,"expected canonical snapshot read batch");}else{holdNextNativeBatch=null;assert.ok(stmts.length>6,"expected native write batch");console.log("ORDINARY_NPC_NATIVE_CAS_HELD_WRITE_STATEMENTS",stmts.length);h.reached();await h.release;}}if(stmts.length>6)console.log("ORDINARY_NPC_NATIVE_D1_WRITE_STATEMENTS",stmts.length);return platform.env.DB.batch(stmts);}sqlite.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const ids=['npc_hot','npc_weak','npc_veteran'];
const persistence=createOrdinaryScopedBattlePersistence(db,config);
const own=createOrdinaryNpcPairMemoryDraft(db),rel=createOrdinaryNpcRelationshipDraft(db);
const win={attackColor:'r',defenseColor:'o',attackType:'N',defenseType:'S',role:'crowd'};
const lose={attackColor:'o',defenseColor:'y',attackType:'N',defenseType:'S',role:'crowd'};
const phase=async(state,cmd)=>{
 const result=lc.execute(state,cmd,now);assert.ok(result.ok,JSON.stringify(result));
 const events=result.state.events.filter(e=>result.eventIds.includes(e.eventId));
 const st=db.prepare('INSERT INTO gameplay_apply_transition VALUES (?,?,?,?,?,?,?,?,?)').bind(state.battleId,state.version,cmd.commandId,JSON.stringify(cmd),result.code,JSON.stringify(result.eventIds),JSON.stringify(result.state),JSON.stringify(events),now);
 await persistence.runNativeTransition(st,result.state,now);
 return result.state;
};
let counter=0;
async function battle(a,b,{pending=false,scope=true}={}){
 now+=1000;counter++;
 const id='a1000000-0000-4000-8000-'+String(counter).padStart(12,'0');
 let s=lc.createBattle({battleId:id,createdAt:now,deadlineAt:now+60000,participants:{A:{id:a,role:'crowd'},B:{id:b,role:'crowd'}}}).state;
 const create=db.prepare('INSERT INTO gameplay_create_battle VALUES (?,?,?,?)').bind(id,JSON.stringify(s),JSON.stringify(s.events[0]),now);
 if(scope)await persistence.runOrdinaryCreation([create],s);else await db.batch([create]);
 if(pending)return s;
 for(const [type,actor,selection] of [['commit',a,win],['commit',b,lose],['reveal','system',null],['finalize','system',null]]){
  const c={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:id+':'+type+':'+actor,expectedVersion:s.version};
  if(selection)c.selection=selection;
  if(type==='finalize'){assert.equal(s.mechanicalOutcome,'A_WIN');c.recognizedOutcome=s.mechanicalOutcome;}
  s=await phase(s,c);
 }
 return s;
}
try{
 const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
  ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-named-judge-fixture.sql','ordinary-profile-admission-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
 for(const file of files){
  const sql=readFileSync(file,'utf8');
  if(!useD1){sqlite.exec(sql);continue;}
  const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for line in sys.stdin:
 for char in line:
  buffer+=char
  if char==';' and sqlite3.complete_statement(buffer):
   out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:sql,encoding:'utf8'}));
  for(const st of statements){
   const effective=st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();
   if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;
   await db.prepare(st).run();
  }
 }
 for(const id of [...ids,'worldBank','crowd_pool'])await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(id,ids.includes(id)?'crowd':'pool',30,3,0,0).run();

 // The two disjoint pairs already use accepted ordinary catalogue choices.
 const fresh=['npc_rin','npc_yuna','npc_queen','npc_sad','npc_meme','npc_troll'];
 for(const [i,id] of fresh.entries())await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(id,'crowd',30,3,0,[0,7,15,0,0,0][i]).run();
 const origin='https://fictional-staging.example';
 const makeApp=()=>createOrdinaryStagingCompositionDraft({env:{DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'},
  fixturePeople:[{personId:'fixture-a',role:'citizen',displayName:'Fictional A'},{personId:'fixture-b',role:'citizen',displayName:'Fictional B'}],now:()=>now,checkPair:()=>({ok:false}),buildGenesis:()=>null,isOrdinaryPairAvailable:()=>false,
  namedJudgeRoster:[...ids,...fresh].map(id=>({id,npc:true,role:'crowd'})),config});
 let app=makeApp();
 const oldId='b1000000-0000-4000-8000-000000000101',loserId='b1000000-0000-4000-8000-000000000102',winnerId='b1000000-0000-4000-8000-000000000103';
 const pick=arr=>()=>arr.shift();
 const old=await app.runOrdinaryNpcDirectRound({battleId:oldId,a:'npc_queen',b:'npc_rin',pick:pick([0,0,0,0])});
 assert.equal(old.kind,'saved');assert.equal(old.state.recognizedOutcome,'A_WIN');
 const oldFact=await app.readOwnNpcPairMemory('npc_rin','npc_queen');
 assert.equal(oldFact.eventId,'ordinary-result:'+oldId);assert.equal(oldFact.block,'defeat');
 const before=await readOrdinaryProgressSnapshot(db);
 // Hold precisely the genuine native batch at the D1 adapter boundary, not a
 // hand-written plan. The disjoint winner commits while this batch is held.
 let mark,unhold;
 const reached=new Promise(r=>mark=r),release=new Promise(r=>unhold=r);
 holdNextNativeBatch={reached:mark,release,skip:1};
 now+=1000;
 const held=app.runOrdinaryNpcDirectRound({battleId:loserId,a:'npc_queen',b:'npc_rin',pick:pick([0,0,0,0])}).then(value=>({value}),error=>({error}));
 try{
  await Promise.race([reached,held.then(r=>{throw Error('held native round did not reach batch: '+String(r.error??r.value?.kind));})]);
  now+=1000;
  const winner=await app.runOrdinaryNpcDirectRound({battleId:winnerId,a:'npc_yuna',b:'npc_sad',pick:pick([0,0,1,1])});
  assert.equal(winner.kind,'saved');assert.equal(winner.state.recognizedOutcome,'A_WIN');
  const afterWinner=await readOrdinaryProgressSnapshot(db);
  assert.equal(afterWinner.revision,before.revision+1);
  const winnerFact=await app.readOwnNpcPairMemory('npc_sad','npc_yuna');assert.equal(winnerFact.eventId,'ordinary-result:'+winnerId);
  unhold();
  const stale=await held;console.log('ORDINARY_NPC_NATIVE_CAS_STALE_KIND',stale.error?'rejected':stale.value?.kind);assert.ok(stale.error,'stale native batch must reject');
  assert.match(String(stale.error),/NOT NULL constraint failed: ordinary_draft_revision.revision/);
  async function verify(){
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterWinner);
   assert.deepEqual(await app.readOwnNpcPairMemory('npc_rin','npc_queen'),oldFact);
   assert.deepEqual(await app.readOwnNpcPairMemory('npc_sad','npc_yuna'),winnerFact);
   for(const table of ['gameplay_battles','ordinary_draft_battle_scope','ordinary_draft_result','gameplay_command_receipts','gameplay_event_outbox']){
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM '+table+' WHERE battle_id=?').bind(loserId).first()).n,0,table);
   }
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(winnerId).first()).n,1);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_event_outbox WHERE battle_id=? AND event_type=?').bind(winnerId,'battle.finalized').first()).n,1);
   assert.equal(afterWinner.snapshot.ledger.filter(e=>e.relatedEvent===loserId).length,0);
   assert.ok(afterWinner.snapshot.ledger.some(e=>e.relatedEvent===winnerId));
  }
  await verify();
  await platform.dispose();platform=await openD1();app=makeApp();
  await verify();
  console.log('ORDINARY_NPC_NATIVE_CAS_MEMORY_REOPEN_D1_PASS');
 }finally{unhold();await held;}
}finally{if(platform)await platform.dispose();if(sqlite)sqlite.close();rmSync(dir,{recursive:true,force:true});}
