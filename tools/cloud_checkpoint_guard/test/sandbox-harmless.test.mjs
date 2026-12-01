import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

test('recovered candidate runs non-root, with read-only source and bounded temporary storage', () => {
  assert.equal(process.getuid(), 65532);
  assert.equal(existsSync('/candidate/README.md'), true);
  assert.throws(() => writeFileSync('/candidate/README.md', 'substitution'), error => ['EROFS', 'EACCES'].includes(error.code));
  const temporary = `/tmp/checkpoint-drill-${randomUUID()}`;
  writeFileSync(temporary, 'harmless sandbox recovery drill');
  assert.equal(existsSync(temporary), true);
  unlinkSync(temporary);
});
