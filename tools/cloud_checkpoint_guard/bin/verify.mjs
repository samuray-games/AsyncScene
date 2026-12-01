#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { assertNoUntrackedTaskFiles, verifySourceCheckpoint } from '../src/checkpoint-guard.mjs';
import { githubSource } from '../src/github-source.mjs';

const [receiptPath] = process.argv.slice(2);
if (!receiptPath || process.argv.length !== 3) {
  console.error('usage: node tools/cloud_checkpoint_guard/bin/verify.mjs <receipt.json>');
  process.exit(2);
}

const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: 'aafa6b563ee27eb4198dafecfb9fd2cb542a5b01',
  scopePrefix: 'tools/cloud_checkpoint_guard',
  repository: 'samuray-games/AsyncScene',
  branch: 'codex/cloud-checkpoint-guard-r384',
};

try {
  await assertNoUntrackedTaskFiles(process.cwd(), expected.scopePrefix);
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  const result = await verifySourceCheckpoint(receipt, expected, githubSource(expected.repository, expected.branch));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  console.error(`BLOCKED: ${error.message}`);
  process.exit(1);
}
