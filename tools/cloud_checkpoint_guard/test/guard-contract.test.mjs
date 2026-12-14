import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, safeRelativePath, validateArchiveEntries, validateFileManifest, validateReceipt } from '../src/checkpoint-guard.mjs';

const scopePrefix = 'tools/cloud_checkpoint_guard';
const contractTestPath = `${scopePrefix}/test/guard-contract.test.mjs`;
const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: 'a'.repeat(40),
  scopePrefix,
  repository: 'samuray-games/AsyncScene',
  branch: 'codex/cloud-checkpoint-guard-r384',
};

function receipt() {
  const bytes = Buffer.from('safe fixture');
  const testBytes = Buffer.from('test input');
  return {
    schemaVersion: 1,
    taskId: expected.taskId,
    owner: expected.owner,
    baselineSha: expected.baselineSha,
    candidateSha: 'b'.repeat(40),
    scopePrefix,
    snapshotStage: 'pretest',
    source: { kind: 'github-branch', visibility: 'public-source', repository: expected.repository, branch: expected.branch, commit: 'b'.repeat(40) },
    files: [
      { path: `${scopePrefix}/fixture.txt`, size: bytes.length, sha256: sha256(bytes), kind: 'file' },
      { path: contractTestPath, size: testBytes.length, sha256: sha256(testBytes), kind: 'file' },
    ].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  };
}

test('accepts safe scoped paths and rejects traversal, absolute, drive and backslash paths', () => {
  assert.equal(safeRelativePath(`${scopePrefix}/src/tool.mjs`, scopePrefix), `${scopePrefix}/src/tool.mjs`);
  for (const bad of ['../outside', `${scopePrefix}/../outside`, '/etc/passwd', 'C:/temp/a', `${scopePrefix}\\x`]) {
    assert.throws(() => safeRelativePath(bad, scopePrefix));
  }
});

test('validates sorted unique manifests and SHA-256 sizes', () => {
  const ok = receipt().files;
  assert.equal(validateFileManifest(ok, scopePrefix), ok);
  assert.throws(() => validateFileManifest([...ok, ok[0]], scopePrefix), /duplicate/);
  assert.throws(() => validateFileManifest([{ ...ok[0], size: -1 }], scopePrefix), /size/);
  assert.throws(() => validateFileManifest([{ ...ok[0], sha256: 'abc' }], scopePrefix), /SHA-256/);
  assert.throws(() => validateFileManifest([{ ...ok[0], kind: 'symlink' }], scopePrefix), /non-regular/);
  assert.throws(() => validateFileManifest([{ ...ok[0], path: `${scopePrefix}/z` }, { ...ok[0], path: `${scopePrefix}/a` }], scopePrefix), /sorted/);
});

test('rejects unsafe archive paths, duplicate entries and special files', () => {
  assert.doesNotThrow(() => validateArchiveEntries([
    `${scopePrefix}/src/file.mjs`, { path: `${scopePrefix}/src/`, type: 'directory' },
  ], scopePrefix));
  for (const entries of [
    ['../escape'], [`${scopePrefix}/a`, `${scopePrefix}/a`],
    [{ path: `${scopePrefix}/link`, type: 'symlink' }],
    [{ path: `${scopePrefix}/abs`, type: 'hardlink' }],
  ]) assert.throws(() => validateArchiveEntries(entries, scopePrefix));
});

test('binds task, owner, baseline, candidate, scope and authorized branch source', () => {
  const good = receipt();
  assert.equal(validateReceipt(good, expected), good);
  for (const mutate of [
    value => { value.taskId = 'OTHER'; },
    value => { value.owner = 'attacker'; },
    value => { value.baselineSha = 'c'.repeat(40); },
    value => { value.scopePrefix = 'tools/elsewhere'; },
    value => { value.candidateSha = 'c'.repeat(40); },
    value => { value.source.branch = 'attacker/branch'; },
    value => { value.source.repository = 'attacker/repo'; },
    value => { value.source.visibility = 'private'; },
    value => { value.source.commit = 'c'.repeat(40); },
  ]) {
    const bad = receipt(); mutate(bad);
    assert.throws(() => validateReceipt(bad, expected));
  }
});

test('source receipts remain pretest snapshots and do not claim test execution', () => {
  const good = receipt();
  assert.equal(validateReceipt(good, expected), good);
  assert.equal(good.snapshotStage, 'pretest');
  assert.equal(Object.hasOwn(good, 'testExecution'), false);
  const posttest = receipt(); posttest.snapshotStage = 'posttest';
  assert.equal(validateReceipt(posttest, expected), posttest);
  const invalidStage = receipt(); invalidStage.snapshotStage = 'executed';
  assert.throws(() => validateReceipt(invalidStage, expected), /snapshot stage/);
});

test('private Drive evidence is classified without exposing a locator', () => {
  const good = receipt();
  good.privateEvidence = { destination: 'owner-private-drive', receiptSha256: 'c'.repeat(64) };
  assert.equal(validateReceipt(good, expected), good);
  const leaked = receipt();
  leaked.privateEvidence = { destination: 'owner-private-drive', receiptSha256: 'c'.repeat(64), locator: 'https://drive.example/private' };
  assert.throws(() => validateReceipt(leaked, expected), /metadata|destination/);
  const publicDrive = receipt();
  publicDrive.privateEvidence = { destination: 'public-github', receiptSha256: 'c'.repeat(64) };
  assert.throws(() => validateReceipt(publicDrive, expected), /private evidence/);
});
