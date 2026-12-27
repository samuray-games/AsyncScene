import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {ordinaryPrivateNpcReactionPhrase as phrase} from '../src/ordinary-progress/ordinary-private-npc-reaction-phrase.local.mjs';
const root=process.argv[2]??fileURLToPath(new URL('../../',import.meta.url));
assert.ok(root,'exact existing source directory required');
for(const mirror of ['docs','AsyncScene/Web']){
 const box={Game:{__S:{players:{}},Data:{}},setTimeout:()=>0,console};box.window=box;vm.createContext(box);
 for(const file of ['util.js','npcs.js'])vm.runInContext(readFileSync(root+'/'+mirror+'/'+file,'utf8'),box);
 const speech=box.Game.NPCSpeech;
 assert.ok(speech);
 let cases=0;
 for(const block of ['victory','defeat','neutral'])
 for(const influence of [0,3,4,7,8,11,12,20]){
   const ctx=speech.makeCtx({id:'test',npc:true,role:'crowd',influence},{source:'battle_reply',block,channel:'battle'});
   const pool=speech.getPool(ctx);
   assert.equal(pool.templates.length,2);
   for(const sample of [0,0.499999,0.5,1-Number.EPSILON]){
    assert.equal(phrase(block,influence,sample),pool.templates[Math.floor(sample*2)],JSON.stringify({mirror,block,influence,sample,ctx}));
    cases++;
   }
 }
 assert.equal(phrase('unknown',0,0),null);
 assert.equal(phrase('victory',0,1),null);
 console.log(mirror+' ORDINARY_PRIVATE_NPC_PHRASE_EXACT_POOL_PASS '+cases+' cases');
}
