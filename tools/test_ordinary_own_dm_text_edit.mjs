// Ordinary local world + exact ordinary DM composer/edit seams, fictional local profile only.
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {fileURLToPath} from 'node:url';import test from 'node:test';import assert from 'node:assert/strict';
const candidate=fileURLToPath(new URL('../',import.meta.url)),fallback=process.env.POLEMIA_STICKER_BASE||candidate;
const read=(tree,file)=>{const f=path.join(candidate,tree,file);return fs.readFileSync(fs.existsSync(f)?f:path.join(fallback,tree,file),'utf8');};
const name='Fictional sticker player',key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
const copy=v=>JSON.parse(JSON.stringify(v));
function fresh(tree,existing,generatedName=name){
 const store=existing||new Map(),listeners=new Map(),Game={};
 if(generatedName===null)store.delete('AsyncScene_direct_default_nickname_v1');else store.set('AsyncScene_direct_default_nickname_v1',generatedName);
 const context={Game,addEventListener:(n,fn)=>listeners.set(n,fn),location:{origin:'http://127.0.0.1:1234',hostname:'127.0.0.1',pathname:'/AsyncScene/'},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date,Math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};
 context.window=context;vm.createContext(context);
 for(const file of ['util.js','social/social-config.js','ordinary-world.js','ui/ordinary-stickers.js','data.js','state.js','npcs.js','conflict/local-draft-duel.js','conflict/conflict-core.js','conflict/conflict-economy.js','events.js','conflict/tactical-resolver.js','conflict/tactical-lifecycle.js','ui/ordinary-history.js','ordinary-territory.js'])vm.runInContext(read(tree,file),context,{filename:file});
 const S=Game.__S,resume=Game.OrdinaryWorld.resumeAtBoot(name);
 const matching=generatedName===name;
 if(matching){
  assert.ok(['missing','ready'].includes(resume.kind),JSON.stringify(resume));
  assert.equal(Game.OrdinaryWorld.beginSession(name).kind,'saved');
 }else assert.equal(resume.kind,'not-eligible');
 if(resume.kind!=='ready')Game.__A.seedPlayers();
 S.me.name=name;S.flags.started=true;
 Game.UI={S,requestRenderAll(){},renderDM(){},nowHHMM(){return '12:00'}};
 // Exact append implementations, not fake data writers.
 const chat=read(tree,'ui/ui-core.js'),a=chat.indexOf('  function pushChat({ name, text'),b=chat.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 const dm=read(tree,'ui/ui-dm.js'),c=dm.indexOf('  function dmPushLine('),e=dm.indexOf('  UI.dmPushLine = dmPushLine;',c)+'  UI.dmPushLine = dmPushLine;'.length;
 const own=dm.indexOf('  function boundOrdinaryDmTextOwner('),ownEnd=dm.indexOf('  let ordinaryDmEditDialog',own),send=dm.lastIndexOf('      dmSend.onclick = () => {'),sendEnd=dm.indexOf('      };\n      dmInput.addEventListener',send)+'      };'.length;
 assert.ok(own>=0&&ownEnd>own&&send>=0&&sendEnd>send);
 context.dmInput={value:""};context.dmSend={};

 assert.ok(a>=0&&b>a&&c>=0&&e>c);
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>UI.nowHHMM();const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+chat.slice(a,b)+'})()',context,{filename:'exact-public-append.js'});
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,refreshDmHeader=()=>{},requestAll=()=>{},withId=null;'+dm.slice(c,e)+dm.slice(own,ownEnd)+dm.slice(send,sendEnd)+';window.fixtureOwnDm={findEditableOwnDmText,editOrdinaryOwnDmText,deleteOrdinaryOwnDmText};})()',context,{filename:'exact-dm-composer.js'});
 // Existing complete loop owner installs its actual player-reaction wrapper.
 vm.runInContext(read(tree,'ui/ui-loops.js'),context,{filename:'ui-loops.js'});
 // Existing public provenance/move owner, for a genuine moved-row delete fixture.
 const publicSource=read(tree,'ui/ui-chat.js'),pub=publicSource.indexOf('  const OWN_ORDINARY_TEXT ='),pubEnd=publicSource.indexOf('  let ownEditDialog',pub),pubSend=publicSource.indexOf('  UI.sendChat = () => {'),pubSendEnd=publicSource.indexOf('  };',pubSend)+'  };'.length;
 assert.ok(pub>=0&&pubEnd>pub&&pubSend>=0&&pubSendEnd>pubSend);
 context.chatInput={value:""};
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,$=()=>chatInput;'+publicSource.slice(pub,pubEnd)+publicSource.slice(pubSend,pubSendEnd)+';window.fixtureMove=moveOrdinaryOwnTextToDm;})()',context,{filename:'exact-public-move.js'});
 return {Game,S,store,resume,fixture:context.fixtureOwnDm,move:context.fixtureMove,chatInput:context.chatInput,input:context.dmInput,send:()=>context.dmSend.onclick(),hide:()=>listeners.get('pagehide')?.({persisted:false})};
}
const stats=({Game,S})=>copy({points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence,ledger:Game.__D.moneyLog,battles:S.battles.length,events:S.events.length,reward:S.points.lastChatRewardAt,total:Game._ConflictEconomy.sumPointsSnapshot().total});
function openOrdinary(f){const {S}=f,peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd');assert.ok(peer);
 // Ordinary existing thread state in the native local fixture, not a real player account.
 S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;return peer;
}

