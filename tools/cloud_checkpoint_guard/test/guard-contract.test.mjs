import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, safeRelativePath, validateArchiveEntries, validateFileManifest, validateReceipt } from '../src/checkpoint-guard.mjs';

const scopePrefix = 'tools/cloud_checkpoint_guard';
const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: 'a'.repeat(40),
  scopePrefix,
  repository: 'samuray-games/AsyncScene',
  prNumber: 77,
  testPaths: [`${scopePrefix}/test/guard-contract.test.mjs`],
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
    source: { kind: 'github-pull-request', visibility: 'public-source', repository: expected.repository, prNumber: expected.prNumber, commit: 'b'.repeat(40) },
    files: [
      { path: `${scopePrefix}/fixture.txt`, size: bytes.length, sha256: sha256(bytes), kind: 'file' },
      { path: expected.testPaths[0], size: testBytes.length, sha256: sha256(testBytes), kind: 'file' },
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

test('binds task, owner, baseline, candidate, scope, public source and PR number', () => {
  const good = receipt();
  assert.equal(validateReceipt(good, expected), good);
  for (const mutate of [
    value => { value.taskId = 'OTHER'; },
    value => { value.owner = 'attacker'; },
    value => { value.baselineSha = 'c'.repeat(40); },
    value => { value.scopePrefix = 'tools/elsewhere'; },
    value => { value.candidateSha = 'c'.repeat(40); },
    value => { value.source.prNumber = 78; },
    value => { value.source.visibility = 'private'; },
    value => { value.source.commit = 'c'.repeat(40); },
  ]) {
    const bad = receipt(); mutate(bad);
    assert.throws(() => validateReceipt(bad, expected));
  }
});

test('rejects mismatched and incomplete test receipts; binds test evidence to exact manifest', () => {
  const good = receipt();
  const manifestSha256 = sha256(Buffer.from(JSON.stringify(good.files.map(({ path, size, sha256: hash }) => ({ path, size, sha256: hash })))));
  good.testExecution = { candidateSha: good.candidateSha, manifestSha256, inputs: expected.testPaths, exitCode: 0 };
  assert.equal(validateReceipt(good, expected), good);
  const badSha = structuredClone(good); badSha.testExecution.candidateSha = 'c'.repeat(40);
  assert.throws(() => validateReceipt(badSha, expected), /candidate mismatch/);
  const badManifest = structuredClone(good); badManifest.testExecution.manifestSha256 = 'c'.repeat(64);
  assert.throws(() => validateReceipt(badManifest, expected), /manifest mismatch/);
  const omittedInput = structuredClone(good); omittedInput.testExecution.inputs = [];
  assert.throws(() => validateReceipt(omittedInput, expected), /pinned suite/);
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
