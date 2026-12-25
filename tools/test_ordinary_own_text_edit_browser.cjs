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
  // The normal public composer has already checkpointed its actual synchronous
  // rows before any edit or battle, with no manual capture in this test.
  assert.equal(await page.evaluate(()=>Game.OrdinaryWorld.captureStatus().kind),'saved');
  const autosaved=await page.evaluate(()=>{const S=Game.__S,checkpoint=JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(S.me.name))).checkpoint.state;return {chat:S.chat,stored:checkpoint.chat};});
  assert.deepEqual(autosaved.stored,autosaved.chat);
  const autosavedStats=await stats(page);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await showChat(page);
  await bubble.waitFor({state:'visible'});assert.equal(await bubble.locator('.txt').innerText(),'первая вымышленная реплика');
  assert.deepEqual(await page.evaluate(id=>Game.__S.chat.find(m=>m.id===id),id),autosaved.chat.find(m=>m.id===id));
  assert.deepEqual(await stats(page),autosavedStats);
  console.log(tree+' ORDINARY_OWN_PUBLIC_AUTOSAVE_RELOAD_PASS');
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
  // Use the real existing edit action, then the explicit delete confirmation.
  // Cancel first: the exact native row must remain unchanged.
  await bubble.getByRole('button',{name:'Изменить',exact:true}).tap();
  const editDialog=page.locator('#ordinaryOwnTextEditDialog');await editDialog.waitFor({state:'visible'});
  let pending=page.waitForEvent('dialog'),click=editDialog.getByRole('button',{name:'Удалить сообщение',exact:true}).tap();
  let confirm=await pending;assert.equal(confirm.type(),'confirm');assert.ok(confirm.message().includes('Сообщение удалено'));await confirm.dismiss();await click;
  assert.equal(await editDialog.isVisible(),true);
  assert.deepEqual(await page.evaluate(id=>Game.__S.chat.find(m=>m.id===id),id),actual.row);
  pending=page.waitForEvent('dialog');click=editDialog.getByRole('button',{name:'Удалить сообщение',exact:true}).tap();
  confirm=await pending;assert.equal(confirm.type(),'confirm');await confirm.accept();await click;
  await editDialog.waitFor({state:'hidden'});
  await bubble.locator('.ordinaryOwnTextDeleted').waitFor({state:'visible'});
  assert.equal(await bubble.locator('.txt').innerText(),'Сообщение удалено');
  assert.equal(await bubble.getByRole('button',{name:'Изменить',exact:true}).count(),0);
  const expected={...actual.row,text:'Сообщение удалено',sourceTag:'ordinary_player_text_deleted'};delete expected.edited;
  assert.deepEqual(await page.evaluate(id=>Game.__S.chat.find(m=>m.id===id),id),expected);
  assert.deepEqual(await page.evaluate(id=>JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(Game.__S.me.name))).checkpoint.state.chat.find(m=>m.id===id),id),expected);
  assert.deepEqual(await stats(page),before);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await showChat(page);
  await bubble.locator('.ordinaryOwnTextDeleted').waitFor({state:'visible'});assert.equal(await bubble.count(),1);
  assert.equal(await bubble.locator('.txt').innerText(),'Сообщение удалено');
  assert.equal(await bubble.getByRole('button',{name:'Изменить',exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(id=>Game.__S.chat.find(m=>m.id===id),id),expected);
  assert.deepEqual(await stats(page),before);
  console.log(tree+' ORDINARY_OWN_TEXT_TOMBSTONE_RELOAD_PASS');
  // A second actual public composer message moves, rather than sending it
  // again. Pick an explicitly available ordinary peer without a prior thread.
  await page.locator('#chatInput').fill('Отдельное вымышленное сообщение для переноса.');
  await page.locator('#btnSend').tap();await showChat(page);
  const moveHandle=await page.waitForFunction(()=>Game.__S.chat.find(m=>m.sourceTag==='ordinary_player_text'&&m.text==='отдельное вымышленное сообщение для переноса')?.id||false);
  const moveId=await moveHandle.jsonValue();await moveHandle.dispose();
  const peer=await page.evaluate(()=>Object.values(Game.__S.players).find(p=>p.npc===true&&p.role==='crowd'&&!Object.hasOwn(Game.__S.dm.logs,p.id))?.id);assert.ok(peer);
  const source=page.locator('#chatLog .bubble[data-msg-id='+JSON.stringify(moveId)+']');
  const moveBefore=await page.evaluate(({moveId,peer})=>{const S=Game.__S;return {row:S.chat.find(m=>m.id===moveId),others:S.chat.filter(m=>m.id!==moveId),thread:S.dm.logs[peer]||null,at:S.lastPlayerMessageAt??null,nonces:S.chatAutoReplyNonceByMessageId||{},reward:S.points.lastChatRewardAt||0};},{moveId,peer}),moveStats=await stats(page);
  await source.getByRole('button',{name:'Изменить',exact:true}).tap();await editDialog.waitFor({state:'visible'});
  const choose=editDialog.getByRole('combobox',{name:'Кому в личку'}),moveButton=editDialog.getByRole('button',{name:'Перенести в личку',exact:true});
  assert.equal(await moveButton.isEnabled(),false);await choose.selectOption(peer);assert.equal(await moveButton.isEnabled(),true);
  pending=page.waitForEvent('dialog');click=moveButton.tap();
  confirm=await pending;assert.ok(confirm.message().includes('уже могли прочитать'));await confirm.dismiss();await click;
  assert.equal(await editDialog.isVisible(),true);
  assert.deepEqual(await page.evaluate(({moveId,peer})=>({row:Game.__S.chat.find(m=>m.id===moveId),thread:Game.__S.dm.logs[peer]||null}),{moveId,peer}),{row:moveBefore.row,thread:null});
  pending=page.waitForEvent('dialog');click=moveButton.tap();
  confirm=await pending;await confirm.accept();await click;
  await editDialog.waitFor({state:'hidden'});
  const dmRow=page.locator('#dmLog [data-own-dm-msg-id]').filter({has:page.locator('.ordinaryOwnDmOriginallyPublished')});
  await dmRow.waitFor({state:'visible'});assert.equal(await dmRow.count(),1);
  assert.ok((await dmRow.innerText()).includes(moveBefore.row.text));
  assert.equal(await dmRow.locator('.ordinaryOwnDmOriginallyPublished').innerText(),'Опубликовано ранее');
  assert.equal(await dmRow.locator('.ordinaryOwnDmTextEdited').count(),0);
  const moved=await page.evaluate(({moveId,peer})=>{const S=Game.__S,w=JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(S.me.name)));return {row:S.chat.find(m=>m.id===moveId),others:S.chat.filter(m=>m.id!==moveId),thread:S.dm.logs[peer],savedThread:w.checkpoint.state.ordinaryDmHistory[peer],savedRow:w.checkpoint.state.chat.find(m=>m.id===moveId),active:S.dm.activeId,at:S.lastPlayerMessageAt??null,nonces:S.chatAutoReplyNonceByMessageId||{},reward:S.points.lastChatRewardAt||0};},{moveId,peer});
  const moveTerminal={...moveBefore.row,text:'Сообщение удалено',sourceTag:'ordinary_player_text_deleted'};delete moveTerminal.edited;
  assert.deepEqual(moved.row,moveTerminal);assert.deepEqual(moved.savedRow,moveTerminal);assert.deepEqual(moved.others,moveBefore.others);
  assert.equal(moved.active,peer);assert.equal(moved.thread.length,1);assert.deepEqual(moved.savedThread,moved.thread);
  assert.equal(moved.thread[0].text,moveBefore.row.text);assert.equal(moved.thread[0].originallyPublished,true);assert.equal(Object.hasOwn(moved.thread[0],'edited'),false);
  assert.equal(moved.at,moveBefore.at);assert.deepEqual(moved.nonces,moveBefore.nonces);assert.equal(moved.reward,moveBefore.reward);assert.deepEqual(await stats(page),moveStats);
  await showChat(page);await source.locator('.ordinaryOwnTextDeleted').waitFor({state:'visible'});
  assert.equal(await source.locator('.txt').innerText(),'Сообщение удалено');
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await showChat(page);
  await source.locator('.ordinaryOwnTextDeleted').waitFor({state:'visible'});
  assert.deepEqual(await page.evaluate(moveId=>Game.__S.chat.find(m=>m.id===moveId),moveId),moveTerminal);
  await page.evaluate(peer=>Game.UI.openDM(peer),peer);
  await dmRow.waitFor({state:'visible'});assert.equal(await dmRow.count(),1);
  assert.equal(await dmRow.locator('.ordinaryOwnDmOriginallyPublished').innerText(),'Опубликовано ранее');
  assert.deepEqual(await page.evaluate(peer=>Game.__S.dm.logs[peer],peer),moved.thread);
  assert.deepEqual(await stats(page),moveStats);
  console.log(tree+' ORDINARY_OWN_PUBLIC_TO_DM_RELOAD_PASS');
  // Reproduce an unbounded old live feed through the existing ordinary
  // append owner, then exercise the actual new bound public input send.
  await showChat(page);
  const capBefore=await page.evaluate(()=>{
   const S=Game.__S,peer=Object.values(S.players).find(p=>p.role==='crowd'&&p.npc===true);
   if(!peer||S.chat.length>205)throw Error('unexpected ordinary fixture size');
   for(let i=S.chat.length;i<205;i++)Game.UI.pushChat({id:'ordinary-browser-cap-'+i,name:peer.name,speakerId:peer.id,sourceTag:'ambient_npc_chat',text:'Старая проверочная реплика '+i});
   window.__capOldPicker=Game.NPC.pickReactingNpc;Game.NPC.pickReactingNpc=()=>peer;
   return S.chat;
  });
  assert.equal(capBefore.length,205);const capStats=await stats(page);
  await page.locator('#chatInput').fill('Обычная реплика после старого длинного чата.');
  try{await page.locator('#btnSend').tap();}finally{await page.evaluate(()=>{Game.NPC.pickReactingNpc=window.__capOldPicker;delete window.__capOldPicker;});}
  const capped=await page.evaluate(()=>{const S=Game.__S,w=JSON.parse(localStorage.getItem('AsyncScene_ordinary_world_v1:'+encodeURIComponent(S.me.name)));return {rows:S.chat,saved:w.checkpoint.state.chat,status:Game.OrdinaryWorld.captureStatus()};});
  assert.equal(capped.status.kind,'saved');assert.equal(capped.rows.length,200);assert.deepEqual(capped.saved,capped.rows);
  const lastOwn=capped.rows.at(-2),lastReply=capped.rows.at(-1);
  assert.equal(lastOwn.sourceTag,'ordinary_player_text');assert.equal(lastOwn.text,'обычная реплика после старого длинного чата');assert.equal(lastReply.sourceTag,'player_reaction');
  assert.deepEqual(capped.rows,[...capBefore.slice(-198),lastOwn,lastReply]);
  assert.deepEqual(await stats(page),capStats);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await showChat(page);
  const lastBubble=page.locator('#chatLog .bubble[data-msg-id='+JSON.stringify(lastOwn.id)+']');
  await lastBubble.waitFor({state:'visible'});assert.equal(await lastBubble.locator('.txt').innerText(),lastOwn.text);
  assert.deepEqual(await page.evaluate(()=>Game.__S.chat),capped.rows);assert.deepEqual(await stats(page),capStats);
  console.log(tree+' ORDINARY_PUBLIC_FEED_CAP_RELOAD_PASS');
 }finally{await context.close();await new Promise(res=>server.close(res));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
