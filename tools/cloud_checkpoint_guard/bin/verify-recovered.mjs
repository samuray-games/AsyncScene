#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { verifyRecoveredSnapshot } from '../src/checkpoint-guard.mjs';

const [receiptPath, recoveredRoot] = process.argv.slice(2);
if (!receiptPath || !recoveredRoot || process.argv.length !== 4) {
  console.error('usage: node tools/cloud_checkpoint_guard/bin/verify-recovered.mjs <receipt.json> <recovered-repo-root>');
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
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  const result = await verifyRecoveredSnapshot(receipt, expected, recoveredRoot);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  console.error(`BLOCKED: ${error.message}`);
  process.exit(1);
}
