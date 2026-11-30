import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(
  readFileSync(new URL('../FIXTURE_MANIFEST.json', import.meta.url), 'utf8')
);

test('pinned PR478 fixtures match their recorded SHA-256 values', () => {
  for (const fixture of manifest.references.filter(x => x.fixturePath)) {
    const bytes = readFileSync(new URL('../' + fixture.fixturePath, import.meta.url));
    const digest = createHash('sha256').update(bytes).digest('hex');
    assert.equal(digest, fixture.sha256, fixture.fixturePath);
  }
  assert.equal(manifest.authority, 'syntheticOnly');
  assert.equal(manifest.liveData, false);
  assert.equal(manifest.worker, false);
  assert.equal(manifest.d1, false);
  assert.equal(manifest.deployment, false);
});
