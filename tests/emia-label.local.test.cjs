const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
for(const tree of ['docs','AsyncScene/Web']){
 const box={window:{Game:{}}};vm.runInNewContext(fs.readFileSync(tree+'/ui/emia-label.js','utf8'),box);const M=box.window.Game.MoneyLabel;
 test(tree+' emia forms and actual dual legacy/new routing',()=>{
  const examples={0:'0 емий',1:'1 емия',2:'2 емии',4:'4 емии',5:'5 емий',11:'11 емий',14:'14 емий',21:'21 емия',22:'22 емии',25:'25 емий',101:'101 емия'};
  for(const [n,s] of Object.entries(examples))assert.equal(M.format(Number(n)),s);
  assert.equal(M.format(1,'accusative'),'1 емию');assert.equal(M.format(21,'accusative'),'21 емию');assert.equal(M.format('1'),null);assert.equal(M.symbol,'Ⓔ');
  const src=fs.readFileSync(tree+'/ui/ui-core.js','utf8'),a=src.indexOf('  UI.pushSystem ='),b=src.indexOf('  UI.pushIncomingSystem =',a);assert.ok(a>=0&&b>a);
  const seen=[],UI={showStatToast:(kind,text)=>seen.push([kind,text])},ctx={UI,Game:{},pushChat:o=>seen.push(['chat',o.text])};vm.runInNewContext(src.slice(a,b),ctx);
  UI.pushSystem('Старое 💰');UI.pushSystem('Новое Ⓔ');UI.pushSystem('Репутация ⭐');UI.pushSystem('Обычное сообщение');assert.deepEqual(seen,[['points','Старое 💰'],['points','Новое Ⓔ'],['rep','Репутация ⭐'],['chat','Обычное сообщение']]);
 });
}
for(const tree of ['docs','AsyncScene/Web'])test(tree+' canonical topbar accessible money label never uses stale local amount',()=>{
 const src=fs.readFileSync(tree+'/ui/ui-core.js','utf8');
 const a=src.indexOf('  function readOwnProgressPresentation(){'),b=src.indexOf('  UI.updateArgStrengthPills =',a);assert.ok(a>=0&&b>a);
 const labelBox={window:{Game:{}}};vm.runInNewContext(fs.readFileSync(tree+'/ui/emia-label.js','utf8'),labelBox);
 const label={value:'stale 999',setAttribute(k,v){if(k==='aria-label')this.value=v;}};
 const els=new Map(); const el=id=>{if(!els.has(id))els.set(id,{textContent:'',style:{},classList:{remove(){}},removeAttribute(){},closest(){return null;},querySelector(){return label;}});return els.get(id)};
 const Game={MoneyLabel:labelBox.window.Game.MoneyLabel},S={me:{points:999}};
 const ctx={Game,S,$:el,hideStatHoverHint(){},activeDeltaToasts:{},dismissDeltaToast(){}};
 vm.runInNewContext(src.slice(a,b)+'\nthis.api={readOwnTopbarView,ownPointsAmountLabel,renderCanonicalOwnTopbar};',ctx);
 const {readOwnTopbarView,ownPointsAmountLabel,renderCanonicalOwnTopbar}=ctx.api;
 assert.equal(ownPointsAmountLabel(readOwnTopbarView()),'999 емий');assert.equal(renderCanonicalOwnTopbar(),false);
 Game.OrdinaryProgressMode='server-owned';Game.OrdinaryGameplayEntry={blocked:()=>true,networkMount:()=>false};
 Game.OrdinaryProgressTopbar={source:'social-own-progress-draft',read:()=>({kind:'canonical',textById:{mePoints:'7',meRep:'0',meWins:'0',meInfluence:'0'}})};
 assert.equal(ownPointsAmountLabel(readOwnTopbarView()),null);assert.equal(renderCanonicalOwnTopbar(),true);assert.equal(el('mePoints').textContent,'—');assert.equal(label.value,'Емия');
 Game.OrdinaryGameplayEntry.networkMount=()=>true;assert.equal(ownPointsAmountLabel(readOwnTopbarView()),'7 емий');assert.equal(renderCanonicalOwnTopbar(),true);assert.equal(el('mePoints').textContent,'7');assert.equal(label.value,'Емия: 7 емий');
 Game.OrdinaryProgressTopbar.source='untrusted-source';assert.equal(ownPointsAmountLabel(readOwnTopbarView()),null);assert.equal(renderCanonicalOwnTopbar(),true);assert.equal(label.value,'Емия');
 Game.OrdinaryGameplayEntry.blocked=()=>false;Game.OrdinaryProgressTopbar.read=()=>({kind:'canonical_unavailable'});assert.equal(ownPointsAmountLabel(readOwnTopbarView()),null);assert.equal(renderCanonicalOwnTopbar(),true);assert.equal(label.value,'Емия');
});
