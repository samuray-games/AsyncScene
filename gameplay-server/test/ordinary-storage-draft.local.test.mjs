import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync,mkdtempSync,rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initOrdinaryStorageDraft,readOrdinaryStorageDraft,settleOrdinaryStorageDraft } from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
const {config,cases}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
function dbFor(t,previous){const dir=mkdtempSync(join(tmpdir(),'ordinary-storage-draft-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const db=join(dir,'fictional.sqlite');initOrdinaryStorageDraft(db,previous);return db}
function same(actual,expected){
 for(const key of ['players','ledger','settled','localWeekly','localWinAwards','localRecognizedWins'])
  assert.deepEqual(actual[key],expected[key]??{});
}
const apply=(db,c)=>settleOrdinaryStorageDraft(db,c.state,c.recorded??null,config);
const childRead=(db)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./fixtures/ordinary-progress/ordinary-storage-draft.local.mjs',import.meta.url)),'read-fixture',db],{encoding:'utf8'}));
test('two consecutive ordinary decisive disputes share normalized progress and journal, matching prior checked snapshots',t=>{
 const db=dbFor(t,cases[0].previous);
 for(const c of cases.filter(c=>c.kind==='direct')){
  same(readOrdinaryStorageDraft(db).snapshot,c.previous);
  const result=apply(db,c);assert.equal(result.kind,'saved');same(result.snapshot,c.after);
  const read=readOrdinaryStorageDraft(db);
  const receipt=read.results.find(r=>r.battleId===c.state.battleId);
  assert.equal(receipt.recognizedOutcome,c.state.recognizedOutcome);
  assert.equal(receipt.winnerId,c.state.participants[c.state.recognizedOutcome[0]].id);
  assert.deepEqual(childRead(db),read);
  assert.equal(apply(db,c).kind,'replayed');assert.deepEqual(readOrdinaryStorageDraft(db),read);
 }
});
test('previously captured fictional vote B 5:2 and citizen milestone share one durable result',t=>{
 const c=cases.find(c=>c.kind==='vote'),db=dbFor(t,c.previous);
 const result=apply(db,c);assert.equal(result.kind,'saved');same(result.snapshot,c.after);
 const saved=readOrdinaryStorageDraft(db);
 const receipt=saved.results.find(r=>r.battleId===c.state.battleId);
 assert.equal(receipt.recognizedOutcome,'B_WIN');assert.equal(receipt.winnerId,c.state.participants.B.id);
 assert.equal(receipt.citizenWinnerId,c.state.participants.B.id);
 assert.equal(saved.snapshot.ledger.filter(e=>e.relatedEvent===receipt.battleId&&e.reason==='rep_win_progress_threshold').length,1);
 assert.deepEqual(childRead(db),saved);
 assert.equal(apply(db,c).kind,'replayed');assert.deepEqual(readOrdinaryStorageDraft(db),saved);
});
test('normal pending vote leaves storage untouched; ordinary fictional draw records itself without payment',t=>{
 const c=cases.find(c=>c.kind==='vote'),db=dbFor(t,c.previous);
 const before=readOrdinaryStorageDraft(db);
 assert.equal(settleOrdinaryStorageDraft(db,c.state,null,config).kind,'not_final');assert.deepEqual(readOrdinaryStorageDraft(db),before);
 // This is an explicitly fictional draw, not the historical captured B result.
 const drawn={...c,recorded:{...c.recorded,recognizedOutcome:'DRAW'}};
 const applied=apply(db,drawn);assert.equal(applied.kind,'saved');
 const after=readOrdinaryStorageDraft(db),receipt=after.results.find(r=>r.battleId===c.state.battleId);
 assert.equal(receipt.recognizedOutcome,'DRAW');assert.equal(receipt.winnerId,null);
 assert.deepEqual(after.snapshot.players,before.snapshot.players);
 assert.deepEqual(after.snapshot.ledger,before.snapshot.ledger);
 assert.equal(apply(db,drawn).kind,'replayed');assert.deepEqual(childRead(db),after);
});
