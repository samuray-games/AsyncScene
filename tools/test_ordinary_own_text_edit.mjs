// Ordinary local world + actual existing composer/edit seams, fictional local profile only.
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {fileURLToPath} from 'node:url';import test from 'node:test';import assert from 'node:assert/strict';
const candidate=fileURLToPath(new URL('../',import.meta.url)),fallback=process.env.POLEMIA_STICKER_BASE||candidate;
const read=(tree,file)=>{const f=path.join(candidate,tree,file);return fs.readFileSync(fs.existsSync(f)?f:path.join(fallback,tree,file),'utf8');};
const name='Fictional sticker player',key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
const copy=v=>JSON.parse(JSON.stringify(v));
function fresh(tree,existing,generatedName=name,earlyRoster=false){
 const store=existing||new Map(),listeners=new Map(),Game={};
 if(generatedName===null)store.delete('AsyncScene_direct_default_nickname_v1');else store.set('AsyncScene_direct_default_nickname_v1',generatedName);
 const context={Game,addEventListener:(n,fn)=>listeners.set(n,fn),location:{origin:'http://127.0.0.1:1234',hostname:'127.0.0.1',pathname:'/AsyncScene/'},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date,Math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};
 context.window=context;vm.createContext(context);
 for(const file of ['util.js','social/social-config.js','ordinary-world.js','ui/ordinary-stickers.js','data.js','state.js','npcs.js','conflict/local-draft-duel.js','conflict/conflict-core.js','conflict/conflict-economy.js','events.js','conflict/tactical-resolver.js','conflict/tactical-lifecycle.js','ui/ordinary-history.js','ordinary-territory.js','conflict/conflict-api.js'])vm.runInContext(read(tree,file),context,{filename:file});
 const S=Game.__S,resume=Game.OrdinaryWorld.resumeAtBoot(name);
 const matching=generatedName===name;
 if(matching){
  assert.ok(['missing','ready'].includes(resume.kind),JSON.stringify(resume));
  assert.equal(Game.OrdinaryWorld.beginSession(name).kind,'saved');
 }else assert.equal(resume.kind,'not-eligible');
 if(resume.kind!=='ready'&&!earlyRoster)Game.__A.seedPlayers();
 S.me.name=name;S.flags.started=true;
 Game.UI={S,requestRenderAll(){},nowHHMM(){return '12:00'}};
 // Exact append implementations, not fake data writers.
 const chat=read(tree,'ui/ui-core.js'),a=chat.indexOf('  function normalizePublic(text)'),b=chat.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 const dm=read(tree,'ui/ui-dm.js'),c=dm.indexOf('  function dmPushLine('),e=dm.indexOf('  UI.dmPushLine = dmPushLine;',c)+'  UI.dmPushLine = dmPushLine;'.length;
 assert.ok(a>=0&&b>a&&c>=0&&e>c);
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>UI.nowHHMM();const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;'+chat.slice(a,b)+'})()',context,{filename:'exact-public-append.js'});
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,refreshDmHeader=()=>{};'+dm.slice(c,e)+'})()',context,{filename:'exact-dm-append.js'});
 // Existing complete loop owner installs its actual player-reaction wrapper.
 vm.runInContext(read(tree,'ui/ui-loops.js'),context,{filename:'ui-loops.js'});
 // Extract the exact ordinary edit and real send-handler from the actual UI
 // module. A single fictional input is the only DOM substitute.
 const source=read(tree,'ui/ui-chat.js'),own=source.indexOf('  const OWN_ORDINARY_TEXT ='),ownEnd=source.indexOf('  let ownEditDialog',own),send=source.indexOf('  UI.sendChat = () => {'),sendEnd=source.indexOf('  };',send)+'  };'.length;
 assert.ok(own>=0&&ownEnd>own&&send>=0&&sendEnd>send);
 // Execute the stock UI render's derived mirror synchronization only when
 // the battle fixture needs it; no new state/account owner or rule.
 const mirrorFrom=chat.indexOf('      if (S.me && S.players && S.players["me"]) {',chat.indexOf('UI.renderAll =')),mirrorTo=chat.indexOf('      const mi =',mirrorFrom);
 assert.ok(mirrorFrom>=0&&mirrorTo>mirrorFrom);
 const syncMirror=()=>vm.runInContext('(function(){const S=Game.__S;'+chat.slice(mirrorFrom,mirrorTo)+'})()',context);
 context.input={value:""};
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,$=()=>input;'+source.slice(own,ownEnd)+';'+source.slice(send,sendEnd)+';window.fixtureOwnText={findEditableOwnText,editOrdinaryOwnText,deleteOrdinaryOwnText,moveOrdinaryOwnTextToDm};})()',context,{filename:'exact-ui-chat-own-edit.js'});
 return {Game,S,store,resume,syncMirror,fixture:context.fixtureOwnText,input:context.input,hide:()=>listeners.get('pagehide')?.({persisted:false})};
}
const stats=({Game,S})=>copy({points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence,ledger:Game.__D.moneyLog,battles:S.battles.length,events:S.events.length,reward:S.points.lastChatRewardAt,total:Game._ConflictEconomy.sumPointsSnapshot().total});
function openOrdinary(f){const {S}=f,peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd');assert.ok(peer);
 // Ordinary existing thread state in the native local fixture, not a real player account.
 S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;return peer;
}

