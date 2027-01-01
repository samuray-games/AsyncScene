import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { planOrdinaryD1Batch,applyOrdinaryD1Batch } from '../src/ordinary-progress/ordinary-d1-batch-plan.mjs';
import { initOrdinaryStorageDraft,readOrdinaryStorageDraft } from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
const {config,cases}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const revisionSchema=readFileSync(new URL('./fixtures/ordinary-progress/ordinary-d1-revision-draft.sql',import.meta.url),'utf8');
function fixture(t,previous){
 const dir=mkdtempSync(join(tmpdir(),'ordinary-d1-batch-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'fixture.sqlite');initOrdinaryStorageDraft(path,previous);
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON');db.exec(revisionSchema);t.after(()=>db.close());
 // This is a tiny SQLite-backed imitation of the documented D1 batch API:
 // the adapter under test can submit only prepared statements as one batch.
 let batches=0;
 const binding={
  prepare(sql){assert.ok(!/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT)\b/i.test(sql));return {bind(...args){return {sql,args}}}},
  async batch(steps){batches++;db.exec('BEGIN IMMEDIATE');try{for(const {sql,args} of steps)db.prepare(sql).run(...args);db.exec('COMMIT');return steps.map(()=>({success:true}));}catch(e){db.exec('ROLLBACK');throw e;}}
 };
 return {path,binding,batches:()=>batches,revision:()=>db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1').get().revision};
}
function actual(f){return readOrdinaryStorageDraft(f.path).snapshot}
function plan(f,c){return planOrdinaryD1Batch(c.state,c.recorded??null,actual(f),f.revision(),config)}
function exact(actual,expected){
 for(const key of ['players','ledger','settled','localWeekly','localWinAwards','localRecognizedWins'])assert.deepEqual(actual[key],expected[key]??{});
}
test('two consecutive ordinary results use one prepared batch each and match prior accepted product snapshots',async t=>{
 const f=fixture(t,cases[0].previous);
 for(const c of cases.filter(c=>c.kind==='direct')){
  const before=f.batches();
  assert.equal(await applyOrdinaryD1Batch(f.binding,plan(f,c)),'saved');
  assert.equal(f.batches(),before+1);exact(actual(f),c.after);
  assert.equal(await applyOrdinaryD1Batch(f.binding,plan(f,c)),'replayed');
  assert.equal(f.batches(),before+1);
 }
});
test('actual previously recorded fictional vote keeps milestone and exact ledger in a single batch',async t=>{
 const c=cases.find(x=>x.kind==='vote'),f=fixture(t,c.previous);
 assert.equal(await applyOrdinaryD1Batch(f.binding,plan(f,c)),'saved');
 exact(actual(f),c.after);assert.equal(f.batches(),1);
});
test('two ordinary plans from the same economy snapshot: recalculate the second after the first changes the balance',async t=>{
 const [a,b]=cases.filter(c=>c.kind==='direct'),f=fixture(t,a.previous);
 const first=plan(f,a),olderSecond=plan(f,b);
 await applyOrdinaryD1Batch(f.binding,first);
 const afterFirst=actual(f),rev=f.revision();
 // This normal stale product plan is rejected by the one local batch; existing
 // progress does not change before the game scheduler recalculates the next.
 await assert.rejects(applyOrdinaryD1Batch(f.binding,olderSecond));
 assert.deepEqual(actual(f),afterFirst);assert.equal(f.revision(),rev);
 await applyOrdinaryD1Batch(f.binding,plan(f,b));
 exact(actual(f),b.after);
});
