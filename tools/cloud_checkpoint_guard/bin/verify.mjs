#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { assertNoUntrackedTaskFiles, verifyCheckpoint } from '../src/checkpoint-guard.mjs';
import { githubSource } from '../src/github-source.mjs';

const [receiptPath, prText] = process.argv.slice(2);
if (!receiptPath || !/^\d+$/.test(prText ?? '')) {
  console.error('usage: node tools/cloud_checkpoint_guard/bin/verify.mjs <receipt.json> <PR-number>');
  process.exit(2);
}

const expected = {
  taskId: 'CLOUD-CHECKPOINT-GUARD-R384',
  owner: 'samuray-games',
  baselineSha: 'aafa6b563ee27eb4198dafecfb9fd2cb542a5b01',
  scopePrefix: 'tools/cloud_checkpoint_guard',
  repository: 'samuray-games/AsyncScene',
  prNumber: Number(prText),
  testPaths: ['tools/cloud_checkpoint_guard/test/guard-contract.test.mjs'],
};

try {
  await assertNoUntrackedTaskFiles(process.cwd(), expected.scopePrefix);
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  const result = await verifyCheckpoint(receipt, expected, githubSource(expected.repository));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  console.error(`BLOCKED: ${error.message}`);
  process.exit(1);
}