for(const tree of ['docs','AsyncScene/Web'])test(tree+' ordinary composer provenance and edit one native persisted row without resend',()=>{
 const f=fresh(tree),{S,Game,fixture}=f;
 f.input.value='Первая реплика.';Game.UI.sendChat();
 const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');
 assert.ok(row);assert.equal(row.speakerId,'me');assert.equal(row.name,name);assert.equal(row.text,'первая реплика');
 assert.equal(fixture.findEditableOwnText(S,row.id),row);
 const snap=copy(row),prior=stats(f),other=copy(S.chat.filter(m=>m!==row)),at=S.lastPlayerMessageAt,nonces=copy(S.chatAutoReplyNonceByMessageId||{});
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Новая реплика!'),'saved');
 assert.deepEqual(copy(row),{...snap,text:'новая реплика',edited:true});
 assert.deepEqual(stats(f),prior);assert.deepEqual(copy(S.chat.filter(m=>m!==row)),other);
 assert.equal(S.lastPlayerMessageAt,at);assert.deepEqual(copy(S.chatAutoReplyNonceByMessageId||{}),nonces);
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.chat.find(m=>m.id===row.id),copy(row));
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,'первая реплика','другой текст'),'unavailable');
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'   '),'empty');
 const saved=copy(row);assert.equal(f.hide().kind,'saved');
 const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
 assert.deepEqual(copy(restored.S.chat.find(m=>m.id===row.id)),saved);
 assert.equal(restored.fixture.findEditableOwnText(restored.S,row.id).edited,true);
 assert.deepEqual(stats(restored),prior);
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' old/other/special rows and unbound local nickname are never made editable',()=>{
 const f=fresh(tree),{S,Game,fixture}=f,peer=openOrdinary(f);
 Game.UI.pushChat({id:'old-own',name,speakerId:'me',text:'старый текст'});
 Game.UI.pushChat({id:'npc',name:peer.name,speakerId:peer.id,text:'обычный НПС'});
 Game.UI.pushChat({id:'system',name:'Система',system:true,text:'событие'});
 assert.equal(Game.OrdinaryStickers.send('chat',null,'046-0001'),true);
 const sticker=S.chat.find(m=>m.stickerId==='046-0001');
 for(const id of ['old-own','npc','system',sticker.id])assert.equal(fixture.findEditableOwnText(S,id),null);
 f.input.value='Обычный текст';Game.UI.sendChat();
 const valid=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(valid);
 const before=copy(valid);
 for(const [key,value] of [['battleId','battle'],['eventId','event'],['action','battle'],['speakerId',peer.id],['name',peer.name],['trophyId','trophy'],['stickerId','046-0001']]){
  const prev=valid[key],present=Object.hasOwn(valid,key);valid[key]=value;
  assert.equal(fixture.findEditableOwnText(S,valid.id),null);if(present)valid[key]=prev;else delete valid[key];
 }
 S.chat.push(copy(valid));assert.equal(fixture.findEditableOwnText(S,valid.id),null);S.chat.pop();assert.deepEqual(copy(valid),before);
 const local=fresh(tree,undefined,null);local.input.value='Ручное имя';local.Game.UI.sendChat();
 assert.equal(local.S.chat.some(m=>m.sourceTag==='ordinary_player_text'),false);
 assert.equal(local.resume.kind,'not-eligible');
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' failed native checkpoint restores original edit and bytes; retry after real save succeeds',()=>{
 const f=fresh(tree),{Game,S,fixture}=f;
 f.input.value='Первый текст';Game.UI.sendChat();const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');
 assert.ok(row);assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
 const old=copy(row),snapshot=f.store.get(key),raw=f.store.get(key);
 // Native owner reports storage conflict when its previously observed record
 // changed. The fixture changes only its own disposable storage bytes.
 f.store.set(key,raw+' ');
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'новый текст'),'not-saved');
 assert.deepEqual(copy(row),old);assert.equal(f.store.get(key),raw+' ');
 f.store.set(key,snapshot);
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'новый текст'),'saved');
 assert.equal(row.text,'новый текст');assert.equal(row.edited,true);
});


