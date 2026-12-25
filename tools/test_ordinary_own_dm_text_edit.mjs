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
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,refreshDmHeader=()=>{},requestAll=()=>{},withId=null;'+dm.slice(c,e)+dm.slice(own,ownEnd)+dm.slice(send,sendEnd)+';window.fixtureOwnDm={findEditableOwnDmText,editOrdinaryOwnDmText};})()',context,{filename:'exact-dm-composer.js'});
 // Existing complete loop owner installs its actual player-reaction wrapper.
 vm.runInContext(read(tree,'ui/ui-loops.js'),context,{filename:'ui-loops.js'});
 return {Game,S,store,resume,fixture:context.fixtureOwnDm,input:context.dmInput,send:()=>context.dmSend.onclick(),hide:()=>listeners.get('pagehide')?.({persisted:false})};
}
const stats=({Game,S})=>copy({points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence,ledger:Game.__D.moneyLog,battles:S.battles.length,events:S.events.length,reward:S.points.lastChatRewardAt,total:Game._ConflictEconomy.sumPointsSnapshot().total});
function openOrdinary(f){const {S}=f,peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd');assert.ok(peer);
 // Ordinary existing thread state in the native local fixture, not a real player account.
 S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;return peer;
}

for(const tree of ['docs','AsyncScene/Web'])test(tree+' first edit in previously plain-only ordinary DM retains adjacent rows and native reopen',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S,fixture}=f;
 // Existing permitted native outgoing/incoming rows predate composer provenance.
 Game.UI.dmPushLine(peer.id,name,'старая обычная реплика');
 Game.__A.pushDm(peer.id,peer.name,'старый обычный ответ',{playerId:peer.id});
 f.input.value='  Первая новая реплика!  ';f.send();
 const rows=S.dm.logs[peer.id],row=rows.find(m=>m.ownOrdinaryText===true);assert.ok(row);
 assert.equal(row.from,name);assert.equal(row.text,'Первая новая реплика!');assert.ok(row.id);
 assert.equal(fixture.findEditableOwnDmText(S,peer.id,row.id),row);
 assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
 assert.equal(Object.hasOwn(JSON.parse(f.store.get(key)).checkpoint.state,'ordinaryDmHistory'),false);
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
