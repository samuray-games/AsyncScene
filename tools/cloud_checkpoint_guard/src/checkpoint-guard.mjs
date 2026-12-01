import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lstat, readFile, readdir } from 'node:fs/promises';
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
  if (source?.kind !== 'github-branch' || source.visibility !== 'public-source') {
    throw new Error('public source must use an authorized GitHub branch locator');
  }
  if (source.repository !== expected.repository || source.branch !== expected.branch) throw new Error('source locator mismatch');
  if (source.commit !== receipt.candidateSha) throw new Error('candidate source mismatch');
  if (receipt.privateEvidence?.destination !== 'owner-private-drive') {
    if (receipt.privateEvidence != null) throw new Error('private evidence must remain in owner-private Drive');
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

export async function verifySourceCheckpoint(receipt, expected, sourceReader) {
  validateReceipt(receipt, expected);
  const remoteHead = await sourceReader.getBranchHead(expected.repository, expected.branch);
  if (remoteHead !== receipt.candidateSha) throw new Error('stale candidate snapshot: remote branch head differs');
  const changed = await sourceReader.getChangedFiles(expected.repository, receipt.baselineSha, receipt.candidateSha);
  if (changed.truncated || !changed.ancestryVerified || changed.files.length > MAX_FILES) throw new Error('remote changed-file inventory or ancestry is incomplete');
  if (changed.baseSha !== receipt.baselineSha || changed.headSha !== receipt.candidateSha) {
    throw new Error('remote comparison does not match the pinned baseline and candidate');
  }
  for (const file of changed.files) {
    safeRelativePath(file.path, expected.scopePrefix);
    if (!['added', 'modified'].includes(file.status) || file.type === 'submodule' || file.type === 'symlink') {
      throw new Error(`unsupported source change: ${file.path}`);
    }
  }
  const paths = changed.files.map(file => file.path).sort();
  assertSamePaths(receipt.files.map(file => file.path), paths);

  const actual = [];
  for (const item of receipt.files) {
    const remoteBytes = await sourceReader.getRawFile(expected.repository, receipt.candidateSha, item.path);
    const bytes = Buffer.from(remoteBytes);
    if (bytes.byteLength !== item.size || sha256(bytes) !== item.sha256) throw new Error(`remote bytes differ from receipt: ${item.path}`);
    actual.push({ path: item.path, size: bytes.length, sha256: sha256(bytes) });
  }
  const manifestSha256 = sha256(Buffer.from(JSON.stringify(actual)));
  return {
    sourcePersistence: 'SOURCE_PERSISTED_REMOTE',
    sourceBytes: 'REMOTE_BYTES_VERIFIED',
    taskId: expected.taskId,
    owner: expected.owner,
    baselineSha: receipt.baselineSha,
    candidateSha: receipt.candidateSha,
    paths: actual,
    manifestSha256,
    source: { kind: 'github-branch', repository: expected.repository, branch: expected.branch, commit: remoteHead },
    recovery: 'NOT_VERIFIED_BY_SOURCE_CHECK',
    privateEvidence: receipt.privateEvidence ? 'PRIVATE_EVIDENCE_NOT_VERIFIED' : 'NOT_PRESENT',
    candidateExecution: 'NOT_RUN',
  };
}

export async function verifyRecoveredSnapshot(receipt, expected, recoveredRoot, contextEvidence = {}) {
  validateReceipt(receipt, expected);
  const root = path.resolve(recoveredRoot);
  const scopeParts = expected.scopePrefix.split('/');
  let scopeRoot = root;
  for (const component of [null, ...scopeParts]) {
    if (component !== null) scopeRoot = path.join(scopeRoot, component);
    const details = await lstat(scopeRoot);
    if (details.isSymbolicLink() || !details.isDirectory()) throw new Error(`recovered scope prefix is not a real directory: ${scopeRoot}`);
  }
  const present = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      safeRelativePath(relative, expected.scopePrefix);
      const details = await lstat(absolute);
      if (details.isSymbolicLink()) throw new Error(`symlink in recovered candidate: ${relative}`);
      if (details.isDirectory()) await walk(absolute);
      else if (details.isFile()) present.push(relative);
      else throw new Error(`non-regular recovered entry: ${relative}`);
    }
  }
  await walk(scopeRoot);
  assertSamePaths(receipt.files.map(file => file.path), present);
  const actual = [];
  for (const item of receipt.files) {
    const bytes = await readFile(path.join(root, ...item.path.split('/')));
    if (bytes.length !== item.size || sha256(bytes) !== item.sha256) throw new Error(`recovered bytes differ from receipt: ${item.path}`);
    actual.push({ path: item.path, size: bytes.length, sha256: sha256(bytes) });
  }
  return {
    recovery: 'RECOVERY_BYTES_VERIFIED',
    candidateSha: receipt.candidateSha,
    manifestSha256: sha256(Buffer.from(JSON.stringify(actual))),
    destinationContext: contextEvidence.destinationContext ?? 'UNSPECIFIED',
    independentContextAttestation: 'NOT_PROVIDED',
    privateEvidence: receipt.privateEvidence ? 'PRIVATE_EVIDENCE_NOT_VERIFIED' : 'NOT_PRESENT',
    candidateExecution: 'NOT_RUN',
  };
}

export async function assertNoUntrackedTaskFiles(repoRoot, scopePrefix) {
  const result = spawnSync('git', ['status', '--porcelain=v1', '--untracked-files=all', '--ignored=traditional', '--', scopePrefix], {
    cwd: repoRoot, encoding: 'utf8', maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`cannot inspect candidate worktree: ${result.stderr}`);
  if (result.stdout.trim()) throw new Error(`candidate worktree is not fully checkpointed: ${result.stdout.trim()}`);
  return true;
}