for(const tree of ['docs','AsyncScene/Web'])test(tree+' edit in automatically saved ordinary DM retains adjacent rows and native reopen',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S,fixture}=f;
 // Existing permitted native outgoing/incoming rows predate composer provenance.
 Game.UI.dmPushLine(peer.id,name,'старая обычная реплика');
 Game.__A.pushDm(peer.id,peer.name,'старый обычный ответ',{playerId:peer.id});
 f.input.value='  Первая новая реплика!  ';f.send();
 const rows=S.dm.logs[peer.id],row=rows.find(m=>m.ownOrdinaryText===true);assert.ok(row);
 assert.equal(row.from,name);assert.equal(row.text,'Первая новая реплика!');assert.ok(row.id);
 assert.equal(fixture.findEditableOwnDmText(S,peer.id,row.id),row);
 assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory[peer.id],copy(rows));
 const before=stats(f),previous=copy(rows),at=S.lastPlayerMessageAt,oldRewards=S.points.lastChatRewardAt;
 const i=rows.indexOf(row);
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'  Исправленная реплика.  '),'saved');
 const changed=copy(rows);assert.deepEqual(changed,previous.map((r,j)=>j===i?{...r,text:'Исправленная реплика.',edited:true}:r));
 assert.deepEqual(stats(f),before);assert.equal(S.lastPlayerMessageAt,at);assert.equal(S.points.lastChatRewardAt,oldRewards);
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory,{[peer.id]:changed});
 assert.equal(f.hide().kind,'saved');
 const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
 assert.deepEqual(copy(restored.S.dm.logs[peer.id]),changed);assert.equal(restored.S.dm.open,false);
 restored.S.dm.open=true;restored.S.dm.activeId=peer.id;restored.S.dm.withId=peer.id;
 assert.equal(restored.fixture.findEditableOwnDmText(restored.S,peer.id,row.id).edited,true);
 assert.deepEqual(stats(restored),before);
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' ordinary DM edit only explicit composer rows and preserves sticker projection',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S,fixture}=f;
 Game.UI.dmPushLine(peer.id,name,'обычная старая реплика');
 Game.__A.pushDm(peer.id,peer.name,'обычный ответ',{playerId:peer.id});
 assert.equal(Game.OrdinaryStickers.send('dm',peer.id,'046-0001'),true);
 f.input.value='Новая обычная реплика';f.send();
 const rows=S.dm.logs[peer.id],row=rows.find(m=>m.ownOrdinaryText===true);
 assert.ok(row);for(const other of rows.filter(m=>m!==row))assert.equal(fixture.findEditableOwnDmText(S,peer.id,other.id),null);
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,'не тот текст','Изменение'),'unavailable');
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'  '),'empty');
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'Изменение'),'saved');
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory[peer.id],copy(rows));
 const legacy=fresh(tree,undefined,null),legacyPeer=openOrdinary(legacy);legacy.input.value='Ручное имя';legacy.send();
 assert.equal(legacy.S.dm.logs[legacyPeer.id].some(m=>m.ownOrdinaryText===true),false);
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' ordinary DM native checkpoint conflict reverts edit and retains rows; retry persists once',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S,fixture}=f;
 f.input.value='Первая реплика';f.send();const rows=S.dm.logs[peer.id],row=rows.find(m=>m.ownOrdinaryText===true);
 assert.ok(row);assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
 const before=copy(rows),snapshot=f.store.get(key);
 f.store.set(key,snapshot+' ');
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'Исправление'),'not-saved');
 assert.deepEqual(copy(rows),before);assert.equal(f.store.get(key),snapshot+' ');
 f.store.set(key,snapshot);
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'Исправление'),'saved');
 assert.equal(row.edited,true);assert.equal(row.text,'Исправление');
 assert.equal(rows.length,before.length);
});