for(const tree of ['docs','AsyncScene/Web'])test(tree+' own public text deletion is same-row terminal tombstone after actual local restore',()=>{
 const f=fresh(tree),{Game,S,fixture}=f;
 f.input.value='Исходная вымышленная реплика';Game.UI.sendChat();
 const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(row);
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Исправленная вымышленная реплика'),'saved');
 const previous=copy(row),i=S.chat.indexOf(row),other=copy(S.chat.filter(m=>m!==row)),before=stats(f),at=S.lastPlayerMessageAt,nonces=copy(S.chatAutoReplyNonceByMessageId||{});
 assert.equal(fixture.deleteOrdinaryOwnText(S,row.id,row.text),'saved');
 const expected={...previous,text:'Сообщение удалено',sourceTag:'ordinary_player_text_deleted'};delete expected.edited;
 assert.deepEqual(copy(row),expected);assert.equal(S.chat.indexOf(row),i);assert.deepEqual(copy(S.chat.filter(m=>m!==row)),other);
 assert.equal(fixture.findEditableOwnText(S,row.id),null);
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Ещё текст'),'unavailable');
 assert.equal(fixture.deleteOrdinaryOwnText(S,row.id,row.text),'unavailable');
 assert.deepEqual(stats(f),before);assert.equal(S.lastPlayerMessageAt,at);assert.deepEqual(copy(S.chatAutoReplyNonceByMessageId||{}),nonces);
 const saved=JSON.parse(f.store.get(key)).checkpoint.state.chat;
 assert.deepEqual(saved[i],expected);assert.equal(saved.filter(m=>m.id===row.id).length,1);
 assert.equal(f.hide().kind,'saved');
 const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
 assert.deepEqual(copy(restored.S.chat[i]),expected);
 assert.equal(restored.fixture.findEditableOwnText(restored.S,row.id),null);
 assert.deepEqual(stats(restored),before);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' deleting only explicit own ordinary row restores original text and flag on failed checkpoint',()=>{
 const f=fresh(tree),{Game,S,fixture}=f,peer=openOrdinary(f);
 Game.UI.pushChat({id:'old-own',name,speakerId:'me',text:'старая строка'});
 Game.UI.pushChat({id:'npc',name:peer.name,speakerId:peer.id,text:'обычный НПС'});
 Game.UI.pushChat({id:'system',name:'Система',system:true,text:'событие'});
 assert.equal(Game.OrdinaryStickers.send('chat',null,'046-0001'),true);
 for(const row of S.chat.slice()){
  assert.equal(fixture.deleteOrdinaryOwnText(S,row.id,row.text),'unavailable');
 }
 f.input.value='Новая вымышленная реплика';Game.UI.sendChat();
 const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(row);
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Исправленная реплика'),'saved');
 const before=copy(row),snapshot=f.store.get(key);
 assert.equal(fixture.deleteOrdinaryOwnText(S,row.id,'устаревший текст'),'unavailable');
 f.store.set(key,snapshot+' ');
 assert.equal(fixture.deleteOrdinaryOwnText(S,row.id,row.text),'not-saved');
 assert.deepEqual(copy(row),before);assert.equal(f.store.get(key),snapshot+' ');
 f.store.set(key,snapshot);
 assert.equal(fixture.deleteOrdinaryOwnText(S,row.id,row.text),'saved');
 assert.equal(row.sourceTag,'ordinary_player_text_deleted');assert.equal(row.text,'Сообщение удалено');
});


for(const tree of ['docs','AsyncScene/Web'])test(tree+' actual own public move into existing or empty ordinary DM saves both once and reopens',()=>{
 for(const existing of [true,false]){
  const f=fresh(tree),{S,Game,fixture}=f;
  f.input.value='Вымышленное публичное сообщение';Game.UI.sendChat();
  const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(row);
  assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Исправленный публичный текст'),'saved');
  const peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd'&&!Object.hasOwn(S.dm.logs,p.id));assert.ok(peer);
  if(existing){
   Game.UI.dmPushLine(peer.id,name,'Старая обычная реплика');
   Game.__A.pushDm(peer.id,peer.name,'Старый обычный ответ',{playerId:peer.id});
  }else assert.equal(Object.hasOwn(S.dm.logs,peer.id),false);
  const prior=copy(row),before=stats(f),previous=copy(S.dm.logs[peer.id]||[]),oldThread=S.dm.logs[peer.id],others=copy(S.chat.filter(m=>m!==row));
  const prevTabs=copy({ids:S.dm.openIds,active:S.dm.activeId,withId:S.dm.withId,open:S.dm.open,unread:S.dm.unread});
  const previousAt=S.lastPlayerMessageAt,nonces=copy(S.chatAutoReplyNonceByMessageId||{});
  const owner=Game.OrdinaryWorld;let captures=0;
  Game.OrdinaryWorld={...owner,captureConfirmed(){
   captures++;
   assert.deepEqual(copy({ids:S.dm.openIds,active:S.dm.activeId,withId:S.dm.withId,open:S.dm.open,unread:S.dm.unread}),prevTabs);
   return owner.captureConfirmed();
  }};
  assert.equal(fixture.moveOrdinaryOwnTextToDm(S,row.id,row.text,peer.id),'saved');assert.equal(captures,1);
  const terminal={...prior,text:'Сообщение удалено',sourceTag:'ordinary_player_text_deleted'};delete terminal.edited;
  assert.deepEqual(copy(row),terminal);assert.deepEqual(copy(S.chat.filter(m=>m!==row)),others);
  assert.equal(S.dm.logs[peer.id].length,previous.length+1);if(existing)assert.equal(S.dm.logs[peer.id],oldThread);
  const moved=S.dm.logs[peer.id].at(-1);
  assert.ok(moved.id.startsWith('ordinary-dm-own:'));assert.equal(moved.text,prior.text);assert.equal(moved.from,name);assert.equal(moved.ownOrdinaryText,true);assert.equal(moved.originallyPublished,true);assert.equal(Object.hasOwn(moved,'edited'),false);
  assert.deepEqual(copy(S.dm.logs[peer.id].slice(0,-1)),previous);
  assert.deepEqual(copy({ids:S.dm.openIds,active:S.dm.activeId,withId:S.dm.withId,open:S.dm.open,unread:S.dm.unread}),prevTabs);
  assert.deepEqual(stats(f),before);assert.equal(S.lastPlayerMessageAt,previousAt);assert.deepEqual(copy(S.chatAutoReplyNonceByMessageId||{}),nonces);
  assert.equal(fixture.moveOrdinaryOwnTextToDm(S,row.id,row.text,peer.id),'unavailable');assert.equal(captures,1);
  const wrapper=JSON.parse(f.store.get(key));assert.deepEqual(wrapper.checkpoint.state.chat.find(m=>m.id===row.id),terminal);
  assert.deepEqual(wrapper.checkpoint.state.ordinaryDmHistory[peer.id],copy(S.dm.logs[peer.id]));
  assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
  assert.deepEqual(copy(restored.S.chat.find(m=>m.id===row.id)),terminal);
  assert.deepEqual(copy(restored.S.dm.logs[peer.id]),[...previous,copy(moved)]);
  assert.deepEqual(stats(restored),before);
 }
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' failed public move restores exact existing array or no-thread and original edited row; full thread refuses with no capture',()=>{
 for(const existing of [true,false]){
  const f=fresh(tree),{S,Game,fixture}=f;
  f.input.value='Публичный текст';Game.UI.sendChat();const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(row);
  assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Изменённый публичный текст'),'saved');
  const peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd'&&!Object.hasOwn(S.dm.logs,p.id));assert.ok(peer);
  if(existing)Game.UI.dmPushLine(peer.id,name,'Соседняя реплика');
  const prior=copy(row),previous=copy(S.dm.logs[peer.id]||[]),oldThread=S.dm.logs[peer.id],oldLogs=S.dm.logs,raw=f.store.get(key);
  const before=stats(f),owner=Game.OrdinaryWorld;let captures=0;
  Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;return owner.captureConfirmed();}};
  f.store.set(key,raw+' ');
  assert.equal(fixture.moveOrdinaryOwnTextToDm(S,row.id,row.text,peer.id),'not-saved');assert.equal(captures,1);
  assert.deepEqual(copy(row),prior);assert.equal(S.dm.logs,oldLogs);assert.equal(f.store.get(key),raw+' ');
  if(existing){assert.equal(S.dm.logs[peer.id],oldThread);assert.deepEqual(copy(oldThread),previous);}
  else assert.equal(Object.hasOwn(S.dm.logs,peer.id),false);
  assert.deepEqual(stats(f),before);
  f.store.set(key,raw);
  for(let i=0;i<120-previous.length;i++)Game.UI.dmPushLine(peer.id,name,'Старая реплика '+i);
  const full=S.dm.logs[peer.id],fullCopy=copy(full);
  assert.equal(fixture.moveOrdinaryOwnTextToDm(S,row.id,row.text,peer.id),'full');
  assert.equal(captures,1);assert.equal(S.dm.logs[peer.id],full);assert.deepEqual(copy(full),fullCopy);assert.deepEqual(copy(row),prior);
  assert.equal(f.store.get(key),raw);
 }
});


