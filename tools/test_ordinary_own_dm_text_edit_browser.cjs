"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){
 await page.waitForFunction(()=>typeof Game?.UI?.sendChat==='function'&&typeof Game?.OrdinaryWorld?.captureConfirmed==='function',null,{timeout:15000});
 if(!await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true)){
  const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();
 }
 await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});
 assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);
 assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
 await page.evaluate(()=>Game.UI.stopLoops?.());
}
async function showChat(page){
 if(await page.locator('#app').getAttribute('data-mobile-panel-focus')!==null){
  const selected=page.locator('#mobilePanelTabs [aria-expanded="true"]');
  await selected.waitFor({state:'visible'});await selected.tap();
 }
 await page.locator('#chatLog').waitFor({state:'visible'});
}
const stats=page=>page.evaluate(()=>{const s=Game.__S;return {points:s.me.points,rep:s.rep,wins:s.me.wins,influence:s.me.influence,battles:s.battles.length,events:s.events.length,total:Game._ConflictEconomy.sumPointsSnapshot().total,ledger:JSON.stringify(Game.__D.moneyLog)};});
async function runTree(browser,tree){
 const server=serve(tree);await new Promise((res,rej)=>{server.once('error',rej);server.listen(0,'127.0.0.1',res);});const origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  const peer=await page.evaluate(()=>Object.values(Game.__S.players).find(p=>p.npc===true&&p.role==='crowd')?.id);assert.ok(peer);
  await page.evaluate(peer=>Game.UI.openDM(peer),peer);
  await page.locator('#dmInput').waitFor({state:'visible'});
  for(const text of ['Первая вымышленная реплика.','Соседняя вымышленная реплика.']){
   await page.locator('#dmInput').fill(text);await page.locator('#dmSend').tap();
   await page.waitForFunction(({peer,text})=>(Game.__S.dm.logs[peer]||[]).some(row=>row.ownOrdinaryText===true&&row.text===text),{peer,text});
  }
  const prior=await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),before=await stats(page);
  const original=prior.find(row=>row.ownOrdinaryText===true&&row.text==='Первая вымышленная реплика.');assert.ok(original);
  // Actual normal send, with its ordinary NPC reply, saves the plain thread
  // before any edit/delete/sticker; no manual capture in this browser path.
  assert.equal(await page.evaluate(()=>Game.OrdinaryWorld.captureStatus().kind),'saved');
  assert.deepEqual(await page.evaluate(peer=>JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(Game.__S.me.name))).checkpoint.state.ordinaryDmHistory[peer],peer),prior);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);
  await page.evaluate(peer=>Game.UI.openDM(peer),peer);await page.locator('#dmInput').waitFor({state:'visible'});
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),prior);
  assert.deepEqual(await stats(page),before);
  console.log(tree+' ORDINARY_OWN_DM_AUTOSAVE_RELOAD_PASS');
  const row=page.locator('#dmLog [data-own-dm-msg-id='+JSON.stringify(original.id)+']');
  const button=row.getByRole('button',{name:'Изменить',exact:true});
  await button.waitFor({state:'visible'});await button.tap();
  const dialog=page.locator('#ordinaryOwnDmTextEditDialog');await dialog.waitFor({state:'visible'});
  const editor=dialog.getByRole('textbox',{name:'Текст личного сообщения'});
  await editor.fill('Не сохранённая реплика.');await dialog.getByRole('button',{name:'Отмена',exact:true}).tap();await dialog.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),prior);
  await button.tap();await dialog.waitFor({state:'visible'});
  assert.equal(await editor.inputValue(),original.text);
  await editor.fill('Исправленная вымышленная реплика!');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).tap();await dialog.waitFor({state:'hidden'});
  await row.locator('.ordinaryOwnDmTextEdited').waitFor({state:'visible'});assert.equal(await row.locator('.ordinaryOwnDmTextEdited').innerText(),'Изменено');
  assert.ok((await row.innerText()).includes('Исправленная вымышленная реплика!'));
  const expected=prior.map(m=>m.id===original.id?{...m,text:'Исправленная вымышленная реплика!',edited:true}:m);
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),expected);
  assert.deepEqual(await page.evaluate(peer=>JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(Game.__S.me.name))).checkpoint.state.ordinaryDmHistory[peer],peer),expected);
  assert.deepEqual(await stats(page),before);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);
  await page.evaluate(peer=>Game.UI.openDM(peer),peer);
  await row.locator('.ordinaryOwnDmTextEdited').waitFor({state:'visible'});
  assert.equal(await row.count(),1);assert.ok((await row.innerText()).includes('Исправленная вымышленная реплика!'));
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),expected);
  assert.deepEqual(await stats(page),before);
  console.log(tree+' ORDINARY_OWN_DM_TEXT_EDIT_RELOAD_PASS');
  // Delete the same now-restored private row. The actual native confirmation
  // must allow cancellation without changing any neighbor or the original.
  await button.tap();await dialog.waitFor({state:'visible'});
  const remove=dialog.getByRole('button',{name:'Удалить сообщение',exact:true});
  let pending=page.waitForEvent('dialog'),click=remove.tap();
  let confirm=await pending;assert.equal(confirm.type(),'confirm');assert.ok(confirm.message().includes('Сообщение удалено'));await confirm.dismiss();await click;
  assert.equal(await dialog.isVisible(),true);assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),expected);
  pending=page.waitForEvent('dialog');click=remove.tap();
  confirm=await pending;assert.equal(confirm.type(),'confirm');await confirm.accept();await click;
  await dialog.waitFor({state:'hidden'});
  await row.locator('.ordinaryOwnDmTextDeleted').waitFor({state:'visible'});
  assert.equal(await row.locator('.ordinaryOwnDmTextDeleted').innerText(),'Сообщение удалено');
  assert.equal(await row.getByRole('button',{name:'Изменить',exact:true}).count(),0);
  const terminal=expected.map(m=>{if(m.id!==original.id)return m;const next={...m,text:'Сообщение удалено',deleted:true};delete next.edited;return next;});
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),terminal);
  assert.deepEqual(await page.evaluate(peer=>JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(Game.__S.me.name))).checkpoint.state.ordinaryDmHistory[peer],peer),terminal);
  assert.deepEqual(await stats(page),before);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await page.evaluate(peer=>Game.UI.openDM(peer),peer);
  await row.locator('.ordinaryOwnDmTextDeleted').waitFor({state:'visible'});
  assert.equal(await row.count(),1);assert.equal(await row.locator('.ordinaryOwnDmTextDeleted').innerText(),'Сообщение удалено');
  assert.equal(await row.getByRole('button',{name:'Изменить',exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),terminal);
  assert.deepEqual(await stats(page),before);
  console.log(tree+' ORDINARY_OWN_DM_TOMBSTONE_RELOAD_PASS');
 }finally{await context.close();await new Promise(res=>server.close(res));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
