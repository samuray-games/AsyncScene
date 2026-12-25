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
  const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);await showChat(page);
  const input=page.locator('#chatInput');await input.fill('Первая вымышленная реплика.');await page.locator('#btnSend').tap();
  const h=await page.waitForFunction(()=>Game.__S.chat.find(m=>m.sourceTag==='ordinary_player_text'&&m.text==='первая вымышленная реплика')?.id||false);
  const id=await h.jsonValue();await h.dispose();await showChat(page);
  const bubble=page.locator('#chatLog .bubble[data-msg-id='+JSON.stringify(id)+']');
  await bubble.waitFor({state:'visible'});assert.equal(await bubble.locator('.ordinaryOwnTextEdited').count(),0);
  const prior=await page.evaluate(id=>{const S=Game.__S;return {row:S.chat.find(m=>m.id===id),others:S.chat.filter(m=>m.id!==id),at:S.lastPlayerMessageAt??null,nonces:S.chatAutoReplyNonceByMessageId||{},reward:S.points.lastChatRewardAt||0};},id),before=await stats(page);
  await bubble.getByRole('button',{name:'Изменить',exact:true}).tap();
  const dialog=page.locator('#ordinaryOwnTextEditDialog');await dialog.waitFor({state:'visible'});
  await dialog.getByRole('textbox',{name:'Текст сообщения'}).fill('Изменённая вымышленная реплика!');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).tap();await dialog.waitFor({state:'hidden'});
  await bubble.locator('.ordinaryOwnTextEdited').waitFor({state:'visible'});
  assert.equal(await bubble.locator('.ordinaryOwnTextEdited').innerText(),'Изменено');
  assert.equal(await bubble.locator('.txt').innerText(),'изменённая вымышленная реплика');
  const actual=await page.evaluate(id=>{const S=Game.__S,w=JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(S.me.name)));return {row:S.chat.find(m=>m.id===id),others:S.chat.filter(m=>m.id!==id),at:S.lastPlayerMessageAt??null,nonces:S.chatAutoReplyNonceByMessageId||{},reward:S.points.lastChatRewardAt||0,saved:w.checkpoint.state.chat.find(m=>m.id===id)};},id);
  assert.deepEqual(actual.row,{...prior.row,text:'изменённая вымышленная реплика',edited:true});
  assert.deepEqual(actual.saved,actual.row);assert.deepEqual(actual.others,prior.others);
  assert.equal(actual.at,prior.at);assert.deepEqual(actual.nonces,prior.nonces);assert.equal(actual.reward,prior.reward);assert.deepEqual(await stats(page),before);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await showChat(page);
  await bubble.locator('.ordinaryOwnTextEdited').waitFor({state:'visible'});assert.equal(await bubble.locator('.txt').innerText(),'изменённая вымышленная реплика');
  assert.equal(await bubble.count(),1);
  assert.deepEqual(await page.evaluate(id=>Game.__S.chat.find(m=>m.id===id),id),actual.row);
  assert.deepEqual(await stats(page),before);
  console.log(tree+' ORDINARY_OWN_TEXT_EDIT_RELOAD_PASS');
 }finally{await context.close();await new Promise(res=>server.close(res));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