for(const tree of ['docs','AsyncScene/Web'])test(tree+' actual bound public composer saves own text and synchronous NPC reply once, native reopen',()=>{
 const f=fresh(tree),{Game,S,fixture}=f,peer=openOrdinary(f);
 // Existing core precomputes a reply and the loop emits one actual reaction.
 // Preserve that native behavior; count both generator calls, not two rows.
 const oldPicker=Game.NPC.pickReactingNpc,oldGenerate=Game.NPC.generateReactionToMe;
 Game.NPC.pickReactingNpc=()=>peer;
 let reactions=0;Game.NPC.generateReactionToMe=(...args)=>{reactions++;return oldGenerate(...args);};
 const owner=Game.OrdinaryWorld;let captures=0,observed=null;
 Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;observed={chat:copy(S.chat),reward:S.points.lastChatRewardAt};return owner.captureConfirmed();}};
 const baseline=stats(f),initial=S.chat.length;
 try{
  f.input.value='Обычная вымышленная реплика';Game.UI.sendChat();
  assert.equal(reactions,2);assert.equal(captures,1);assert.equal(owner.captureStatus().kind,'saved');
  assert.equal(S.chat.length,initial+2);
  const row=S.chat[initial],reaction=S.chat[initial+1];
  assert.equal(row.sourceTag,'ordinary_player_text');assert.equal(row.speakerId,'me');assert.equal(row.text,'обычная вымышленная реплика');
  assert.equal(reaction.sourceTag,'player_reaction');assert.equal(reaction.speakerId,peer.id);
  const checkpoint=JSON.parse(f.store.get(key)).checkpoint.state;
  assert.deepEqual(checkpoint.chat,observed.chat);assert.deepEqual(checkpoint.chat,copy(S.chat));
  assert.equal(checkpoint.points.lastChatRewardAt,S.points.lastChatRewardAt);assert.equal(observed.reward,S.points.lastChatRewardAt);
  const {reward:unused,...after}=stats(f),{reward:oldReward,...before}=baseline;assert.deepEqual(after,before);
  const saved=copy(S.chat);assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);
  assert.equal(restored.resume.kind,'ready');assert.deepEqual(copy(restored.S.chat),saved);
  assert.deepEqual(stats(restored),stats(f));assert.equal(fixture.findEditableOwnText(S,row.id),row);
 }finally{Game.NPC.pickReactingNpc=oldPicker;Game.NPC.generateReactionToMe=oldGenerate;}
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' public autosave leaves pending/conflict prior save and actual local send intact, no old/unbound autosave',()=>{
 for(const pending of [true,false]){
  const f=fresh(tree),{Game,S}=f,peer=openOrdinary(f);
  assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
  const raw=f.store.get(key),owner=Game.OrdinaryWorld;let captures=0;
  Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;return owner.captureConfirmed();}};
  // Generic old append has no new composer provenance or autosave.
  Game.UI.pushChat({id:'old-public',name,speakerId:'me',text:'Старая реплика'});
  assert.equal(captures,0);
  assert.equal(S.chat.find(m=>m.id==='old-public').sourceTag,null);
  if(pending){Game.__A.markNpcJailed(peer.id,60_000,'crowd');assert.equal(Game.__A.isNpcJailed(peer.id),true);}
  else f.store.set(key,raw+' ');
  const expectedRaw=f.store.get(key);
  f.input.value='Обычная локальная реплика';Game.UI.sendChat();
  assert.equal(captures,1);assert.equal(owner.captureStatus().kind,pending?'pending':'conflict');
  assert.equal(f.store.get(key),expectedRaw);assert.ok(S.chat.some(m=>m.sourceTag==='ordinary_player_text'&&m.text==='обычная локальная реплика'));
  assert.equal(S.chat.find(m=>m.id==='old-public').sourceTag,null);
 }
 const unbound=fresh(tree,undefined,null),owner=unbound.Game.OrdinaryWorld;let attempts=0;
 unbound.Game.OrdinaryWorld={...owner,captureConfirmed(){attempts++;return owner.captureConfirmed();}};
 const oldStore=[...unbound.store];unbound.input.value='Ручное имя';unbound.Game.UI.sendChat();
 assert.equal(attempts,0);assert.equal(unbound.S.chat.some(m=>m.sourceTag==='ordinary_player_text'),false);assert.deepEqual([...unbound.store],oldStore);
});


