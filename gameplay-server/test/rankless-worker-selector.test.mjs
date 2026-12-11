import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectRanklessBattleWorker} from '../production/rankless-worker-selector.mjs';
test('the first battle cannot replace the existing worker unless explicitly enabled with voting',()=>{
  const existing={}, pilot={};
  const reader=()=>{};
  let builds=0;
  const prepare=(env, lines)=>{
    assert.equal(env.RANKLESS_FIRST_BATTLE,'enabled');
    assert.equal(env.SIGNED_SPECTATOR_VOTES,'enabled');
    assert.equal(lines,reader);
    builds++;
    return pilot;
  };
  for(const config of [{},{RANKLESS_FIRST_BATTLE:'enabled'},{SIGNED_SPECTATOR_VOTES:'enabled'}])
    assert.equal(selectRanklessBattleWorker(config,existing,prepare,reader),existing);
  assert.equal(builds,0);
  assert.equal(selectRanklessBattleWorker({RANKLESS_FIRST_BATTLE:'enabled',SIGNED_SPECTATOR_VOTES:'enabled'},existing,prepare,reader),pilot);
  assert.equal(builds,1);
});
