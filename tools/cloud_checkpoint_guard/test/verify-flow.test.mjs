import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { assertNoUntrackedTaskFiles, sha256, verifyRecoveredSnapshot, verifySourceCheckpoint } from '../src/checkpoint-guard.mjs';

const scope = 'tools/cloud_checkpoint_guard';
const base = 'aafa6b563ee27eb4198dafecfb9fd2cb542a5b01';
const candidate = 'b'.repeat(40);
const taskBranch = 'codex/cloud-checkpoint-guard-r384';
const changedPaths = [
  `${scope}/README.md`,
  `${scope}/bin/capture.mjs`,
  `${scope}/bin/run-sandbox.mjs`,
  `${scope}/bin/verify-recovered.mjs`,
  `${scope}/bin/verify.mjs`,
  `${scope}/src/checkpoint-guard.mjs`,
  `${scope}/src/github-source.mjs`,
  `${scope}/src/sandbox-execution.mjs`,
  `${scope}/test/execution-gate.test.mjs`,
  `${scope}/test/guard-contract.test.mjs`,
  `${scope}/test/verify-flow.test.mjs`,
].sort();

const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: base,
  scopePrefix: scope,
  repository: 'samuray-games/AsyncScene',
  branch: taskBranch,
};

async function makeFixture() {
  const bytesByPath = new Map();
  const recoveredScopeRoot = process.cwd() === '/candidate' ? process.cwd() : path.resolve(scope);
  for (const name of changedPaths) {
    const relative = name.slice(scope.length + 1);
    bytesByPath.set(name, await readFile(path.join(recoveredScopeRoot, ...relative.split('/'))));
  }
  const files = [...bytesByPath].map(([filePath, bytes]) => ({ path: filePath, size: bytes.length, sha256: sha256(bytes), kind: 'file' })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const receipt = {
    schemaVersion: 1,
    taskId: expected.taskId,
    owner: expected.owner,
    baselineSha: base,
    candidateSha: candidate,
    scopePrefix: scope,
    snapshotStage: 'pretest',
    source: { kind: 'github-branch', visibility: 'public-source', repository: expected.repository, branch: taskBranch, commit: candidate },
    files,
  };
  const comparison = { truncated: false, ancestryVerified: true, baseSha: base, headSha: candidate, files: changedPaths.map(filePath => ({ path: filePath, status: 'added', type: 'file' })) };
  let branchHead = candidate;
  const sourceReader = {
    async getBranchHead(repository, branch) {
      assert.equal(repository, expected.repository);
      assert.equal(branch, taskBranch);
      return branchHead;
    },
    async getChangedFiles(_repository, baseSha, headSha) {
      assert.equal(baseSha, base);
      assert.equal(headSha, candidate);
      return structuredClone(comparison);
    },
    async getRawFile(_repository, sha, filePath) {
      assert.equal(sha, candidate);
      const bytes = bytesByPath.get(filePath);
      if (!bytes) throw new Error(`missing remote bytes: ${filePath}`);
      return bytes;
    },
  };
  return { receipt, comparison, bytesByPath, sourceReader, setBranchHead(value) { branchHead = value; } };
}

async function materializeRecovery(fixture) {
  const root = await mkdtemp(path.join(tmpdir(), 'checkpoint-recovered-fixture-'));
  for (const [filePath, bytes] of fixture.bytesByPath) {
    const destination = path.join(root, ...filePath.split('/'));
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, bytes);
  }
  return root;
}

test('verifies branch-first remote bytes without executing the candidate', async () => {
  const fixture = await makeFixture();
  const evidence = await verifySourceCheckpoint(fixture.receipt, expected, fixture.sourceReader);
  assert.equal(evidence.sourcePersistence, 'SOURCE_PERSISTED_REMOTE');
  assert.equal(evidence.sourceBytes, 'REMOTE_BYTES_VERIFIED');
  assert.equal(evidence.recovery, 'NOT_VERIFIED_BY_SOURCE_CHECK');
  assert.equal(evidence.candidateExecution, 'NOT_RUN');
  assert.deepEqual(evidence.paths.map(item => item.path), changedPaths);
  assert.match(evidence.manifestSha256, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(fixture.receipt.source, 'prNumber'), false);
});

test('rejects stale branch heads and mismatched comparison baselines', async () => {
  const stale = await makeFixture();
  stale.setBranchHead('c'.repeat(40));
  await assert.rejects(verifySourceCheckpoint(stale.receipt, expected, stale.sourceReader), /stale candidate snapshot/);
  const wrongBase = await makeFixture();
  wrongBase.comparison.baseSha = 'c'.repeat(40);
  await assert.rejects(verifySourceCheckpoint(wrongBase.receipt, expected, wrongBase.sourceReader), /remote comparison/);
});

