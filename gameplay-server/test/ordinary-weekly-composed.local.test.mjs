import {completeSqlStatements} from './fixtures/ordinary-progress/complete-sql-statements.local.mjs';
// R14 — weekly ordinary composed
// (DOT-CLAUDE01-R14-WEEKLY-ORDINARY-COMPOSED-20261225-0915)
//
// Two real domain-lifecycle A_WIN battles via runJointFixtureTransition (joint
// wrapper) on ONE local workerd D1, across a 7-day boundary:
//   Battle 1 at (T0 + WEEK - 1000): same week — weekly counter increments,
//              week_start stays T0
//   Battle 2 at (T0 + WEEK):        new week starts — weekly counter resets
//              to 0 then increments, week_start = T0 + WEEK
//
// nowMs is passed explicitly through the registered config — no production
// clock, no formula change, no auth/security, no production DB, no deploy.
//
// The existing pure-plan weekly test (ordinary-weekly-d1.local.test.mjs in
// #625) already confirms planOrdinaryD1Batch directly. R14 layers the full
// joint wrapper + real domain lifecycle on top.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import {
  registerOrdinaryJointFixture,
  runJointFixtureTransition,
} from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';

// ── Scratchpad root ───────────────────────────────────────────────────────────


// ── Load TacticalCombatLifecycleV1 (exact main 8c1af84e) ─────────────────────
// These public product modules publish their browser API on globalThis;
// repository package.json marks .js files as ESM, so require() returns no CJS API.
await import(new URL('../../docs/conflict/tactical-resolver.js', import.meta.url));
await import(new URL('../../docs/conflict/tactical-lifecycle.js', import.meta.url));
const lc = globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);

// ── config (PR #625 fictional, same as R10–R13) ───────────────────────────────
const BASE_CONFIG = JSON.parse(
  readFileSync(new URL('./ordinary-progress-plan-fictional.json', import.meta.url), 'utf8')
).config;

// ── Weekly time constants ─────────────────────────────────────────────────────
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;   // 604800000 ms
const T0      = 1798000000000;              // arbitrary epoch anchor (ms)
// Battle 1: 1 second before boundary — same week
const NOW_B1  = T0 + WEEK_MS - 1000;
// Battle 2: exactly at the boundary — new week triggers
const NOW_B2  = T0 + WEEK_MS;

// ── Run lifecycle to 'final' ─────────────────────────────────────────────────
// SEL_WIN = {r,o,N,S} for winner A, SEL_LOSE = {o,y,N,S} for loser B:
//   A pressure = CV[r](4)+atk(N)(1)+off(S)(-1) = 4
//   B defense  = CV[y](2)+grd(S)(2)+atk(N)(-1) = 3  → A hits (4>3, no color gap)
//   B pressure = CV[o](3)+1-1 = 3
//   A defense  = CV[o](3)+2-1 = 4                   → B doesn't hit (3≯4)
//   → A_WIN ✓
//   toneDelta = avgPower(winner)-avgPower(loser)
//             = (TONE_POWER[r](3)+TONE_POWER[o](2))/2 - (TONE_POWER[o](2)+TONE_POWER[y](1))/2
//             = 2.5 - 1.5 = 1 → repFromToneDelta(1) → winnerGain=1 → convert() fires ✓
const SEL_WIN  = { attackColor: 'r', defenseColor: 'o', attackType: 'N', defenseType: 'S', role: 'crowd' };
const SEL_LOSE = { attackColor: 'o', defenseColor: 'y', attackType: 'N', defenseType: 'S', role: 'crowd' };

function runLifecycleToFinal(battleId, nowMs) {
  const r0 = lc.createBattle({
    battleId, deadlineAt: nowMs + 60000,
    participants: { A: { id: 'npc_r14_winner', role: 'crowd' }, B: { id: 'npc_r14_loser', role: 'crowd' } },
    nowMs,
  });
  if (!r0.ok) throw new Error('createBattle: ' + JSON.stringify(r0));
  let { state } = r0;
  let r;
  r = lc.execute(state, { type: 'commit', actorId: 'npc_r14_winner', participantId: 'npc_r14_winner', commandId: battleId + ':cA', expectedVersion: state.version, selection: SEL_WIN }, nowMs);
  if (!r.ok) throw new Error('commitA: ' + JSON.stringify(r)); state = r.state;
  r = lc.execute(state, { type: 'commit', actorId: 'npc_r14_loser', participantId: 'npc_r14_loser', commandId: battleId + ':cB', expectedVersion: state.version, selection: SEL_LOSE }, nowMs);
  if (!r.ok) throw new Error('commitB: ' + JSON.stringify(r)); state = r.state;
  r = lc.execute(state, { type: 'reveal', actorId: 'system', participantId: null, commandId: battleId + ':rev', expectedVersion: state.version }, nowMs);
  if (!r.ok) throw new Error('reveal: ' + JSON.stringify(r)); state = r.state;
  r = lc.execute(state, { type: 'finalize', actorId: 'system', participantId: null, commandId: battleId + ':fin', expectedVersion: state.version, recognizedOutcome: state.mechanicalOutcome }, nowMs);
  if (!r.ok) throw new Error('finalize: ' + JSON.stringify(r)); state = r.state;
  if (state.phase !== 'final') throw new Error('expected final, got ' + state.phase);
  if (state.recognizedOutcome !== 'A_WIN') throw new Error('expected A_WIN, got ' + state.recognizedOutcome);
  return state;
}

