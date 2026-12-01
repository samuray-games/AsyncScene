import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SHA256 = /^[a-f0-9]{64}$/;
const GIT_SHA1 = /^[a-f0-9]{40}$/;
const MAX_FILES = 300;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function safeRelativePath(value, scopePrefix) {
  if (typeof value !== 'string' || value.length === 0 || /[\0-\x1f\x7f]/.test(value) || value.includes('\\')) {
    throw new Error('unsafe relative path');
  }
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value)) throw new Error('absolute path rejected');
  const parts = value.split('/');
  if (parts.some(part => part === '' || part === '.' || part === '..')) throw new Error('unsafe path segment');
  if (!value.startsWith(`${scopePrefix}/`)) throw new Error('path outside authorized scope');
  return value;
}

export function validateFileManifest(files, scopePrefix) {
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) throw new Error('invalid file manifest size');
  const sorted = [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const seen = new Set();
  for (const file of sorted) {
    safeRelativePath(file?.path, scopePrefix);
    if (seen.has(file.path)) throw new Error(`duplicate manifest path: ${file.path}`);
    seen.add(file.path);
    if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_FILE_BYTES) throw new Error(`invalid size: ${file.path}`);
    if (typeof file.sha256 !== 'string' || !SHA256.test(file.sha256)) throw new Error(`invalid SHA-256: ${file.path}`);
    if (file.kind && file.kind !== 'file') throw new Error(`non-regular file rejected: ${file.path}`);
  }
  if (files.some((file, index) => file.path !== sorted[index].path)) throw new Error('manifest paths must be sorted');
  return files;
}

export function validateArchiveEntries(entries, scopePrefix) {
  if (!Array.isArray(entries)) throw new Error('archive entries must be an array');
  const seen = new Set();
  for (const entry of entries) {
    const rawName = typeof entry === 'string' ? entry : entry?.path;
    const isDirectory = Boolean(entry && typeof entry === 'object' && entry.type === 'directory');
    const name = isDirectory && rawName?.endsWith('/') ? rawName.slice(0, -1) : rawName;
    safeRelativePath(name, scopePrefix);
    if (seen.has(name)) throw new Error(`duplicate archive entry: ${name}`);
    seen.add(name);
    if (entry && typeof entry === 'object' && entry.type && !['file', 'directory'].includes(entry.type)) {
      throw new Error(`unsafe archive entry type: ${name}`);
    }
  }
  return entries;
}

export function validateReceipt(receipt, expected) {
  if (!receipt || receipt.schemaVersion !== 1) throw new Error('unsupported checkpoint receipt');
  if (receipt.taskId !== expected.taskId) throw new Error('task ID mismatch');
  if (receipt.owner !== expected.owner) throw new Error('owner mismatch');
  if (receipt.baselineSha !== expected.baselineSha) throw new Error('baseline mismatch');
  if (!GIT_SHA1.test(receipt.baselineSha) || !GIT_SHA1.test(receipt.candidateSha)) throw new Error('invalid commit SHA');
  if (receipt.scopePrefix !== expected.scopePrefix) throw new Error('scope mismatch');
  if (!['pretest', 'posttest', 'review'].includes(receipt.snapshotStage)) throw new Error('invalid snapshot stage');
  validateFileManifest(receipt.files, expected.scopePrefix);
  const source = receipt.source;
  if (source?.kind !== 'github-pull-request' || source.visibility !== 'public-source') {
    throw new Error('public source must use an authorized GitHub PR locator');
  }
  if (source.repository !== expected.repository || source.prNumber !== expected.prNumber) throw new Error('source locator mismatch');
  if (source.commit !== receipt.candidateSha) throw new Error('candidate source mismatch');
  if (receipt.privateEvidence?.destination !== 'owner-private-drive') {
    if (receipt.privateEvidence != null) throw new Error('private evidence must remain in owner-private Drive');
  }
  if (receipt.testExecution) {
    const test = receipt.testExecution;
    if (test.candidateSha !== receipt.candidateSha) throw new Error('test evidence candidate mismatch');
    if (!SHA256.test(test.manifestSha256) || test.exitCode !== 0 || !Array.isArray(test.inputs)) throw new Error('invalid test execution evidence');
    const manifest = sha256(Buffer.from(JSON.stringify(receipt.files.map(file => ({ path: file.path, size: file.size, sha256: file.sha256 })))));
    if (test.manifestSha256 !== manifest) throw new Error('test evidence manifest mismatch');
    for (const input of test.inputs) safeRelativePath(input, expected.scopePrefix);
    if (test.inputs.some(input => !input.endsWith('.test.mjs') || !receipt.files.some(file => file.path === input))) throw new Error('test input omitted from manifest');
    if (!Array.isArray(expected.testPaths) || JSON.stringify(test.inputs) !== JSON.stringify(expected.testPaths)) throw new Error('test suite differs from pinned suite');
  }
  if (receipt.privateEvidence && (Object.keys(receipt.privateEvidence).some(key => !['destination', 'receiptSha256'].includes(key)) ||
      receipt.privateEvidence.destination !== 'owner-private-drive' || !SHA256.test(receipt.privateEvidence.receiptSha256))) {
    throw new Error('private evidence metadata or destination is invalid');
  }
  return receipt;
}

