#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { assertNoUntrackedTaskFiles, safeRelativePath, sha256 } from '../src/checkpoint-guard.mjs';

const taskId = 'CLOUD-CHECKPOINT-GUARD-R384';
const owner = 'samuray-games';
const baselineSha = 'aafa6b563ee27eb4198dafecfb9fd2cb542a5b01';
const scopePrefix = 'tools/cloud_checkpoint_guard';
const repository = 'samuray-games/AsyncScene';
const [prText] = process.argv.slice(2);
if (!/^\d+$/.test(prText ?? '')) {
  console.error('usage: node tools/cloud_checkpoint_guard/bin/capture.mjs <draft-pr-number>');
  process.exit(2);
}

function git(args, options = {}) {
  return execFileSync('git', args, { encoding: null, maxBuffer: 8 * 1024 * 1024, ...options });
}

try {
  await assertNoUntrackedTaskFiles(process.cwd(), scopePrefix);
  const candidateSha = git(['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const branch = git(['branch', '--show-current'], { encoding: 'utf8' }).trim();
  if (!branch || !/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes('..')) throw new Error('unsafe or detached source branch');
  const remoteLine = git(['ls-remote', 'origin', `refs/heads/${branch}`], { encoding: 'utf8' }).trim();
  if (remoteLine.split(/\s+/)[0] !== candidateSha) throw new Error('candidate is not durably available at the remote task branch');

  const changed = git(['diff', '--name-only', '-z', baselineSha, candidateSha]).toString('utf8').split('\0').filter(Boolean);
  if (changed.length === 0) throw new Error('candidate has no changed source files');
  if (changed.length > 300) throw new Error('candidate changed-file inventory exceeds safe limit');
  for (const filePath of changed) safeRelativePath(filePath, scopePrefix);

  const entries = git(['ls-tree', '-r', '-z', candidateSha, '--', `${scopePrefix}/`]).toString('utf8').split('\0').filter(Boolean);
  const modes = new Map(entries.map(entry => {
    const [metadata, filePath] = entry.split('\t');
    return [filePath, metadata.split(' ')[0]];
  }));
  const files = [];
  for (const filePath of changed.sort()) {
    const mode = modes.get(filePath);
    if (!['100644', '100755'].includes(mode)) throw new Error(`non-regular or removed source path: ${filePath}`);
    const bytes = git(['cat-file', 'blob', `${candidateSha}:${filePath}`]);
    if (bytes.length > 2 * 1024 * 1024) throw new Error(`source file too large: ${filePath}`);
    files.push({ path: filePath, size: bytes.length, sha256: sha256(bytes), kind: 'file' });
  }
  const receipt = {
    schemaVersion: 1,
    taskId,
    owner,
    baselineSha,
    candidateSha,
    scopePrefix,
    snapshotStage: 'pretest',
    source: { kind: 'github-pull-request', visibility: 'public-source', repository, prNumber: Number(prText), commit: candidateSha },
    files,
  };
  process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
} catch (error) {
  console.error(`BLOCKED: ${error.message}`);
  process.exit(1);
}