// ── Workerd D1 helpers (fictional, persist:false) ─────────────────────────────
const schemaDir = new URL('./fixtures/ordinary-progress/', import.meta.url);
const sqlStatements = file =>
  completeSqlStatements(readFileSync(new URL(file, schemaDir), 'utf8'));

async function openD1(t) {
  const dir = mkdtempSync(join(tmpdir(), 'r14-weekly-d1-'));
  const cfgPath = join(dir, 'wrangler.json');
  writeFileSync(join(dir, 'fixture.mjs'), 'export default {fetch(){return new Response("r14-weekly")}}');
  writeFileSync(cfgPath, JSON.stringify({
    name: 'r14-weekly-ordinary-composed',
    main: 'fixture.mjs',
    compatibility_date: '2026-12-24',
    workers_dev: false,
    d1_databases: [{ binding: 'DB', database_name: 'fictional-r14-weekly', database_id: '00000000-0000-4000-8000-000000000014', remote: false }],
  }));
  const platform = await getPlatformProxy({ configPath: cfgPath, persist: false });
  t.after(async () => { await platform.dispose(); rmSync(dir, { recursive: true, force: true }); });
  return platform.env.DB;
}

async function seedD1(db) {
  for (const sql of [
    ...sqlStatements('ordinary-storage-draft.sql'),
    ...sqlStatements('ordinary-d1-revision-draft.sql'),
  ]) await db.prepare(sql).run();

  await db.prepare('CREATE TABLE gameplay_battles (battle_id TEXT PRIMARY KEY, phase TEXT NOT NULL, state_json TEXT NOT NULL)').run();

  // Seed with same values as the existing pure-plan weekly test in #625
  // (ordinary-weekly-d1.local.test.mjs: SEED[0]) so the weekly boundary math
  // produces the same concrete numbers: rep=45, influence=1, weekly=2, week_start=T0
  await db.batch([
    db.prepare('INSERT INTO ordinary_draft_progress VALUES (?,?,?,?,?,?,?,?,?)').bind('npc_r14_winner', 'crowd', 5,  45, 0, 1, 2, 0, T0),
    db.prepare('INSERT INTO ordinary_draft_progress VALUES (?,?,?,?,?,?,?,?,?)').bind('npc_r14_loser',  'crowd', 9,  0,  0, 0, 0, 0, null),
    db.prepare('INSERT INTO ordinary_draft_progress VALUES (?,?,?,?,?,?,?,?,?)').bind('fixture-pool',   'crowd', 0,  0,  0, 0, 0, 0, null),
  ]);
}

async function readSnapshot(db) {
  const [p, l, r, ws, v, battles] = await db.batch([
    db.prepare('SELECT actor_id AS actorId, points, rep, influence, weekly FROM ordinary_draft_progress ORDER BY rowid'),
    db.prepare('SELECT amount, battle_id AS relatedEvent, reason FROM ordinary_draft_ledger ORDER BY sequence'),
    db.prepare('SELECT battle_id AS battleId FROM ordinary_draft_result ORDER BY sequence'),
    db.prepare('SELECT actor_id AS actorId, week_start AS weekStart FROM ordinary_draft_progress ORDER BY rowid'),
    db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1'),
    db.prepare('SELECT battle_id AS battleId, phase, state_json AS stateJson FROM gameplay_battles ORDER BY battle_id'),
  ]);
  const weekStarts = Object.fromEntries(ws.results.map(x => [x.actorId, x.weekStart]));
  return {
    players: p.results,
    weekStarts,
    ledger: l.results,
    settled: r.results.map(x => x.battleId),
    revision: v.results[0].revision,
    finalBattles: battles.results,
  };
}

// ── Battle IDs ────────────────────────────────────────────────────────────────
const BATTLE_1 = 'r14-b1-same-week';    // A_WIN before 7-day boundary
const BATTLE_2 = 'r14-b2-new-week';     // A_WIN exactly at / after 7-day boundary

