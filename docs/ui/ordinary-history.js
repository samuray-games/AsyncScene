// Local ordinary NPC historical presentation. No active battles or account economy.
(function(root){
"use strict";
// The minimal ordinary NPC history projection: presentation only.
// Its caller supplies the existing ordinary profile's storage, not a game writer.
function createOrdinaryHistory(storage,key){
 if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function'||typeof key!=='string'||!key)throw Error('ordinary history storage unavailable');
 const validText=(v,max=1200)=>typeof v==='string'&&v.length<=max;
 const validRow=r=>r&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=128&&validText(r.npcName,128)&&['win','lose','draw'].includes(r.result)&&Array.isArray(r.lines)&&r.lines.length===4&&r.lines.every(v=>Array.isArray(v)&&v.length===3&&['me','npc'].includes(v[0])&&['Атака','Защита','Ответ'].includes(v[1])&&validText(v[2]));
 const read=()=>{
  try{
   const raw=storage.getItem(key);
   if(raw==null)return {kind:'missing',rows:[]};
   const value=JSON.parse(raw);
   if(value?.version!==1||!Array.isArray(value.rows)||value.rows.length>50||value.rows.some(r=>!validRow(r))||new Set(value.rows.map(r=>r.id)).size!==value.rows.length)return {kind:'unavailable',rows:[]};
   return {kind:'history',rows:value.rows};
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
  try{storage.setItem(key,JSON.stringify({version:1,rows}));return {kind:'saved-history'};}catch(_){return {kind:'unavailable'};}
 }
 return Object.freeze({read,capture});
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
  return Object.freeze({...owner,renderCard:row=>renderArchivedOrdinaryCard(root.document,row)});
 }catch(_){return null;}
}
root.Game=root.Game||{};
root.Game.OrdinaryHistory=Object.freeze({forState});
})(window);
