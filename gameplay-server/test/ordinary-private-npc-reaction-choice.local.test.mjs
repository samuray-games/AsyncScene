import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
import {chooseOrdinaryPrivateNpcReactionDefault as choose} from '../src/ordinary-progress/ordinary-private-npc-reaction-choice.local.mjs';
for(const tree of ['docs','AsyncScene/Web']){
 let current=0;
 const MathFixture=Object.create(Math);MathFixture.random=()=>current;
 const box={Game:{__S:{players:{}},Data:{}},Math:MathFixture,setTimeout:()=>0,console};box.window=box;vm.createContext(box);
 vm.runInContext(readFileSync(root+tree+'/util.js','utf8'),box);
 vm.runInContext(readFileSync(root+tree+'/npcs.js','utf8'),box);
 box.Game.NPC.seedPlayers(box.Game.__S);
 const active=Array.from(box.Game.NPC.getAll()).filter(n=>n.name&&!box.Game.NPC.isAutomaticNpcPaused(n));
 const ordinary=active.filter(n=>n.role==='crowd').map(n=>n.id);
 assert.equal(ordinary.length,9);assert.equal(active.filter(n=>n.role==='cop').length,3);assert.equal(active.length,12);
 const counts=new Map();
 const compare=sample=>{
  current=sample;
  const picked=box.Game.NPC.pickReactingNpc(),actual=choose(ordinary,sample);
  const expected=picked.role==='crowd'?{kind:'selected',npcId:picked.id}:{kind:'none'};
  assert.deepEqual(actual,expected,'sample '+sample);
  return actual;
 };
 for(let slot=0;slot<21;slot++){
  const result=compare((slot+0.5)/21),key=result.kind==='selected'?result.npcId:'none';counts.set(key,(counts.get(key)??0)+1);
  if(slot!==0){const boundary=slot/21;compare(boundary);compare(boundary-Number.EPSILON);compare(boundary+Number.EPSILON);}
 }
 compare(0);compare(1-Number.EPSILON);
 for(const id of ordinary)assert.equal(counts.get(id),2);
 assert.equal(counts.get('none'),3);assert.equal(counts.size,10);
 assert.equal(choose(ordinary.slice(1),0.5).kind,'uncomputed');
 assert.equal(choose([...ordinary.slice(1),ordinary[1]],0.5).kind,'uncomputed');
 assert.equal(choose([...ordinary.slice(1),'npc_cop_v'],0.5).kind,'uncomputed');
 assert.equal(choose(ordinary,1).kind,'uncomputed');
 assert.equal(choose(ordinary,NaN).kind,'uncomputed');
 assert.deepEqual(choose(ordinary.slice().reverse(),0.5),choose(ordinary,0.5));
 console.log(tree+' ORDINARY_PRIVATE_NPC_DEFAULT_CHOICE_EXACT_PARITY_PASS 21 midpoints + boundaries');
}
