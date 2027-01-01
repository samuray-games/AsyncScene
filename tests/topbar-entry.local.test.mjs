import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import { ordinaryTopbarPresentation } from '../docs/ui/ordinary-progress-topbar.local.mjs';
import { projectOrdinaryPlayerProgress } from '../gameplay-server/src/ordinary-progress/ordinary-progress-view.local.mjs';
// Actual changed UI source block and actual requestRenderAll scheduling, using
// synthetic DOM/transport only. No browser, network or full-game claim.
const capture=fs.readFileSync(new URL('./ordinary-native-draw-result.json',import.meta.url));
assert.equal(createHash('sha256').update(capture).digest('hex'),'a8cbc3075fd5604f2934e9c6564f669b94f8ec2d8e1b0c823fcbc18cd9e3e034');
const saved=JSON.parse(capture),savedProgress=saved.progress.snapshot;
const winner=saved.views.find(v=>v.selfSide===saved.vote.final_choice).participants.self;
const loser=saved.views.find(v=>v.selfSide!==saved.vote.final_choice).participants.self;
const trees=['docs','AsyncScene/Web'];
for(const tree of trees)test(tree+' actual topbar branch, explicit source, unavailable and ordinary return',()=>{
 const src=fs.readFileSync(new URL('../'+tree+'/ui/ui-core.js',import.meta.url),'utf8');
 const segment=(a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start+1);assert.ok(start>=0&&end>start);return src.slice(start,end);};
 const funcs=segment('  function readOwnProgressPresentation(){','  UI.updateArgStrengthPills = function(){');
 const tone=segment("  UI.updateArgStrengthPills = function(){", "\n  };\n");
 const block=segment('      const mi = $("meInfluence");','      Game.OrdinaryTerritory?.ensureInitial?.();\n      Game.OrdinaryTerritory?.renderOffer?.();\n      UI.updateMeNamePill();');
 const refresh=segment('  UI.requestRenderAll = function(){','  const captureInlineNpcDuelChoiceFocus');
 const delta=segment('  UI.emitStatDelta = (kind, delta, opts) => {','  // Action toast anchored');
 const ids=['meInfluence','mePoints','meWins','meRep','meRepNeed','weeklyCapNote','weeklyCapLine','mePointsOverflow','pointsCapNote','statToast_points'];
 function element(){const attrs=new Map(),classes=new Set();return {textContent:'',style:{},attrs,classes,removeAttribute:k=>attrs.delete(k),setAttribute:(k,v)=>attrs.set(k,v),classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},closest:()=>elementOwner};}
 const elementOwner=element(),nodes=Object.fromEntries(ids.map(x=>[x,element()]));
 const toneDom={tier:element(),next:element()};
 let localHints=0,deltas=0,frames=[],mode='ordinary-local',progress=null;
 const S={me:{points:31,rep:99,wins:7,influence:3},rep:5,overPoints:2,progress:{weekStartAt:5}};
 const UI={__renderLock:0,__renderQueued:false};
 const Game={UI,Data:{POINTS_SOFT_CAP:20,CAP_MESSAGES:{points:'local cap',rep:'local weekly'}},__A:{repNeedForNextInfluence(){localHints++;return 18;},weeklyCapActive(){localHints++;return true;}}};
 const ctx=vm.createContext({Game,UI,S,$:k=>nodes[k],requestAnimationFrame:f=>frames.push(f),ensureArgPillsDOM:()=>toneDom,syncTopbarStatTitles(){},hideStatHoverHint(){},activeStatHoverHint:null,balanceContains:()=>false,setStatHoverHint(){},maybeQueueStatDeltaFromState(){},activeDeltaToasts:{},dismissDeltaToast(){},showDeltaToastInstant(){deltas++;}});
 vm.runInContext(funcs+tone+'\n};\n'+refresh+delta+'\nUI.renderAll=()=>{'+block+'};',ctx);
 const read=()=>['mePoints','meRep','meWins','meInfluence'].map(id=>nodes[id].textContent);
 const flush=()=>{assert.equal(frames.length,1);frames.shift()();};
 const update=(nextMode,nextProgress)=>{mode=nextMode;Game.OrdinaryProgressMode=nextMode;progress=nextProgress;UI.requestRenderAll();flush();};
 UI.requestRenderAll();flush();assert.deepEqual(read(),['31','5','7','3']);assert.ok(nodes.mePoints.classes.has('points-softcap'));assert.equal(nodes.mePointsOverflow.textContent,'×2');assert.equal(nodes.meRepNeed.textContent,'18');UI.emitStatDelta('points',1);assert.equal(deltas,1);
 const before=structuredClone(S),hintCount=localHints;
 const snapshot=structuredClone(savedProgress),snapshotBefore=structuredClone(savedProgress);
 const expected=id=>{const r=snapshot.players.find(p=>p.actorId===id);return [r.points,r.rep,r.wins,r.influence].map(String);};
 const actor=tree==='docs'?winner:loser;
 // Explicit independent mode; synthetic canonical transport supplies only its own known progress projection.
 Game.OrdinaryProgressTopbar={read:()=>ordinaryTopbarPresentation(mode,progress?projectOrdinaryPlayerProgress(progress,actor):null)};
 update('server-owned',snapshot);assert.deepEqual(read(),expected(actor));assert.equal(nodes.mePointsOverflow.textContent,'');assert.equal(nodes.meRepNeed.textContent,'—');assert.ok(!nodes.mePoints.classes.has('points-softcap'));assert.ok(!nodes.meRepNeed.classes.has('is-cap'));assert.equal(elementOwner.attrs.has('data-stat-cap-hint'),false);assert.equal(localHints,hintCount);UI.emitStatDelta('points',99);assert.equal(deltas,1);assert.deepEqual(S,before);
 update('server-owned',null);assert.deepEqual(read(),['—','—','—','—']);assert.equal(localHints,hintCount);UI.updateArgStrengthPills();assert.equal(toneDom.tier.textContent,'Твой тон: —');assert.equal(toneDom.next.hidden,true);
 update('unknown-mode',snapshot);assert.deepEqual(read(),['—','—','—','—']);
 update('server-owned',snapshot);assert.deepEqual(read(),expected(actor));assert.deepEqual(snapshot,snapshotBefore);
 delete Game.OrdinaryProgressTopbar;UI.requestRenderAll();flush();assert.deepEqual(read(),['—','—','—','—']);
 Game.OrdinaryProgressTopbar={read(){throw Error('fictional unavailable');}};UI.requestRenderAll();flush();assert.deepEqual(read(),['—','—','—','—']);
 Game.OrdinaryProgressMode='ordinary-local';UI.requestRenderAll();flush();assert.deepEqual(read(),['31','5','7','3']);assert.ok(nodes.mePoints.classes.has('points-softcap'));assert.equal(nodes.meRepNeed.textContent,'18');assert.deepEqual(S,before);
});
