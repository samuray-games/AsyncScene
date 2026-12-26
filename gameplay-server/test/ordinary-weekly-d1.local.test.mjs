import {completeSqlStatements} from './fixtures/ordinary-progress/complete-sql-statements.local.mjs';
// R15 fictional-only: week start persists with the weekly counter through the existing D1 batch planner.
// Same scenario on (1) a SQLite-backed D1 batch shim and (2) actual local workerd D1 via wrangler getPlatformProxy
// (persist:false, no remote binding). Explicit test nowMs; no production clock.
import assert from 'node:assert/strict'; import { test } from 'node:test'; import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
import { planOrdinaryD1Batch, applyOrdinaryD1Batch } from '../src/ordinary-progress/ordinary-d1-batch-plan.mjs';
const DAY = 86400000, WEEK = 7 * DAY, T0 = 1798000000000;
const dir = new URL('./fixtures/ordinary-progress/', import.meta.url);
const statements = f => completeSqlStatements(readFileSync(new URL(f, dir), 'utf8'));
const config = { pointRules: { BATTLE_WIN_TAKE: 2, RICH_THRESHOLD: 20, RICH_LOSS_EXTRA: 1 },
  repConfig: { INF_BASE: 16, INF_PER: 2, WEEKLY_SOFTCAP: 2, SOFTCAP_MULT: 2 }, progV2: true, taxRules: { rate: 0.25, fallback: 20 } };
const battle = id => ({ battleId: id, version: 1, phase: 'final', recognizedOutcome: 'A_WIN', socialOutcome: 'NONE',
  events: [{ type: 'battle.finalized', eventId: id + ':final' }],
  participants: { A: { id: 'npc_fx_w', role: 'crowd' }, B: { id: 'npc_fx_l', role: 'crowd' } },
  commits: { A: { selection: { attackColor: 'o', defenseColor: 'o' } }, B: { selection: { attackColor: 'o', defenseColor: 'o' } } } });
const SEED = [['npc_fx_w', 'crowd', 5, 45, 0, 1, 2, 0, T0], ['npc_fx_l', 'crowd', 9, 0, 0, 0, 0, 0, null]];

async function read(db) {
  const [p, l, r, v] = await db.batch([
    db.prepare('SELECT actor_id AS actorId,points,rep,influence,weekly,week_start AS weekStart FROM ordinary_draft_progress ORDER BY rowid'),
    db.prepare('SELECT battle_id AS battleId,reason,amount,currency FROM ordinary_draft_ledger ORDER BY sequence'),
    db.prepare('SELECT battle_id AS battleId FROM ordinary_draft_result ORDER BY sequence'),
    db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1')]);
  const rows = p.results.map(x => ({ ...x }));
  return { rows, ledger: l.results.map(x => ({ ...x })), revision: v.results[0].revision,
    snapshot: { players: rows.map(x => ({ actorId: x.actorId, role: 'crowd', points: x.points, rep: x.rep, wins: 0, influence: x.influence })),
      ledger: [], settled: r.results.map(x => x.battleId), localWinAwards: {}, localRecognizedWins: {},
      localWeekly: Object.fromEntries(rows.filter(x => x.weekly !== null).map(x => [x.actorId, x.weekly])),
      localWeekStart: Object.fromEntries(rows.filter(x => x.weekStart !== null).map(x => [x.actorId, x.weekStart])) } };
}
async function seed(db) {
  for (const sql of [...statements('ordinary-storage-draft.sql'), ...statements('ordinary-d1-revision-draft.sql')]) await db.prepare(sql).run();
  await db.batch(SEED.map(row => db.prepare('INSERT INTO ordinary_draft_progress VALUES (?,?,?,?,?,?,?,?,?)').bind(...row)));
}
const winner = s => s.rows.find(x => x.actorId === 'npc_fx_w');
async function scenario(t, db, label) {
  await seed(db);
  const start = await read(db);
  assert.deepEqual(winner(start), { actorId: 'npc_fx_w', points: 5, rep: 45, influence: 1, weekly: 2, weekStart: T0 });
  const plan = (s, id, nowMs) => planOrdinaryD1Batch(battle(id), null, s.snapshot, s.revision, { ...config, nowMs });
  assert.equal(await applyOrdinaryD1Batch(db, plan(start, 'fx-week-1', T0 + WEEK - 1)), 'saved');
  const w1 = await read(db);
  assert.deepEqual(winner(w1), { actorId: 'npc_fx_w', points: 7, rep: 19, influence: 2, weekly: 3, weekStart: T0 });
  assert.equal(await applyOrdinaryD1Batch(db, plan(w1, 'fx-week-2', T0 + WEEK)), 'saved');
  const w2 = await read(db);
  assert.deepEqual(winner(w2), { actorId: 'npc_fx_w', points: 9, rep: 0, influence: 3, weekly: 1, weekStart: T0 + WEEK });
  assert.equal(await applyOrdinaryD1Batch(db, plan(w2, 'fx-week-2', T0 + WEEK)), 'replayed');
  const again = await read(db);
  assert.deepEqual(again, w2);
  assert.deepEqual(w2.ledger.filter(e => e.reason === 'rep_battle_win_delta').map(e => e.battleId), ['fx-week-1', 'fx-week-2']);
  t.diagnostic(label + ' ' + JSON.stringify({ start: start.rows, week1: w1.rows, week2: w2.rows, revision: [start.revision, w1.revision, w2.revision, again.revision] }));
}

test('SQLite D1 batch shim: two weeks, week start persisted with counter, replay unchanged', async t => {
  const d = mkdtempSync(join(tmpdir(), 'ordinary-weekly-d1-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const sq = new DatabaseSync(join(d, 'fictional.sqlite')); t.after(() => sq.close());
  const stmt = (sql, args = []) => ({ sql, args, bind: (...a) => stmt(sql, a), run: async () => sq.prepare(sql).run(...args) });
  const db = { prepare: sql => stmt(sql), async batch(steps) {
    sq.exec('BEGIN IMMEDIATE');
    try { const out = steps.map(({ sql, args }) => /^\s*SELECT/i.test(sql) ? { results: sq.prepare(sql).all(...args) } : (sq.prepare(sql).run(...args), { success: true })); sq.exec('COMMIT'); return out; }
    catch (e) { sq.exec('ROLLBACK'); throw e; } } };
  await scenario(t, db, 'sqlite-shim');
});

test('actual local workerd D1 (wrangler getPlatformProxy, persist:false): same two weeks and replay', async t => {
  let getPlatformProxy;
  try { ({ getPlatformProxy } = await import('wrangler')); } catch { t.skip('NOT_RUN: wrangler not installed'); return; }
  const d = mkdtempSync(join(tmpdir(), 'ordinary-weekly-workerd-')), configPath = join(d, 'wrangler.json');
  writeFileSync(join(d, 'fixture.mjs'), 'export default {fetch(){return new Response("fictional local fixture")}};');
  writeFileSync(configPath, JSON.stringify({ name: 'ordinary-weekly-fictional-fixture', main: 'fixture.mjs', compatibility_date: '2026-12-24', workers_dev: false,
    d1_databases: [{ binding: 'DB', database_name: 'fictional-ordinary-weekly', database_id: '00000000-0000-4000-8000-000000000015' }] }));
  const platform = await getPlatformProxy({ configPath, persist: false });
  t.after(async () => { await platform.dispose(); rmSync(d, { recursive: true, force: true }); });
  await scenario(t, platform.env.DB, 'workerd');
});
