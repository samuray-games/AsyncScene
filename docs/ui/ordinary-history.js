// Local ordinary NPC historical presentation. No active battles or account economy.
(function(root){
"use strict";
// The minimal ordinary NPC history projection: presentation only.
// Its caller supplies the existing ordinary profile's storage, not a game writer.
function createOrdinaryHistory(storage,key){
 if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function'||typeof key!=='string'||!key)throw Error('ordinary history storage unavailable');
 const validText=(v,max=1200)=>typeof v==='string'&&v.length<=max;
 const validRow=r=>r&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=128&&validText(r.npcName,128)&&['win','lose','draw'].includes(r.result)&&Array.isArray(r.lines)&&r.lines.length===4&&r.lines.every(v=>Array.isArray(v)&&v.length===3&&['me','npc'].includes(v[0])&&['Атака','Защита','Ответ'].includes(v[1])&&validText(v[2]));
 const validNpcRow=r=>r&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=128&&validText(r.aName,128)&&validText(r.bName,128)&&['A_WIN','B_WIN','DRAW'].includes(r.result)&&Array.isArray(r.lines)&&r.lines.length===4&&r.lines.every((v,i)=>Array.isArray(v)&&v.length===3&&v[0]===['a','b','b','a'][i]&&v[1]===['Атака','Защита','Ответ','Защита'][i]&&validText(v[2]));
 const read=()=>{
  try{
   const raw=storage.getItem(key);
   if(raw==null)return {kind:'missing',rows:[]};
   const value=JSON.parse(raw);
   if(![1,2].includes(value?.version)||!Array.isArray(value.rows)||value.rows.length>50||value.rows.some(r=>!validRow(r))||new Set(value.rows.map(r=>r.id)).size!==value.rows.length)return {kind:'unavailable',rows:[]};
   if((value.version===2&&!Object.hasOwn(value,'npcRows'))||(Object.hasOwn(value,'npcRows')&&(!Array.isArray(value.npcRows)||value.npcRows.length>50||value.npcRows.some(r=>!validNpcRow(r))||new Set(value.npcRows.map(r=>r.id)).size!==value.npcRows.length)))return {kind:'unavailable',rows:[]};
   return {kind:'history',rows:value.rows,...(value.npcRows?{npcRows:value.npcRows}:{})};
  }catch(_){return {kind:'unavailable',rows:[]};}
 };
 function capture(cardHistory,lookupNpcName){
  if(cardHistory?.kind!=='ordinary-card-history'||!Array.isArray(cardHistory.cards)||typeof lookupNpcName!=='function')return {kind:'unchanged'};
  const before=read();
  if(before.kind==='unavailable')return {kind:'unavailable'};
  const saved=new Map(before.rows.map(r=>[r.id,r]));
  let changed=false;
  for(const card of [...cardHistory.cards].reverse()){
   if(!card.finished||!card.resolved)continue;
   const name=lookupNpcName(card.opponentId),turn=card.localDraftExchange;
   if(!turn||(turn.authoredText===true&&card.ordinaryCrowdFinal!==true)||(turn.verdict!==card.result&&!(card.ordinaryCrowdFinal===true&&(turn.verdict==="draw"||turn.authoredText===true))))continue;
   const r={id:card.id,npcName:name,result:card.result,lines:turn.sequence?.map(v=>v.slice())};
   if(!validRow(r))continue;
   if(saved.has(r.id)){if(JSON.stringify(saved.get(r.id))!==JSON.stringify(r))return {kind:'conflict'};continue;}
   saved.set(r.id,r);changed=true;
  }
  if(!changed)return {kind:'unchanged'};
  const rows=[...saved.values()].slice(-50);
  try{storage.setItem(key,JSON.stringify({version:before.npcRows?2:1,rows,...(before.npcRows?{npcRows:before.npcRows}:{})}));return {kind:'saved-history'};}catch(_){return {kind:'unavailable'};}
 }
 function captureNpcRound(owner,state){
  const final=owner?.canonicalLocalTerminal,round=owner?.canonicalFinalState,receipt=owner?.canonicalNpcDecisiveEffectsReceipt,publication=owner?.canonicalNpcChatReceipt;
  if(owner?.canonicalNpcRound!==true||owner.canonicalNpcStage!=='complete'||!state?.events?.includes(owner)||round?.battleId!==owner.id||final?.eventId!==owner.id+':final'||receipt?.eventId!==final.eventId||receipt.status!=='applied'||publication?.status!=='published'||publication.eventId!==owner.id||receipt.recognizedOutcome!==final.recognizedOutcome||round.mechanicalOutcome!==final.mechanicalOutcome)return {kind:'unchanged'};
  const aid=round.participants?.A?.id,bid=round.participants?.B?.id,a=state.players?.[aid],b=state.players?.[bid];
  if(!a||!b||aid===bid||owner.aId!==aid||owner.bId!==bid||a.npc!==true||b.npc!==true||a.role!=='crowd'||b.role!=='crowd')return {kind:'unchanged'};
  const src=owner.canonicalRoundLines,expected=[aid,bid,bid,aid],kinds=['attack','defense','attack','defense'];
  if(!Array.isArray(src)||src.length!==4||src.some((v,i)=>v?.actorId!==expected[i]||v?.kind!==kinds[i]||!validText(v.text)))return {kind:'unchanged'};
  const row={id:owner.id,aName:a.name,bName:b.name,result:final.recognizedOutcome,lines:src.map((v,i)=>[['a','b','b','a'][i],['Атака','Защита','Ответ','Защита'][i],v.text])};
  if(!validNpcRow(row))return {kind:'unchanged'};
  const before=read();if(before.kind==='unavailable')return {kind:'unavailable'};
  const saved=new Map((before.npcRows||[]).map(r=>[r.id,r]));
  if(saved.has(row.id))return {kind:JSON.stringify(saved.get(row.id))===JSON.stringify(row)?'unchanged':'conflict'};
  saved.set(row.id,row);const npcRows=[...saved.values()].slice(-50);
  try{storage.setItem(key,JSON.stringify({version:2,rows:before.rows,npcRows}));return {kind:'saved-history'};}catch(_){return {kind:'unavailable'};}
 }
 return Object.freeze({read,capture,captureNpcRound});
}
function renderArchivedOrdinaryCard(document,row){
 const card=document.createElement('details');card.className='inlineNpcChatDuel localDraftCard';card.dataset.archivedOrdinaryDuel=row.id;
 const heading=document.createElement('summary');
 const title=row.result==='win'?'Победа':row.result==='lose'?'Поражение':'Ничья';
 heading.textContent='Прошлый спор с '+row.npcName+': '+title;card.appendChild(heading);
 const note=document.createElement('p');note.textContent='История боя. Начисления и состояние мира здесь не восстанавливаются.';card.appendChild(note);
 for(const [side,role,phrase] of row.lines){const line=document.createElement('p');line.textContent=(side==='me'?'Я':row.npcName)+' · '+role+': '+phrase;card.appendChild(line);}
 return card;
}

function renderArchivedNpcRound(document,row){
 const card=document.createElement('details');card.className='inlineNpcChatDuel localDraftCard';card.dataset.archivedOrdinaryDuel=row.id;
 const heading=document.createElement('summary');
 const title=row.result==='DRAW'?'Ничья':'Победил: '+(row.result==='A_WIN'?row.aName:row.bName);
 heading.textContent='Прошлый спор: '+row.aName+' и '+row.bName+'. '+title;card.appendChild(heading);
 const note=document.createElement('p');note.textContent='История боя. Начисления и состояние мира здесь не восстанавливаются.';card.appendChild(note);
 for(const [side,role,phrase] of row.lines){const line=document.createElement('p');line.textContent=(side==='a'?row.aName:row.bName)+' · '+role+': '+phrase;card.appendChild(line);}
 return card;
}

function forState(state){
 try {
  // Ordinary local profile only. Never read or show a signed social profile's history.
  const config=root.Game?.SocialConfig?.read?.();
  if(config?.enabled!==false||config?.reason!=="FLAG_OFF"||
     (state?.flags?.started!==true&&state?.isStarted!==true)||state?.flags?.stage715Demo===true)return null;
  const storage=root.localStorage;
  const name=storage.getItem("AsyncScene_direct_default_nickname_v1");
  if(typeof name!=="string"||!name||state?.me?.name!==name)return null;
  const owner=createOrdinaryHistory(storage,"AsyncScene_ordinary_npc_history_v1:"+encodeURIComponent(name));
  return Object.freeze({...owner,renderCard:row=>renderArchivedOrdinaryCard(root.document,row),renderNpcRound:row=>renderArchivedNpcRound(root.document,row)});
 }catch(_){return null;}
}
root.Game=root.Game||{};
root.Game.OrdinaryHistory=Object.freeze({forState});
// Direct ordinary entry may render before this deferred archive module is
// attached. Request one normal render once saved NPC history is readable.
let historyRenderRequested=false;
function requestRestoredNpcHistoryRender(){
 if(historyRenderRequested)return;
 const history=forState(root.Game.__S)?.read();
 const ui=root.Game.UI;
 if(history?.kind==='history'&&history.npcRows?.length&&typeof ui?.requestRenderAll==='function'&&!(ui.__renderLock>0)){
  historyRenderRequested=true;
  ui.requestRenderAll();
 }
}
try{requestRestoredNpcHistoryRender();}catch(_){}
if(!historyRenderRequested&&root.document?.readyState!=='complete'&&typeof root.document?.addEventListener==='function'){
 root.document.addEventListener('DOMContentLoaded',()=>{try{requestRestoredNpcHistoryRender();}catch(_){}},{once:true});
}
})(window);