function assertSamePaths(expectedPaths, actualPaths) {
  const expected = [...expectedPaths].sort();
  const actual = [...actualPaths].sort();
  if (expected.length !== actual.length || expected.some((name, i) => name !== actual[i])) {
    throw new Error('manifest does not exactly cover changed source paths');
  }
}

export async function verifyCheckpoint(receipt, expected, github) {
  validateReceipt(receipt, expected);
  const pr = await github.getPullRequest(expected.repository, expected.prNumber);
  if (pr.state !== 'open' || pr.draft !== true) throw new Error('source PR must be open and draft');
  if (pr.author !== expected.owner || pr.repository !== expected.repository || pr.baseRef !== 'main') {
    throw new Error('GitHub PR ownership or base mismatch');
  }
  if (!pr.body.split(/\r?\n/).includes(`Checkpoint-Task-ID: ${expected.taskId}`)) throw new Error('task ID not bound in GitHub PR');
  if (pr.headSha !== receipt.candidateSha || pr.headSha !== receipt.source.commit) throw new Error('stale candidate snapshot');
  if (pr.headRepository !== expected.repository) throw new Error('forked source is not authorized');

  const changed = await github.getChangedFiles(expected.repository, receipt.baselineSha, receipt.candidateSha);
  if (changed.truncated || changed.files.length > MAX_FILES) throw new Error('changed-file inventory is incomplete');
  if (changed.baseSha !== receipt.baselineSha || changed.headSha !== receipt.candidateSha || !['ahead', 'identical'].includes(changed.status)) {
    throw new Error('remote comparison does not match the pinned baseline and candidate');
  }
  for (const file of changed.files) {
    safeRelativePath(file.path, expected.scopePrefix);
    if (file.status === 'removed' || file.status === 'renamed' || file.status === 'submodule' || file.type === 'symlink') {
      throw new Error(`unsupported source change: ${file.path}`);
    }
  }
  const paths = changed.files.map(file => file.path).sort();
  assertSamePaths(receipt.files.map(file => file.path), paths);

  const actual = [];
  const bytesByPath = new Map();
  for (const item of receipt.files) {
    const remoteBytes = await github.getRawFile(expected.repository, receipt.candidateSha, item.path);
    const bytes = Buffer.from(remoteBytes);
    if (bytes.byteLength !== item.size || sha256(bytes) !== item.sha256) throw new Error(`remote bytes differ from receipt: ${item.path}`);
    bytesByPath.set(item.path, bytes);
    actual.push({ path: item.path, size: bytes.length, sha256: sha256(bytes) });
  }
  const manifestSha256 = sha256(Buffer.from(JSON.stringify(actual)));
  const test = await runPreservedTests(bytesByPath, expected.scopePrefix, expected.testPaths, receipt.candidateSha, manifestSha256);
  return {
    status: 'CLOUD_RECOVERABLE_VERIFIED',
    taskId: expected.taskId,
    owner: expected.owner,
    baselineSha: receipt.baselineSha,
    candidateSha: receipt.candidateSha,
    paths: actual,
    manifestSha256,
    source: { kind: 'github-pull-request', repository: expected.repository, prNumber: expected.prNumber, commit: pr.headSha },
    testExecution: test,
    privateEvidence: receipt.privateEvidence ? { destination: 'owner-private-drive', locatorWithheld: true } : null,
  };
}

async function runPreservedTests(bytesByPath, scopePrefix, testPaths, candidateSha, manifestSha256) {
  if (!Array.isArray(testPaths) || testPaths.length === 0) throw new Error('no pinned preserved executable tests');
  for (const testPath of testPaths) {
    safeRelativePath(testPath, scopePrefix);
    if (!bytesByPath.has(testPath)) throw new Error(`pinned test missing from preserved candidate: ${testPath}`);
  }
  const root = await mkdtemp(path.join(tmpdir(), 'checkpoint-restore-'));
  try {
    for (const [name, bytes] of bytesByPath) {
      const target = path.join(root, ...safeRelativePath(name, scopePrefix).split('/'));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes, { flag: 'wx' });
    }
    const result = spawnSync(process.execPath, ['--test', ...testPaths], { cwd: root, encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`preserved candidate tests failed (exit ${result.status}): ${result.stderr || result.stdout}`);
    return {
      candidateSha,
      manifestSha256,
      command: [process.execPath, '--test', ...testPaths],
      runtime: process.version,
      inputs: testPaths,
      exitCode: result.status,
      outputSha256: sha256(Buffer.from(result.stdout + result.stderr)),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function assertNoUntrackedTaskFiles(repoRoot, scopePrefix) {
  const result = spawnSync('git', ['status', '--porcelain=v1', '--untracked-files=all', '--ignored=traditional', '--', scopePrefix], {
    cwd: repoRoot, encoding: 'utf8', maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`cannot inspect candidate worktree: ${result.stderr}`);
  if (result.stdout.trim()) throw new Error(`candidate worktree is not fully checkpointed: ${result.stdout.trim()}`);
  return true;
}
