// R14 fictional-only: existing rolling week + existing ordinary planner + fixture SQLite storage.
// Explicit test nowMs; no production clock. Optional MAIN_STATE: exact main 8c1af84e state.js for expected values.
import assert from 'node:assert/strict'; import { test } from 'node:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import vm from 'node:vm';
import { initOrdinaryStorageDraft, readOrdinaryStorageDraft, settleOrdinaryStorageDraft } from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
const DAY = 86400000, WEEK = 7 * DAY, T0 = 1798000000000;
const base = { pointRules: { BATTLE_WIN_TAKE: 2, RICH_THRESHOLD: 20, RICH_LOSS_EXTRA: 1 },
  repConfig: { INF_BASE: 16, INF_PER: 2, WEEKLY_SOFTCAP: 2, SOFTCAP_MULT: 2 }, progV2: true, taxRules: { rate: 0.25, fallback: 20 } };
const battle = (id, v) => ({ battleId: id, version: v, phase: 'final', recognizedOutcome: 'A_WIN', socialOutcome: 'NONE',
  events: [{ type: 'battle.finalized', eventId: id + ':final' }],
  participants: { A: { id: 'npc_fx_w', role: 'crowd' }, B: { id: 'npc_fx_l', role: 'crowd' } },
  commits: { A: { selection: { attackColor: 'o', defenseColor: 'o' } }, B: { selection: { attackColor: 'o', defenseColor: 'o' } } } });
const previous = { players: [
    { actorId: 'npc_fx_w', role: 'crowd', points: 5, rep: 45, wins: 0, influence: 1 },
    { actorId: 'npc_fx_l', role: 'crowd', points: 9, rep: 0, wins: 0, influence: 0 }],
  ledger: [], settled: [], localWeekly: { npc_fx_w: 2, npc_fx_l: 0 }, localWeekStart: { npc_fx_w: T0 }, localWinAwards: {}, localRecognizedWins: {} };
const childRead = db => JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('./fixtures/ordinary-progress/ordinary-storage-draft.local.mjs', import.meta.url)), 'read-fixture', db], { encoding: 'utf8' }));
const w = s => { const p = s.players.find(p => p.actorId === 'npc_fx_w'); return { rep: p.rep, influence: p.influence, weekly: s.localWeekly.npc_fx_w, weekStart: s.localWeekStart.npc_fx_w }; };
function dbFor(t) { const dir = mkdtempSync(join(tmpdir(), 'ordinary-weekly-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const db = join(dir, 'fictional.sqlite'); initOrdinaryStorageDraft(db, previous); return db; }

// Expected values from the exact existing main conversion (if MAIN_STATE given).
function mainExpected() {
  if (!process.env.MAIN_STATE) return null;
  const src = readFileSync(process.env.MAIN_STATE, 'utf8');
  const grab = h => { const s = src.indexOf(h); let i = src.indexOf('{', s), d = 0; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && --d === 0) break; } return src.slice(s, i + 1); };
  const text = ['function normalizeInfluenceWeek(', 'function getRepConfig(', 'function calculateInfluenceRepNeed(', 'function applyInfluenceConversionLoop(', 'function applyOrdinaryNpcRepConversion('].map(grab).join('\n');
  const npc = { id: 'npc_fx_w', npc: true, role: 'crowd', rep: 45, influence: 1, influenceProgress: { weeklyInfluenceGained: 2, weekStartAt: T0 } }, out = [];
  for (const now of [T0 + WEEK - 1, T0 + WEEK]) {
    npc.rep += 1; // rep_battle_win_delta for equal colors
    const ctx = vm.createContext({ Game: { Data: { PROGRESSION_V2: true, INF_BASE_COST: 16, INF_PER_LEVEL: 2, WEEKLY_SOFTCAP: 2, SOFTCAP_MULT: 2 } },
      State: { players: { npc_fx_w: npc }, me: { id: 'me' } }, Number, Math, Object, Date: { now: () => now } });
    vm.runInContext(text + "\napplyOrdinaryNpcRepConversion('npc_fx_w');", ctx);
    out.push({ rep: npc.rep, influence: npc.influence, weekly: npc.influenceProgress.weeklyInfluenceGained, weekStart: npc.influenceProgress.weekStartAt });
  }
  return out;
}

test('two real REP->influence conversions at 7d-1ms and 7d, persisted and reread', t => {
  const db = dbFor(t);
  const r1 = settleOrdinaryStorageDraft(db, battle('fx-week-1', 1), null, { ...base, nowMs: T0 + WEEK - 1 });
  assert.equal(r1.kind, 'saved');
  // week 1 still: need 18*1.5=27; 46-27=19; next need 20*2=40 -> stop
  assert.deepEqual(w(readOrdinaryStorageDraft(db).snapshot), { rep: 19, influence: 2, weekly: 3, weekStart: T0 });
  assert.deepEqual(w(childRead(db).snapshot), { rep: 19, influence: 2, weekly: 3, weekStart: T0 });
  const r2 = settleOrdinaryStorageDraft(db, battle('fx-week-2', 1), null, { ...base, nowMs: T0 + WEEK });
  assert.equal(r2.kind, 'saved');
  // exactly 7 days: reset; base need 16+2*2=20; 20-20=0
  const after = w(childRead(db).snapshot);
  assert.deepEqual(after, { rep: 0, influence: 3, weekly: 1, weekStart: T0 + WEEK });
  assert.deepEqual(w(readOrdinaryStorageDraft(db).snapshot), after);
  const expected = mainExpected();
  if (expected) assert.deepEqual([{ rep: 19, influence: 2, weekly: 3, weekStart: T0 }, after], expected);
  // ledger keeps both battles, one REP award each
  const reps = readOrdinaryStorageDraft(db).snapshot.ledger.filter(e => e.reason === 'rep_battle_win_delta').map(e => e.relatedEvent);
  assert.deepEqual(reps, ['fx-week-1', 'fx-week-2']);
  assert.equal(settleOrdinaryStorageDraft(db, battle('fx-week-2', 1), null, { ...base, nowMs: T0 + WEEK }).kind, 'replayed');
  assert.deepEqual(w(childRead(db).snapshot), after);
});

test('without explicit nowMs the previous draft behavior is unchanged (no roll): week 2 needs 40', t => {
  const db = dbFor(t);
  settleOrdinaryStorageDraft(db, battle('fx-week-1', 1), null, base);
  settleOrdinaryStorageDraft(db, battle('fx-week-2', 1), null, base);
  assert.deepEqual(w(readOrdinaryStorageDraft(db).snapshot), { rep: 20, influence: 2, weekly: 3, weekStart: T0 });
});