for(const tree of ['docs','AsyncScene/Web'])test(tree+' automatically saved plain DM delete saves same row and all neighbors, actual reopen not editable',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S,fixture}=f;
 Game.UI.dmPushLine(peer.id,name,'Старая обычная реплика');
 Game.__A.pushDm(peer.id,peer.name,'Старый обычный ответ',{playerId:peer.id});
 f.input.value='Новая личная реплика';f.send();
 const rows=S.dm.logs[peer.id],row=rows.find(m=>m.ownOrdinaryText===true),i=rows.indexOf(row);assert.ok(row);
 assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory[peer.id],copy(rows));
 const previous=copy(rows),before=stats(f),oldAt=S.lastPlayerMessageAt,reward=S.points.lastChatRewardAt;
 assert.equal(fixture.deleteOrdinaryOwnDmText(S,peer.id,row.id,row.text),'saved');
 const expected={...previous[i],text:'Сообщение удалено',deleted:true};
 assert.equal(S.dm.logs[peer.id],rows);assert.equal(rows.indexOf(row),i);
 assert.deepEqual(copy(rows),previous.map((line,j)=>j===i?expected:line));
 assert.equal(fixture.findEditableOwnDmText(S,peer.id,row.id),null);
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'другой текст'),'unavailable');
 assert.equal(fixture.deleteOrdinaryOwnDmText(S,peer.id,row.id,row.text),'unavailable');
 assert.equal(Game.OrdinaryStickers.validOwnDmText({...row,text:'не tombstone'},name),false);
 assert.equal(Game.OrdinaryStickers.validOwnDmText({...row,edited:true},name),false);
 assert.deepEqual(stats(f),before);assert.equal(S.lastPlayerMessageAt,oldAt);assert.equal(S.points.lastChatRewardAt,reward);
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory[peer.id],copy(rows));
 assert.equal(f.hide().kind,'saved');
 const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');assert.deepEqual(copy(restored.S.dm.logs[peer.id]),copy(rows));assert.deepEqual(stats(restored),before);
 restored.S.dm.open=true;restored.S.dm.activeId=peer.id;restored.S.dm.withId=peer.id;
 assert.equal(restored.fixture.findEditableOwnDmText(restored.S,peer.id,row.id),null);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' genuine public-moved DM delete retains origin only and failed save restores exact edited row',()=>{
 const f=fresh(tree),{Game,S,fixture}=f;
 f.chatInput.value='Вымышленный публичный текст';Game.UI.sendChat();
 const publicRow=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(publicRow);
 const peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd'&&!Object.hasOwn(S.dm.logs,p.id));assert.ok(peer);
 assert.equal(f.move(S,publicRow.id,publicRow.text,peer.id),'saved');
 S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;
 const row=S.dm.logs[peer.id][0];assert.equal(row.originallyPublished,true);
 assert.equal(fixture.editOrdinaryOwnDmText(S,peer.id,row.id,row.text,'Исправленный текст'),'saved');
 const original=copy(row),raw=f.store.get(key),publicTombstone=copy(publicRow),before=stats(f);
 f.store.set(key,raw+' ');
 assert.equal(fixture.deleteOrdinaryOwnDmText(S,peer.id,row.id,row.text),'not-saved');
 assert.deepEqual(copy(row),original);assert.equal(f.store.get(key),raw+' ');
 f.store.set(key,raw);
 assert.equal(fixture.deleteOrdinaryOwnDmText(S,peer.id,row.id,row.text),'saved');
 const expected={...original,text:'Сообщение удалено',deleted:true};delete expected.edited;
 assert.deepEqual(copy(row),expected);assert.equal(row.originallyPublished,true);
 assert.deepEqual(copy(publicRow),publicTombstone);
 assert.deepEqual(stats(f),before);
 assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
 assert.deepEqual(copy(restored.S.dm.logs[peer.id]),[expected]);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' DM delete refuses a thread outside history bound without loss of adjacent rows',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S,fixture}=f;
 for(let i=0;i<121;i++)Game.UI.dmPushLine(peer.id,name,'Предыдущая реплика '+i);
 f.input.value='Новая собственная реплика';f.send();
 const thread=S.dm.logs[peer.id],row=thread.find(m=>m.ownOrdinaryText===true),before=copy(thread),raw=f.store.get(key);assert.ok(row);
 assert.equal(fixture.deleteOrdinaryOwnDmText(S,peer.id,row.id,row.text),'unsupported-thread');
 assert.equal(S.dm.logs[peer.id],thread);assert.deepEqual(copy(thread),before);assert.equal(f.store.get(key),raw);
});


