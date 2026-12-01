import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { assertNoUntrackedTaskFiles, sha256, verifyCheckpoint } from '../src/checkpoint-guard.mjs';

const scope = 'tools/cloud_checkpoint_guard';
const base = 'aafa6b563ee27eb4198dafecfb9fd2cb542a5b01';
const candidate = 'b'.repeat(40);
const prNumber = 77;
const testPaths = [`${scope}/test/guard-contract.test.mjs`];
const changedPaths = [
  `${scope}/README.md`,
  `${scope}/bin/verify.mjs`,
  `${scope}/src/checkpoint-guard.mjs`,
  `${scope}/src/github-source.mjs`,
  `${scope}/test/guard-contract.test.mjs`,
  `${scope}/test/verify-flow.test.mjs`,
].sort();

const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: base,
  scopePrefix: scope,
  repository: 'samuray-games/AsyncScene',
  prNumber,
  testPaths,
};

async function workspaceBytes() {
  const files = new Map();
  for (const name of changedPaths) files.set(name, await readFile(path.resolve(name)));
  return files;
}

async function makeFixture() {
  const bytesByPath = await workspaceBytes();
  const files = [...bytesByPath].map(([filePath, bytes]) => ({ path: filePath, size: bytes.length, sha256: sha256(bytes), kind: 'file' })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const receipt = {
    schemaVersion: 1,
    taskId: expected.taskId,
    owner: expected.owner,
    baselineSha: base,
    candidateSha: candidate,
    scopePrefix: scope,
    snapshotStage: 'pretest',
    source: { kind: 'github-pull-request', visibility: 'public-source', repository: expected.repository, prNumber, commit: candidate },
    files,
  };
  const pr = {
    state: 'open', draft: true, author: expected.owner, repository: expected.repository,
    baseRef: 'main', body: `Review\nCheckpoint-Task-ID: ${expected.taskId}`,
    headSha: candidate, headRepository: expected.repository,
  };
  const comparison = { truncated: false, baseSha: base, headSha: candidate, status: 'ahead', files: changedPaths.map(filePath => ({ path: filePath, status: 'added', type: 'file' })) };
  const github = {
    async getPullRequest() { return structuredClone(pr); },
    async getChangedFiles() { return structuredClone(comparison); },
    async getRawFile(_repository, _sha, filePath) { return bytesByPath.get(filePath); },
  };
  return { receipt, pr, comparison, bytesByPath, github };
}

test('recovers and tests exact remote bytes for the bound candidate', async () => {
  const f = await makeFixture();
  const evidence = await verifyCheckpoint(f.receipt, expected, f.github);
  assert.equal(evidence.status, 'CLOUD_RECOVERABLE_VERIFIED');
  assert.equal(evidence.candidateSha, candidate);
  assert.deepEqual(evidence.paths.map(item => item.path), changedPaths);
  assert.equal(evidence.testExecution.candidateSha, candidate);
  assert.equal(evidence.testExecution.exitCode, 0);
  assert.deepEqual(evidence.testExecution.inputs, testPaths);
  assert.match(evidence.manifestSha256, /^[a-f0-9]{64}$/);
});

test('rejects stale PR heads and forged PR owners', async () => {
  const stale = await makeFixture();
  stale.pr.headSha = 'c'.repeat(40);
  await assert.rejects(verifyCheckpoint(stale.receipt, expected, stale.github), /stale candidate/);
  const forged = await makeFixture();
  forged.pr.author = 'attacker';
  await assert.rejects(verifyCheckpoint(forged.receipt, expected, forged.github), /ownership or base mismatch/);
});

test('rejects omitted, extra, unsafe and symlink source paths', async () => {
  const omitted = await makeFixture();
  omitted.comparison.files.pop();
  await assert.rejects(verifyCheckpoint(omitted.receipt, expected, omitted.github), /exactly cover/);
  const extra = await makeFixture();
  extra.comparison.files.push({ path: `${scope}/omitted.txt`, status: 'added', type: 'file' });
  await assert.rejects(verifyCheckpoint(extra.receipt, expected, extra.github), /exactly cover/);
  const unsafe = await makeFixture();
  unsafe.comparison.files[0].path = `${scope}/../outside`;
  await assert.rejects(verifyCheckpoint(unsafe.receipt, expected, unsafe.github), /unsafe path/);
  const symlink = await makeFixture();
  symlink.comparison.files[0].type = 'symlink';
  await assert.rejects(verifyCheckpoint(symlink.receipt, expected, symlink.github), /unsupported source change/);
});

test('rejects forged hashes and changed raw remote bytes', async () => {
  const badHash = await makeFixture();
  badHash.receipt.files[0].sha256 = 'd'.repeat(64);
  await assert.rejects(verifyCheckpoint(badHash.receipt, expected, badHash.github), /remote bytes differ/);
  const changedBytes = await makeFixture();
  changedBytes.bytesByPath.set(changedBytes.receipt.files[0].path, Buffer.from('same claimed hash is not the source'));
  await assert.rejects(verifyCheckpoint(changedBytes.receipt, expected, changedBytes.github), /remote bytes differ/);
});

test('rejects wrong compare baseline, wrong task marker, nondraft and missing test package', async () => {
  const baseline = await makeFixture(); baseline.comparison.baseSha = 'c'.repeat(40);
  await assert.rejects(verifyCheckpoint(baseline.receipt, expected, baseline.github), /remote comparison/);
  const task = await makeFixture(); task.pr.body = 'No task marker';
  await assert.rejects(verifyCheckpoint(task.receipt, expected, task.github), /task ID not bound/);
  const nondraft = await makeFixture(); nondraft.pr.draft = false;
  await assert.rejects(verifyCheckpoint(nondraft.receipt, expected, nondraft.github), /open and draft/);
  const noTests = await makeFixture();
  const noExpectedTests = { ...expected, testPaths: [] };
  await assert.rejects(verifyCheckpoint(noTests.receipt, noExpectedTests, noTests.github), /pinned preserved executable tests/);
});

test('detects untracked and modified files in the author workspace before checkpointing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'checkpoint-worktree-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    await mkdir(path.join(root, scope), { recursive: true });
    const file = path.join(root, scope, 'tracked.txt');
    await writeFile(file, 'baseline');
    execFileSync('git', ['add', scope], { cwd: root });
    execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'], { cwd: root });
    assert.equal(await assertNoUntrackedTaskFiles(root, scope), true);
    await writeFile(path.join(root, scope, 'untracked.txt'), 'missing from checkpoint');
    await assert.rejects(assertNoUntrackedTaskFiles(root, scope), /not fully checkpointed/);
    await rm(path.join(root, scope, 'untracked.txt'));
    await writeFile(file, 'modified but not saved');
    await assert.rejects(assertNoUntrackedTaskFiles(root, scope), /not fully checkpointed/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
