import { createSyntheticTestAuthority } from './issuer.mjs';
import { FIXTURE_INPUT, GOLDEN_JUDGES } from '../../chat06-judge-fixtures/fixtures.mjs';

export const SNAPSHOT_AT = '2026-12-01T03:00:00.000Z';
export const FINALIZED_AT = '2026-12-01T03:01:00.000Z';

export function makeRecord({ battleId = 'battle_issuer_001', eventId = 'event_final_001', version = 7, judgeSnapshots = GOLDEN_JUDGES } = {}) {
  const input = structuredClone(FIXTURE_INPUT);
  input.battleId = battleId;
  const snapshots = structuredClone(judgeSnapshots).map(snapshot => ({ ...snapshot, snapshotAt: SNAPSHOT_AT }));
  const permittedKnowledgeByJudge = Object.fromEntries(snapshots.map(snapshot => [snapshot.judgeId, structuredClone(snapshot.knownFacts)]));
  return {
    battleId,
    eventId,
    version,
    status: 'FINAL',
    finalizedAt: FINALIZED_AT,
    snapshotAt: SNAPSHOT_AT,
    input,
    judgeSnapshots: snapshots,
    permittedKnowledgeByJudge,
  };
}

export function makeAuthority(records = [makeRecord()]) {
  return createSyntheticTestAuthority({
    issuerId: 'synthetic-chat06-issuer-v1',
    secret: 'synthetic-test-only-not-a-credential-2026',
    records,
  });
}