for(const tree of ['docs','AsyncScene/Web'])test(tree+' actual public composer saves newest native 200 at 199, 200, and overbound live feed',()=>{
 for(const count of [199,200,205]){
  const f=fresh(tree),{Game,S}=f,peer=openOrdinary(f);
  // All fixture rows use the real ordinary append owner. Deliberately
  // reproduce the formerly unbounded UI feed, not a malformed disk record.
  for(let i=0;i<count;i++)Game.UI.pushChat({id:'ordinary-fixture-feed-'+i,name:peer.name,speakerId:peer.id,sourceTag:'ambient_npc_chat',text:'Предыдущая реплика '+i});
  assert.equal(S.chat.length,count);
  const existing=copy(S.chat),owner=Game.OrdinaryWorld;let captures=0;
  Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;return owner.captureConfirmed();}};
  Game.NPC.pickReactingNpc=()=>peer;
  f.input.value='Новая обычная реплика';Game.UI.sendChat();
  assert.equal(captures,1);assert.equal(owner.captureStatus().kind,'saved');assert.equal(S.chat.length,200);
  const own=S.chat.at(-2),reply=S.chat.at(-1);assert.equal(own.sourceTag,'ordinary_player_text');assert.equal(reply.sourceTag,'player_reaction');assert.equal(own.text,'новая обычная реплика');
  assert.deepEqual(copy(S.chat),[...existing.slice(-198),copy(own),copy(reply)]);
  assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.chat,copy(S.chat));
  assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
  assert.deepEqual(copy(restored.S.chat),copy(S.chat));
 }
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' completed ordinary battle anchor ages out while native result and existing archive remain; active anchor is not removed',()=>{
 for(const pending of [false,true]){
  const f=fresh(tree,undefined,name,true),{Game,S}=f,peer=openOrdinary(f);
  Game.Stage7FirstExperience={isPending:()=>false};Game.Stage715Demo={isActive:()=>false};
  peer.influence=S.me.influence;
  Game.UI.pushChat({id:'ordinary-battle-anchor',name:peer.name,speakerId:peer.id,text:'Реплика для спора',sourceTag:'ambient_npc_chat'});
  const original=Game.Data.pick,q=[0,1];Game.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():original(arr);
  const started=Game.Conflict.startWith(peer.id,{inlineDraftExchange:true});Game.Data.pick=original;assert.equal(started.ok,true,JSON.stringify(started));
  const b=started.battle;b.localChatAnchor={messageId:'ordinary-battle-anchor',targetId:peer.id};
  if(!pending){
   const committed=Game.Conflict.commitLocalDraftExchange(b.id,0,0);assert.equal(committed.ok,true,JSON.stringify({committed,status:b.status,mode:b.localDraftMode,fromThem:b.fromThem}));
   assert.ok(b.finished&&b.resolved);assert.equal(b.result,'win');f.syncMirror();
   const history=Game.OrdinaryHistory.forState(S).read();assert.equal(history.kind,'history');assert.ok(history.rows.some(row=>row.id===b.id));
  }
  const archiveKey='AsyncScene_ordinary_npc_history_v1:'+encodeURIComponent(name);
  const archive=f.store.get(archiveKey),battle=copy(b),initial=S.chat.length;
  for(let i=initial;i<200;i++)Game.UI.pushChat({id:'ordinary-cap-after-battle-'+i,name:peer.name,speakerId:peer.id,sourceTag:'ambient_npc_chat',text:'Старая реплика '+i});
  assert.equal(S.chat.length,200);const priorRaw=f.store.get(key);
  Game.NPC.pickReactingNpc=()=>peer;f.input.value='Новая обычная реплика';Game.UI.sendChat();
  assert.equal(f.store.get(archiveKey),archive);assert.deepEqual(copy(b),battle);
  if(pending){
   assert.ok(S.chat.some(m=>m.id==='ordinary-battle-anchor'));assert.ok(S.chat.length>200);assert.equal(f.store.get(key),priorRaw);
  }else{
   assert.equal(S.chat.length,200);assert.equal(S.chat.some(m=>m.id==='ordinary-battle-anchor'),false);
   assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved',JSON.stringify(Game.OrdinaryWorld.captureStatus()));
   assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.battles.find(x=>x.id===b.id),battle);
   assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
   assert.deepEqual(copy(restored.S.battles.find(x=>x.id===b.id)),battle);
   assert.ok(restored.Game.OrdinaryHistory.forState(restored.S).read().rows.some(row=>row.id===b.id));
   assert.equal(restored.store.get(archiveKey),archive);
  }
 }
});
