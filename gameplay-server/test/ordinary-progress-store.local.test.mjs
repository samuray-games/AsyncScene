// One isolated canonical progress owner with the existing native fixture
// transition and reusable profile business service sharing its snapshot reader.
// No HTTP, account lifecycle, app bindings or real profile import.
import test from 'node:test';
import {assertValid} from '../../tools/social_wire_schema.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {initOrdinaryStorageDraft,readOrdinaryStorageDraft} from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
import {createOrdinaryNetworkEntry,createOrdinaryNetworkProfileView,ordinaryAllowedColorsByInfluence} from '../src/ordinary-progress/ordinary-network-entry.mjs';
import {createOrdinaryProgressStore,readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryBattlePersistence} from '../src/ordinary-progress/ordinary-battle-persistence.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const seed=JSON.parse(readFileSync(new URL('./ordinary-new-fictional-world.seed.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const nowMs=1798000000000,A='fictional_new_citizen',C='ordinary-network-fictional_new_citizen',B='npc_weak';
const revisionSql=readFileSync(new URL('./fixtures/ordinary-progress/ordinary-d1-revision-draft.sql',import.meta.url),'utf8');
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
async function writeNative(db,persistence,s){
 await db.prepare('INSERT INTO gameplay_battles VALUES (?,?,?)').bind(s.battleId,'created','{}').run();
 await persistence.runNativeTransition(db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?').bind('final',JSON.stringify(s),s.battleId),s);
}
test('server-owned ordinary business service reads missing without creation, admits once, and returns native saved balances',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ordinary-progress-owner-')),path=join(dir,'fictional.sqlite'),localPath=join(dir,'separate-local-wallet.json');
 let h;try{
  // Separate old fictional local wallet is not an input to service.
  const local=JSON.stringify({points:31,rep:5,wins:7,influence:3,history:['fictional-old-local-round']});writeFileSync(localPath,local);
  initOrdinaryStorageDraft(path,seed);
  h=connect(path);h.sqlite.exec(revisionSql);h.sqlite.exec('CREATE TABLE gameplay_battles (battle_id TEXT PRIMARY KEY,phase TEXT NOT NULL,state_json TEXT NOT NULL)');
  // The existing native result owner is registered only in this local fixture.
  const persistence=createOrdinaryBattlePersistence(h.db,{...config,nowMs});
  await writeNative(h.db,persistence,nativeWin('fictional-existing-service-battle',A));
  const service=createOrdinaryProgressStore(h.db),entry=createOrdinaryNetworkEntry(h.db,{personId:A}),before=await readOrdinaryProgressSnapshot(h.db);
  assert.equal(before.revision,1);
  assert.deepEqual(await service.readExistingOrdinaryCitizen(C),{kind:'unavailable'});
  assert.deepEqual(await readOrdinaryProgressSnapshot(h.db),before);
  const existing=await service.readExistingOrdinaryCitizen(A);
  assert.equal(existing.progress.points,12);assert.equal(existing.progress.rep,1);
  const person={personId:A,displayName:'Fictional Citizen',allowedColors:['y','o']};
  const view=createOrdinaryNetworkProfileView(h.db,person);
  const metadata={displayName:person.displayName,allowedColors:person.allowedColors};
  assertValid('meResponse',{actorId:A,displayName:'Fictional Legacy',role:'citizen',allowedColors:['y'],progress:{points:10,rep:0,wins:0}});
  const missing=await entry.readOwnOrdinaryProfile();
  const missingWire=await view.readOwnOrdinaryProfile();
  assert.deepEqual(missingWire,{...missing,...metadata});
  assertValid('meResponse',missingWire);
  assert.deepEqual(missing,{actorId:C,role:'citizen',ordinaryProgressMode:'server-owned',ordinaryProgress:{kind:'unavailable'}});
  assert.deepEqual(await readOrdinaryProgressSnapshot(h.db),before);
  const createdWire=await view.enterNewOrdinaryProfile();
  assertValid('meResponse',createdWire.profile);
  const {displayName,allowedColors,...profile}=createdWire.profile;
  assert.deepEqual({displayName,allowedColors},{displayName:person.displayName,allowedColors:['y']});
  const result={kind:createdWire.kind,profile};
  const admitted={kind:result.kind,view:result.profile.ordinaryProgress};
  assert.equal(result.profile.actorId,C);assert.equal(result.profile.ordinaryProgressMode,'server-owned');
  assert.equal(admitted.kind,'saved');assert.deepEqual(admitted.view.progress,{points:10,rep:0,wins:0,influence:0,weekly:{gained:0,startAt:0}});
  const initialized=await readOrdinaryProgressSnapshot(h.db);
  assert.equal(initialized.revision,2);assert.deepEqual(initialized.snapshot.players.slice(0,before.snapshot.players.length),before.snapshot.players);
  assert.deepEqual(initialized.snapshot.ledger,before.snapshot.ledger);assert.deepEqual(initialized.snapshot.settled,before.snapshot.settled);
  assert.deepEqual(await entry.enterNewOrdinaryProfile(),{kind:'already_present',profile:result.profile});
  assert.deepEqual(await readOrdinaryProgressSnapshot(h.db),initialized);
  await writeNative(h.db,persistence,nativeWin('fictional-admitted-service-battle',C));
  const won=await service.readExistingOrdinaryCitizen(C);
  assert.deepEqual(await entry.readOwnOrdinaryProfile(),{...result.profile,ordinaryProgress:won});
  const savedWire=await view.readOwnOrdinaryProfile();
  assert.deepEqual(savedWire,{...result.profile,ordinaryProgress:won,...metadata,allowedColors:['y']});
  assertValid('meResponse',savedWire);
  assertValid('meResponse',{...savedWire,ordinaryProgress:{kind:'available',progress:{...won.progress,weekly:null}}});
  assert.equal(won.progress.points,12);assert.equal(won.progress.rep,1);assert.equal(won.progress.wins,1);
  const saved=await readOrdinaryProgressSnapshot(h.db);assert.equal(saved.revision,3);assert.equal(saved.snapshot.settled.length,2);
  assert.deepEqual(await service.readExistingOrdinaryCitizen(A),existing);
  const receipts=readOrdinaryStorageDraft(path).results;
  assert.equal(receipts[1].winnerId,C);
  h.close();h=connect(path);
  const reopened=createOrdinaryProgressStore(h.db);
  const reopenedEntry=createOrdinaryNetworkEntry(h.db,{personId:A});
  const reopenedWire=createOrdinaryNetworkProfileView(h.db,{...person,displayName:'Fictional Renamed',allowedColors:['y','r']});
  const actualWire=await reopenedWire.readOwnOrdinaryProfile();
  assert.deepEqual(actualWire,{...savedWire,displayName:'Fictional Renamed'});
  assertValid('meResponse',actualWire);
  assert.deepEqual(await reopenedWire.enterNewOrdinaryProfile(),{kind:'already_present',profile:actualWire});
  assert.deepEqual(await reopenedEntry.readOwnOrdinaryProfile(),{...result.profile,ordinaryProgress:won});
  assert.deepEqual(await reopenedEntry.enterNewOrdinaryProfile(),{kind:'already_present',profile:{...result.profile,ordinaryProgress:won}});
  assert.deepEqual(await reopened.readExistingOrdinaryCitizen(C),won);
  assert.deepEqual(await reopened.admitNewOrdinaryCitizen(C),{kind:'already_present',view:won});
  assert.deepEqual(await readOrdinaryProgressSnapshot(h.db),saved);
  assert.equal(readFileSync(localPath,'utf8'),local);
  console.log('OWN_ORDINARY_PROFILE_SERVICE_NATIVE_WRITER_SAME_STORE',JSON.stringify({initial:admitted.view.progress,after:won.progress,prior:existing.progress,revision:saved.revision,receiptCount:receipts.length}));
 }finally{h?.close();rmSync(dir,{recursive:true,force:true});}
});

test('ordinary color view matches actual local canonical resolver across tier boundaries',()=>{
 const sandbox={console,setTimeout:()=>0,clearTimeout:()=>{}};sandbox.window=sandbox;
 runInNewContext(readFileSync(new URL('../../docs/data.js',import.meta.url),'utf8'),sandbox);
 const canonical=sandbox.Game.Data.allowedColorsByInfluence;
 for(let influence=0;influence<=120;influence++){
  assert.deepEqual(ordinaryAllowedColorsByInfluence(influence),Array.from(canonical(influence,'citizen')));
 }
 for(const invalid of [-1,1.5,NaN,Infinity,undefined,'6'])assert.throws(()=>ordinaryAllowedColorsByInfluence(invalid));
});
