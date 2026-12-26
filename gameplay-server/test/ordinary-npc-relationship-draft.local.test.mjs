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
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'npc-pair-memory-')),path=join(dir,'world.sqlite');
const useD1=process.env.ORDINARY_NPC_PAIR_D1==='1';
let sqlite=useD1?null:new DatabaseSync(path),now=1798000000000,platform=null,openD1=null;
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 const cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-npc-pair-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-pair-memory',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 openD1=()=>getPlatformProxy({configPath:cfg,persist:{path:join(dir,'d1')}});
 platform=await openD1();
}
function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(r=>({...r}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
const db={prepare(sql){return useD1?platform.env.DB.prepare(sql):bind(sql)},async batch(stmts){if(useD1)return platform.env.DB.batch(stmts);sqlite.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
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
  ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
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
 assert.equal(await own(ids[0],ids[1]),null);
 const legacy=await battle('npc_hot','npc_weak',{scope:false});
 assert.equal(await own('npc_hot','npc_weak'),null);assert.equal(legacy.phase,'final');
 const first=await battle('npc_veteran','npc_hot');
 const old=await own('npc_hot','npc_veteran');
 assert.deepEqual(old,{eventId:'ordinary-result:'+first.battleId,createdAt:first.createdAt,opponentId:'npc_veteran',block:'defeat',messageId:'ordinary-result:'+first.battleId+':own-reaction:npc_hot'});
 assert.equal((await own('npc_veteran','npc_hot')).block,'victory');
 assert.equal(await rel('npc_veteran','npc_hot'),null);
 const second=await battle('npc_veteran','npc_weak');
 const hotFact=await rel('npc_hot','npc_veteran'),weakFact=await rel('npc_weak','npc_veteran');
 assert.equal(weakFact.eventId,'ordinary-result:'+second.battleId);
 assert.equal(hotFact.eventId,old.eventId);
 const third=await battle('npc_hot','npc_veteran');
 const vetFact=await rel('npc_veteran','npc_hot');
 assert.equal(vetFact.eventId,'ordinary-result:'+third.battleId);
 // Both product mirrors define the same existing phrases. No new language.
 for(const tree of ['docs','AsyncScene/Web']){
  const source=readFileSync(new URL('../../'+tree+'/npcs.js',import.meta.url),'utf8');
  const begin=source.indexOf('  const directRelationProfiles=Object.freeze('),end=source.indexOf('  NPC.ordinaryPairMemory=',begin);
  assert.ok(begin>=0&&end>begin);
  const profiles=JSON.parse(JSON.stringify(vm.runInNewContext(source.slice(begin,end)+'\ndirectRelationProfiles;')));
  for(const [id,fact] of [['npc_hot',hotFact],['npc_weak',weakFact],['npc_veteran',vetFact]])assert.deepEqual(fact.lines,profiles[id].defeat);
 }
 assert.equal(await own('npc_intruder','npc_veteran'),null);
 assert.equal(await own('npc_hot','npc_hot'),null);
 const before=await readOrdinaryProgressSnapshot(db);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 assert.deepEqual(await rel('npc_veteran','npc_hot'),vetFact);
 assert.deepEqual(await rel('npc_weak','npc_veteran'),weakFact);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
 await battle('npc_veteran','npc_hot',{pending:true});
 assert.equal(await own('npc_hot','npc_veteran'),null);
 assert.equal(await rel('npc_veteran','npc_hot'),null);
 assert.deepEqual(await rel('npc_weak','npc_veteran'),weakFact);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
 console.log(useD1?'ORDINARY_NPC_OWN_RELATIONSHIP_D1_PASS':'ORDINARY_NPC_OWN_RELATIONSHIP_SQLITE_PASS');
}finally{if(platform)await platform.dispose();if(sqlite)sqlite.close();rmSync(dir,{recursive:true,force:true});}