test('rejects omitted, extra, unsafe, removed and special remote paths', async () => {
  const omitted = await makeFixture(); omitted.comparison.files.pop();
  await assert.rejects(verifySourceCheckpoint(omitted.receipt, expected, omitted.sourceReader), /exactly cover/);
  const extra = await makeFixture(); extra.comparison.files.push({ path: `${scope}/omitted.txt`, status: 'added', type: 'file' });
  await assert.rejects(verifySourceCheckpoint(extra.receipt, expected, extra.sourceReader), /exactly cover/);
  const unsafe = await makeFixture(); unsafe.comparison.files[0].path = `${scope}/../outside`;
  await assert.rejects(verifySourceCheckpoint(unsafe.receipt, expected, unsafe.sourceReader), /unsafe/);
  const removed = await makeFixture(); removed.comparison.files[0].status = 'removed';
  await assert.rejects(verifySourceCheckpoint(removed.receipt, expected, removed.sourceReader), /unsupported source change/);
  const symlinked = await makeFixture(); symlinked.comparison.files[0].type = 'symlink';
  await assert.rejects(verifySourceCheckpoint(symlinked.receipt, expected, symlinked.sourceReader), /unsupported source change/);
  const submodule = await makeFixture(); submodule.comparison.files[0].type = 'submodule';
  await assert.rejects(verifySourceCheckpoint(submodule.receipt, expected, submodule.sourceReader), /unsupported source change/);
});

test('rejects forged hashes, changed bytes and missing remote blobs', async () => {
  const forged = await makeFixture(); forged.receipt.files[0].sha256 = 'd'.repeat(64);
  await assert.rejects(verifySourceCheckpoint(forged.receipt, expected, forged.sourceReader), /remote bytes differ/);
  const changed = await makeFixture(); changed.bytesByPath.set(changed.receipt.files[0].path, Buffer.from('changed after receipt'));
  await assert.rejects(verifySourceCheckpoint(changed.receipt, expected, changed.sourceReader), /remote bytes differ/);
  const missing = await makeFixture(); missing.bytesByPath.delete(missing.receipt.files[0].path);
  await assert.rejects(verifySourceCheckpoint(missing.receipt, expected, missing.sourceReader), /missing remote bytes/);
});

test('keeps private evidence classification separate from public source bytes', async () => {
  const fixture = await makeFixture();
  fixture.receipt.privateEvidence = { destination: 'owner-private-drive', receiptSha256: 'c'.repeat(64) };
  const evidence = await verifySourceCheckpoint(fixture.receipt, expected, fixture.sourceReader);
  assert.equal(evidence.sourceBytes, 'REMOTE_BYTES_VERIFIED');
  assert.equal(evidence.privateEvidence, 'PRIVATE_EVIDENCE_NOT_VERIFIED');
});

test('verifies exact recovered paths and hashes without running them', async () => {
  const fixture = await makeFixture();
  const root = await materializeRecovery(fixture);
  try {
    const evidence = await verifyRecoveredSnapshot(fixture.receipt, expected, root, { destinationContext: 'disposable-fixture' });
    assert.equal(evidence.recovery, 'RECOVERY_BYTES_VERIFIED');
    assert.equal(evidence.independentContextAttestation, 'NOT_PROVIDED');
    assert.equal(evidence.candidateExecution, 'NOT_RUN');
    assert.equal(evidence.candidateSha, candidate);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('rejects missing, extra, changed, nested-symlink and scope-root-symlink recovery entries', async () => {
  const missing = await makeFixture();
  const missingRoot = await materializeRecovery(missing);
  try {
    await rm(path.join(missingRoot, ...missing.receipt.files[0].path.split('/')));
    await assert.rejects(verifyRecoveredSnapshot(missing.receipt, expected, missingRoot), /exactly cover/);
  } finally { await rm(missingRoot, { recursive: true, force: true }); }

  const extra = await makeFixture();
  const extraRoot = await materializeRecovery(extra);
  try {
    await writeFile(path.join(extraRoot, scope, 'extra.txt'), 'unexpected');
    await assert.rejects(verifyRecoveredSnapshot(extra.receipt, expected, extraRoot), /exactly cover/);
  } finally { await rm(extraRoot, { recursive: true, force: true }); }

  const changed = await makeFixture();
  const changedRoot = await materializeRecovery(changed);
  try {
    await writeFile(path.join(changedRoot, ...changed.receipt.files[0].path.split('/')), 'tampered');
    await assert.rejects(verifyRecoveredSnapshot(changed.receipt, expected, changedRoot), /bytes differ/);
  } finally { await rm(changedRoot, { recursive: true, force: true }); }

  const nested = await makeFixture();
  const nestedRoot = await materializeRecovery(nested);
  try {
    await symlink('/tmp', path.join(nestedRoot, scope, 'nested-link'), 'dir');
    await assert.rejects(verifyRecoveredSnapshot(nested.receipt, expected, nestedRoot), /symlink/);
  } finally { await rm(nestedRoot, { recursive: true, force: true }); }

  const rootLink = await makeFixture();
  const targetRoot = await materializeRecovery(rootLink);
  const wrapper = await mkdtemp(path.join(tmpdir(), 'checkpoint-scope-link-'));
  try {
    await rm(path.join(targetRoot, ...scope.split('/')), { recursive: true, force: true });
    await mkdir(path.dirname(path.join(targetRoot, ...scope.split('/'))), { recursive: true });
    await symlink(path.join(wrapper, 'outside'), path.join(targetRoot, ...scope.split('/')), 'dir');
    await mkdir(path.join(wrapper, 'outside'), { recursive: true });
    await assert.rejects(verifyRecoveredSnapshot(rootLink.receipt, expected, targetRoot), /real directory/);
  } finally {
    await rm(targetRoot, { recursive: true, force: true });
    await rm(wrapper, { recursive: true, force: true });
  }
});

test('detects untracked and modified files in a workspace before checkpointing', async () => {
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
  } finally { await rm(root, { recursive: true, force: true }); }
});
