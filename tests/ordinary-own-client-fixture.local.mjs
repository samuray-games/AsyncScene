// One isolated canonical progress owner with the existing native fixture
// transition and reusable profile business service sharing its snapshot reader.
// No HTTP, account lifecycle, app bindings or real profile import.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initOrdinaryStorageDraft,readOrdinaryStorageDraft} from '../gameplay-server/test/fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
import {createOrdinaryProgressStore,readOrdinaryProgressSnapshot} from '../gameplay-server/src/ordinary-progress/ordinary-progress-store.mjs';
import {registerOrdinaryJointFixture,runJointFixtureTransition} from '../gameplay-server/src/ordinary-progress/ordinary-joint-draft.local.mjs';
await import('../docs/conflict/tactical-resolver.js');
await import('../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const seed=JSON.parse(readFileSync(new URL('../gameplay-server/test/ordinary-new-fictional-world.seed.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('../gameplay-server/test/ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const nowMs=1798000000000,A='fictional_new_citizen',C='fictional_admitted_service',B='npc_weak';
const revisionSql=readFileSync(new URL('../gameplay-server/test/fixtures/ordinary-progress/ordinary-d1-revision-draft.sql',import.meta.url),'utf8');
function connect(path){
 const sqlite=new DatabaseSync(path);sqlite.exec('PRAGMA foreign_keys=ON');
 const bind=(sql,args=[])=>({sql,args,bind(...v){return bind(sql,v);},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}};},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(row=>({...row}))};},first(){const row=sqlite.prepare(sql).get(...args);return row?{...row}:null;}});
 const db={prepare(sql){return bind(sql)},async batch(stmts){
  sqlite.exec('BEGIN IMMEDIATE');try{
   const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());
   sqlite.exec('COMMIT');return out;
  }catch(e){sqlite.exec('ROLLBACK');throw e;}
 }};
 return {db,sqlite,close:()=>sqlite.close()};
}
function nativeWin(id,citizen){
 let r=lc.createBattle({battleId:id,deadlineAt:nowMs+60000,participants:{A:{id:citizen,role:'citizen'},B:{id:B,role:'crowd'}},nowMs});assert.ok(r.ok);let s=r.state;
 for(const [type,actor,selection] of [['commit',citizen,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'}],
 ['commit',B,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'crowd'}],['reveal','system',null],['finalize','system',null]]){
  const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:s.version};
  if(selection)cmd.selection=selection;
  if(type==='finalize'){assert.equal(s.socialOutcome,'NONE');cmd.recognizedOutcome=s.mechanicalOutcome;}
  r=lc.execute(s,cmd,nowMs);assert.ok(r.ok,JSON.stringify(r));s=r.state;
 }
 assert.equal(s.phase,'final');assert.equal(s.recognizedOutcome,'A_WIN');return s;
}
async function writeNative(db,s){
 await db.prepare('INSERT INTO gameplay_battles VALUES (?,?,?)').bind(s.battleId,'created','{}').run();
 await runJointFixtureTransition(db,db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?').bind('final',JSON.stringify(s),s.battleId),s);
}

export async function openOwnClientFixture(){
 const dir=mkdtempSync(join(tmpdir(),'ordinary-client-owner-')),path=join(dir,'fictional.sqlite');
 initOrdinaryStorageDraft(path,seed);const h=connect(path);h.sqlite.exec(revisionSql);
 h.sqlite.exec('CREATE TABLE gameplay_battles (battle_id TEXT PRIMARY KEY,phase TEXT NOT NULL,state_json TEXT NOT NULL)');
 registerOrdinaryJointFixture(h.db,{...config,nowMs});
 const service=createOrdinaryProgressStore(h.db);
 assert.equal((await service.admitNewOrdinaryCitizen(C)).kind,'saved');
 return {id:C,read:()=>service.readExistingOrdinaryCitizen(C),snapshot:()=>readOrdinaryProgressSnapshot(h.db),
  async settle(battleId='fictional-client-owner-battle'){const s=nativeWin(battleId,C);await writeNative(h.db,s);return lc.getPublicView(s,C);},
  close(){h.close();rmSync(dir,{recursive:true,force:true});}};
}
