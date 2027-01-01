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
