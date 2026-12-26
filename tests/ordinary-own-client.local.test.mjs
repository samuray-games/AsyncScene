// Actual source product consumer methods (isolated from unrelated UI/session
// wiring), actual local business service and native persisted result.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {openOwnClientFixture} from './ordinary-own-client-fixture.local.mjs';
import * as presentation from '../docs/ui/ordinary-progress-topbar.local.mjs';
const local={me:{points:31,wins:7,influence:3},rep:5};
function controller(tree,root,api){
 const source=fs.readFileSync(new URL('../'+tree+'/social/social-battles-ui.js',import.meta.url),'utf8');
 const seg=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+1);assert.ok(start>=0&&end>start);return source.slice(start,end);};
 // Same product helper code, with only the dynamic module load directed to the
 // already imported exact ESM helper because this fixture is source-extracted.
 const helpers=seg('    let ownsOrdinaryProgress = false;','    const drafts = new Map();').replace('import("../ui/ordinary-progress-topbar.local.mjs")','loadPresentation()');
 const projection=seg('  const ATTACK_TYPES =','  const ERROR_TEXT =')+seg('  const isRecord =','  const uuid =');
 const apply=seg('    function applyView(battleId, view) {','    async function refreshAll(');
 const refresh=seg('    async function refreshAll(actionError = null) {','    async function start()');
 const fn=new Function('root','api','loadPresentation',`
   let disposed=false, accessRevoked=false;
   const state={me:null,views:new Map(),expanded:null};
   let cancelEdit=null;
   const forgetDraft=()=>{},render=()=>{},setError=()=>{};
   const refreshList=async()=>true,refreshBattle=async()=>null;
   ${projection}
   ${helpers}
   ${apply}
   ${refresh}
   return {state,acceptOwnProfile,applyView,refreshAll,wait:async()=>{await ownPresentationLoading;await ownProgressRequest;},dispose:()=>{disposed=true;state.me=null;redrawOwnProgress();}};
 `);
 return fn(root,api,()=>Promise.resolve(presentation));
}
const localBefore=structuredClone(local);
const labels=(root)=>root.Game.OrdinaryProgressTopbar.read().textById;
const expected=p=>({mePoints:String(p.points),meRep:String(p.rep),meWins:String(p.wins),meInfluence:String(p.influence)});
const dash={mePoints:'—',meRep:'—',meWins:'—',meInfluence:'—'};
for(const tree of ['docs','AsyncScene/Web'])test(tree+' explicit me response, actual new profile result, terminal own refresh, unavailable and legacy',async t=>{
 const fixture=await openOwnClientFixture();t.after(()=>fixture.close());
 let calls=0,online=true,provideMode=true;const root={Game:{UI:{requestRenderAll(){}}}};
 const api={async me(){calls++;if(!online)throw Error('fixture unavailable');const data={actorId:fixture.id,displayName:'Fictional citizen',allowedColors:['y'],ranklessFirstBattle:false};return provideMode?{...data,ordinaryProgressMode:'server-owned',ordinaryProgress:await fixture.read()}:data;}};
 const c=controller(tree,root,api);
 c.acceptOwnProfile(await api.me());await c.wait();
 const initial=await fixture.read();assert.deepEqual(initial.progress,{points:10,rep:0,wins:0,influence:0,weekly:{gained:0,startAt:0}});assert.deepEqual(labels(root),expected(initial.progress));assert.equal(calls,1);
 // Actual existing public domain projection; explicit fictional open text
 // attached by the fixture just as in the prior ordinary renderer tests.
 const view=await fixture.settle();
 const texts={A:{attack:{text:'Атака А',offerId:'attack_N'},defense:{text:'Защита А',offerId:'defense_S'}},B:{attack:{text:'Атака Б',offerId:'attack_N'},defense:{text:'Защита Б',offerId:'defense_C'}}};
 const full={...view,selfSide:"A",committedTexts:texts,participantNames:{self:'Фиктивный житель',opponent:'Слабак'}};
 online=false;assert.equal(c.applyView(full.battleId,full),full);await c.wait();assert.deepEqual(labels(root),dash);assert.equal(calls,2);
 await c.refreshAll();await c.wait();assert.deepEqual(labels(root),dash);assert.equal(calls,3);
 provideMode=false;online=true;await c.refreshAll();await c.wait();assert.deepEqual(labels(root),dash);assert.equal(root.Game.OrdinaryProgressMode,'server-owned');assert.equal(calls,4);
 provideMode=true;await c.refreshAll();await c.wait();const final=await fixture.read();assert.equal(final.progress.points,12);assert.equal(final.progress.rep,1);assert.equal(final.progress.wins,1);assert.deepEqual(labels(root),expected(final.progress));assert.equal(calls,5);
 const durable=await fixture.snapshot();
 assert.equal(c.applyView(full.battleId,full),full);await c.refreshAll();await c.wait();assert.equal(calls,5);assert.deepEqual(await fixture.snapshot(),durable);
 c.dispose();assert.deepEqual(labels(root),dash);
 // Subsequent ordinary old/pilot me response is valid, not a failed read
 // from the explicit active ordinary profile; it restores former display.
 const legacy=controller(tree,root,api);legacy.acceptOwnProfile({actorId:'fictional_old',ranklessFirstBattle:true});await legacy.refreshAll();assert.equal(root.Game.OrdinaryProgressMode,'ordinary-local');assert.equal(root.Game.OrdinaryProgressTopbar,undefined);assert.equal(calls,5);
 const freshRoot={Game:{UI:{requestRenderAll(){}}}},freshPilot=controller(tree,freshRoot,api);freshPilot.acceptOwnProfile({actorId:'fictional_pilot',ranklessFirstBattle:true,ordinaryProgressMode:'server-owned',ordinaryProgress:final});await freshPilot.refreshAll();assert.equal(freshRoot.Game.OrdinaryProgressMode,undefined);assert.equal(freshRoot.Game.OrdinaryProgressTopbar,undefined);assert.equal(calls,5);assert.deepEqual(local,localBefore);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' two native terminals while one own read is pending never paint the older response',async t=>{
 const fixture=await openOwnClientFixture();t.after(()=>fixture.close());
 const root={Game:{UI:{requestRenderAll(){}}}};
 let calls=0,hold=false,release;
 const profile=async()=>({actorId:fixture.id,displayName:'Fictional citizen',allowedColors:['y'],ranklessFirstBattle:false,ordinaryProgressMode:'server-owned',ordinaryProgress:await fixture.read()});
 const api={async me(){calls++;const captured=await profile();if(hold){hold=false;return new Promise(resolve=>{release=()=>resolve(captured);});}return captured;}};
 const c=controller(tree,root,api);c.acceptOwnProfile(await api.me());await c.wait();
 const texts={A:{attack:{text:'Атака А',offerId:'attack_N'},defense:{text:'Защита А',offerId:'defense_S'}},B:{attack:{text:'Атака Б',offerId:'attack_N'},defense:{text:'Защита Б',offerId:'defense_C'}}};
 const full=v=>({...v,selfSide:'A',committedTexts:texts,participantNames:{self:'Фиктивный житель',opponent:'Слабак'}});
 const first=full(await fixture.settle('fictional-client-first-terminal'));
 assert.equal((await fixture.read()).progress.points,12);hold=true;c.applyView(first.battleId,first);
 for(let i=0;i<30&&!release;i++)await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof release,'function');
 assert.deepEqual(labels(root),dash);assert.equal(calls,2);
 const second=full(await fixture.settle('fictional-client-second-terminal'));
 assert.equal((await fixture.read()).progress.points,14);c.applyView(second.battleId,second);
 assert.equal(calls,2);assert.deepEqual(labels(root),dash);
 release();await c.wait();
 assert.deepEqual(labels(root),dash);assert.equal(calls,2);
 await c.refreshAll();await c.wait();
 const latest=await fixture.read();assert.equal(latest.progress.wins,2);assert.deepEqual(labels(root),expected(latest.progress));assert.equal(calls,3);
 const saved=await fixture.snapshot();await c.refreshAll();assert.equal(calls,3);assert.deepEqual(await fixture.snapshot(),saved);
});