for(const tree of ['docs','AsyncScene/Web'])test(tree+' actual ordinary DM composer saves own row and native reply together once, no old-only thread retro-save',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S}=f;
 const other=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd'&&p.id!==peer.id);assert.ok(other);
 Game.UI.dmPushLine(other.id,name,'Старая личная реплика');
 Game.__A.pushDm(other.id,other.name,'Старый ответ',{playerId:other.id});
 assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
 assert.equal(Object.hasOwn(JSON.parse(f.store.get(key)).checkpoint.state,'ordinaryDmHistory'),false);
 const prior=stats(f),owner=Game.OrdinaryWorld;let captures=0,observed=null;
 Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;observed=copy(S.dm.logs[peer.id]);return owner.captureConfirmed();}};
 f.input.value='Новая личная реплика';f.send();
 assert.equal(captures,1);assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
 const rows=copy(S.dm.logs[peer.id]);assert.equal(rows.length,2);
 assert.equal(rows[0].ownOrdinaryText,true);assert.equal(rows[0].from,name);assert.equal(rows[0].text,'Новая личная реплика');
 assert.equal(rows[1].from,peer.name);assert.equal(typeof rows[1].text,'string');assert.ok(rows[1].text);assert.equal(Object.hasOwn(rows[1],'ownOrdinaryText'),false);
 assert.deepEqual(observed,rows);
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory,{[peer.id]:rows});
 assert.deepEqual(stats(f),prior);
 assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
 assert.deepEqual(copy(restored.S.dm.logs[peer.id]),rows);assert.equal(Object.hasOwn(restored.S.dm.logs,other.id),false);
 assert.deepEqual(stats(restored),prior);
 const local=fresh(tree,undefined,null),localPeer=openOrdinary(local),localOwner=local.Game.OrdinaryWorld;let localCaptures=0;
 local.Game.OrdinaryWorld={...localOwner,captureConfirmed(){localCaptures++;return localOwner.captureConfirmed();}};
 const oldStore=[...local.store];local.input.value='Ручное имя';local.send();
 assert.equal(localCaptures,0);assert.equal(local.S.dm.logs[localPeer.id].some(m=>m.ownOrdinaryText===true),false);assert.deepEqual([...local.store],oldStore);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' plain DM autosave retains exact visible last120 after native send and restore',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S}=f;
 for(let i=0;i<125;i++)Game.UI.dmPushLine(peer.id,name,'Предыдущая реплика '+i);
 f.input.value='Новый обычный текст';f.send();assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
 const thread=S.dm.logs[peer.id],tail=copy(thread.slice(-120));assert.ok(thread.length>120);assert.equal(tail.length,120);assert.ok(tail.some(row=>row.ownOrdinaryText===true));
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory[peer.id],tail);
 assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);
 assert.equal(restored.resume.kind,'ready');assert.deepEqual(copy(restored.S.dm.logs[peer.id]),tail);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' failed or ordinary jailed pending autosave keeps actual local line and previous bytes, one attempt no retry',()=>{
 for(const jailed of [false,true]){
  const f=fresh(tree),peer=openOrdinary(f),{Game,S}=f;
  assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
  const raw=f.store.get(key),owner=Game.OrdinaryWorld;let captures=0;
  Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;return owner.captureConfirmed();}};
  if(jailed){Game.__A.markNpcJailed(peer.id,60_000,'crowd');assert.equal(Game.__A.isNpcJailed(peer.id),true);}
  else f.store.set(key,raw+' ');
  const expectedRaw=f.store.get(key),before=stats(f);
  f.input.value='Обычная личная реплика';f.send();
  assert.equal(captures,1);assert.equal(owner.captureStatus().kind,jailed?'pending':'conflict');
  const rows=S.dm.logs[peer.id];assert.equal(rows[0].ownOrdinaryText,true);assert.equal(rows[0].text,'Обычная личная реплика');
  assert.equal(rows.length,jailed?1:2);
  assert.equal(f.store.get(key),expectedRaw);assert.deepEqual(stats(f),before);
 }
});