// ═══════════════════════════════════════════════════════════════════════════════
// Tests — single D1; two battles across 7-day boundary via joint wrapper
// ═══════════════════════════════════════════════════════════════════════════════
test('R14: weekly ordinary composed — two battles across 7-day boundary via joint wrapper', async t => {
  const db = await openD1(t);
  await seedD1(db);

  let snapB1, snapB2;

  // ── R14-01: Battle 1 — same week (T0 + WEEK - 1000) ──────────────────────
  await t.test('R14-01 Battle 1: A_WIN same week — week_start stays T0, weekly increments', async () => {
    const state = runLifecycleToFinal(BATTLE_1, NOW_B1);
    assert.strictEqual(state.recognizedOutcome, 'A_WIN');

    // Register config with explicit nowMs for this battle
    registerOrdinaryJointFixture(db, { ...BASE_CONFIG, nowMs: NOW_B1 });

    await db.prepare('INSERT INTO gameplay_battles VALUES (?,?,?)').bind(BATTLE_1, 'created', '{}').run();
    const write = db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?')
      .bind('final', JSON.stringify(state), BATTLE_1);
    await runJointFixtureTransition(db, write, state);

    snapB1 = await readSnapshot(db);
    const winner = snapB1.players.find(p => p.actorId === 'npc_r14_winner');
    assert.strictEqual(snapB1.settled.length, 1, 'one battle settled');
    assert.strictEqual(snapB1.settled[0], BATTLE_1);

    // Same week: week_start should remain T0 (not T0 + WEEK_MS - 1000)
    assert.strictEqual(snapB1.weekStarts['npc_r14_winner'], T0, 'week_start unchanged — still same week');
    assert.ok(winner.weekly > 0, 'weekly counter incremented within same week');
    assert.ok(winner.points > 5, 'winner gained points');
    assert.ok(winner.rep < 45, 'rep consumed by influence conversion in same week');
    assert.ok(winner.influence >= 1, 'influence unchanged or increased');

    console.log(`R14-01: winner pts=${winner.points} rep=${winner.rep} inf=${winner.influence} weekly=${winner.weekly} weekStart=${snapB1.weekStarts['npc_r14_winner']}`);
    // Expected (from existing pure-plan test): pts=7, rep=19, inf=2, weekly=3, weekStart=T0
    assert.strictEqual(winner.points, 7);
    assert.strictEqual(winner.rep, 19);
    assert.strictEqual(winner.influence, 2);
    assert.strictEqual(winner.weekly, 3);
  });

  // ── R14-02: Battle 2 — new week (T0 + WEEK) ──────────────────────────────
  await t.test('R14-02 Battle 2: A_WIN new week — week_start resets to T0+WEEK, weekly=1', async () => {
    const state = runLifecycleToFinal(BATTLE_2, NOW_B2);
    assert.strictEqual(state.recognizedOutcome, 'A_WIN');

    // Re-register config with updated nowMs for second battle
    registerOrdinaryJointFixture(db, { ...BASE_CONFIG, nowMs: NOW_B2 });

    await db.prepare('INSERT INTO gameplay_battles VALUES (?,?,?)').bind(BATTLE_2, 'created', '{}').run();
    const write = db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?')
      .bind('final', JSON.stringify(state), BATTLE_2);
    await runJointFixtureTransition(db, write, state);

    snapB2 = await readSnapshot(db);
    const winner = snapB2.players.find(p => p.actorId === 'npc_r14_winner');
    assert.strictEqual(snapB2.settled.length, 2, 'two battles settled');

    // New week: week_start should reset to T0 + WEEK_MS (new week anchor)
    assert.strictEqual(snapB2.weekStarts['npc_r14_winner'], T0 + WEEK_MS,
      'week_start reset to T0+WEEK when boundary crossed');
    assert.strictEqual(winner.weekly, 1,
      'weekly counter reset to 0 on new week, then incremented to 1');
    assert.ok(winner.points > snapB1.players.find(p => p.actorId === 'npc_r14_winner').points, 'winner gained more points');

    console.log(`R14-02: winner pts=${winner.points} rep=${winner.rep} inf=${winner.influence} weekly=${winner.weekly} weekStart=${snapB2.weekStarts['npc_r14_winner']}`);
    // Expected (from existing pure-plan test): pts=9, rep=0, inf=3, weekly=1, weekStart=T0+WEEK_MS
    assert.strictEqual(winner.points, 9);
    assert.strictEqual(winner.rep, 0);
    assert.strictEqual(winner.influence, 3);
    assert.strictEqual(winner.weekly, 1);
    assert.strictEqual(snapB2.weekStarts['npc_r14_winner'], T0 + WEEK_MS);
  });

  // ── R14-03: Single snapshot — both battles settled, weekly boundary evident ─
  await t.test('R14-03 Single snapshot: 2 battles settled, weekly progression across boundary', async () => {
    // snapB2 already reflects the state after both battles
    assert.strictEqual(snapB2.settled.length, 2, '2 battles settled in one D1');
    assert.deepEqual(new Set(snapB2.settled), new Set([BATTLE_1, BATTLE_2]));
    assert.equal(snapB2.finalBattles.length, 2);
    for (const row of snapB2.finalBattles) {
      assert.equal(row.phase, 'final');
      assert.equal(JSON.parse(row.stateJson).recognizedOutcome, 'A_WIN');
    }

    // Ledger: both battles contributed rep_battle_win_delta entries for winner
    const winDeltaEntries = snapB2.ledger.filter(e => e.reason === 'rep_battle_win_delta');
    assert.strictEqual(winDeltaEntries.length, 2, 'two rep_battle_win_delta entries — one per battle');
    assert.deepEqual(winDeltaEntries.map(e => e.relatedEvent), [BATTLE_1, BATTLE_2]);

    // All ledger amounts positive
    assert.ok(snapB2.ledger.every(e => e.amount > 0), 'all ledger amounts positive');

    const winner = snapB2.players.find(p => p.actorId === 'npc_r14_winner');
    console.log(`R14-03 final snapshot: settled=${snapB2.settled.length} ledger=${snapB2.ledger.length}`);
    console.log(`R14-03: winner pts=${winner.points} rep=${winner.rep} inf=${winner.influence} weekly=${winner.weekly} weekStart=${snapB2.weekStarts['npc_r14_winner']}`);
  });

  // ── R14-04: Replay both battles — no double-accounting ────────────────────
  await t.test('R14-04 Replay both battles: no double-accounting', async () => {
    // Re-register with B1 nowMs; replay battle 1 (runLifecycleToFinal uses SEL_WIN/SEL_LOSE)
    registerOrdinaryJointFixture(db, { ...BASE_CONFIG, nowMs: NOW_B1 });
    const s1 = runLifecycleToFinal(BATTLE_1, NOW_B1);
    const w1 = db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?').bind('final', JSON.stringify(s1), BATTLE_1);
    await runJointFixtureTransition(db, w1, s1);

    // Re-register with B2 nowMs; replay battle 2
    registerOrdinaryJointFixture(db, { ...BASE_CONFIG, nowMs: NOW_B2 });
    const s2 = runLifecycleToFinal(BATTLE_2, NOW_B2);
    const w2 = db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?').bind('final', JSON.stringify(s2), BATTLE_2);
    await runJointFixtureTransition(db, w2, s2);

    const snapReplay = await readSnapshot(db);
    assert.deepEqual(snapReplay.players, snapB2.players, 'player state unchanged after both replays');
    assert.deepEqual(snapReplay.ledger, snapB2.ledger, 'complete product ledger unchanged after replays');
    assert.deepEqual(snapReplay.finalBattles, snapB2.finalBattles, 'saved final results unchanged after replay');
    assert.deepEqual(snapReplay.settled, snapB2.settled, 'settled list unchanged after replays');
    assert.deepEqual(snapReplay.weekStarts, snapB2.weekStarts, 'week_starts unchanged after replays');
    assert.strictEqual(snapReplay.revision, snapB2.revision, 'revision unchanged after replays');
    console.log('R14-04: both replays confirmed idempotent — no double-accounting');
  });

  // ── R14-05: Weekly counter progression — explicit boundary evidence ────────
  await t.test('R14-05 Weekly boundary evidence: before vs after T0+WEEK', async () => {
    // After Battle 1 (T0 + WEEK - 1000): same week, week_start=T0
    const w1After = snapB1.weekStarts['npc_r14_winner'];
    assert.strictEqual(w1After, T0, 'Battle 1: week_start = T0 (unchanged, same week)');
    assert.strictEqual(snapB1.players.find(p => p.actorId === 'npc_r14_winner').weekly, 3,
      'Battle 1: weekly=3 (started at 2, incremented by influence gain in same week)');

    // After Battle 2 (T0 + WEEK): new week, week_start=T0+WEEK
    const w2After = snapB2.weekStarts['npc_r14_winner'];
    assert.strictEqual(w2After, T0 + WEEK_MS, 'Battle 2: week_start = T0+WEEK (new week started)');
    assert.strictEqual(snapB2.players.find(p => p.actorId === 'npc_r14_winner').weekly, 1,
      'Battle 2: weekly=1 (counter reset then incremented in new week)');

    console.log(`R14-05: week boundary confirmed`);
    console.log(`  Battle 1 (T0 + WEEK - 1000): week_start=${w1After} = T0 ✓`);
    console.log(`  Battle 2 (T0 + WEEK):         week_start=${w2After} = T0+WEEK ✓`);
    console.log(`  weekly progression: 2 → 3 (same week) → 1 (new week)`);
  });
});
