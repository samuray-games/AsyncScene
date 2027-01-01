// Chat 04.6 — existing approved sticker picker, ordinary local delivery only.
// The network and historical first experience retain their original controls.
(function(root){
"use strict";
const Game=root.Game=root.Game||{},TAG="ordinary_sticker",DM_LIMIT=120,MAX_WORLD_TEXT=2000000;
const own=(object,key)=>!!object&&Object.prototype.hasOwnProperty.call(object,key);
const validId=id=>typeof id==="string"&&/^046-00(?:0[1-9]|1[0-2])$/.test(id);
const str=(value,max)=>typeof value==="string"&&value.length<=max;
function validChatRow(row,name){
 return !!row&&validId(row.stickerId)&&row.sourceTag===TAG&&row.speakerId==="me"&&
  row.name===name&&row.text===""&&row.system===false&&row.isSystem===false&&row.preserveText===true&&
  row.action==null&&row.battleId==null&&row.eventId==null&&!own(row,"trophyCard")&&!own(row,"trophyId");
}
const NPC_TAG="ordinary_npc_sticker";
function validNpcChatRow(row,players,lightClosed){
 const npc=players?.npc_meme;
 return lightClosed===true&&npc?.id==="npc_meme"&&npc.npc===true&&npc.role==="crowd"&&
   row?.speakerId===npc.id&&row.name===npc.name&&row.sourceTag===NPC_TAG&&validId(row.stickerId)&&
   row.text===""&&row.system===false&&row.isSystem===false&&row.preserveText===true&&
   row.action==null&&row.battleId==null&&row.eventId==null&&!own(row,"trophyCard")&&!own(row,"trophyId");
}
function validNpcChatInput(S,name,speakerId,sourceTag,stickerId){
 return eligible(S)&&validNpcChatRow({name,speakerId,sourceTag,stickerId,text:"",system:false,isSystem:false,preserveText:true},
    S.players,S.progress?.lightOnboarding?.sceneClosed===true);
}
function maybeNpcChatSticker(npc){
 const S=Game.__S,UI=Game.UI;
 if(!eligible(S)||!catalogue||!UI?.pushChat||S.players?.npc_meme!==npc||
    !validNpcChatInput(S,npc?.name,npc?.id,NPC_TAG,"046-0002"))return false;
 // Ordinary ambient scheduler makes the choice, no extra timers or reward.
 const learned=S.progress?.miniOnboarding?.learned?.sticker===true;
 if(Math.random()>=(learned?0.125:0.3333333333333333))return false;
 const ids=["046-0001","046-0002","046-0003","046-0007"];
 const stickerId=ids[Math.floor(Math.random()*ids.length)];
 if(!catalogue.stickerById(stickerId))return false;
 const id=Game.Util?.safeId?.();if(!id||S.chat.some(row=>row.id===id))return false;
 UI.pushChat({id,name:npc.name,speakerId:npc.id,sourceTag:NPC_TAG,text:"",preserveText:true,stickerId});
 if(S.chat.filter(row=>row.id===id&&validNpcChatRow(row,S.players,true)).length!==1)return false;
 try{Game.OrdinaryWorld?.captureConfirmed?.();}catch(_){}
 return true;
}
function ordinaryPeer(players,id){
 const peer=typeof id==="string"?players?.[id]:null;
 return peer?.id===id&&peer.npc===true&&peer.role==="crowd"?peer:null;
}
// Explicit provenance is carried only by the actual ordinary DM composer.
function validOwnDmText(row,name){
 if(!row||typeof row!=="object"||Array.isArray(row)||row.ownOrdinaryText!==true||
   row.from!==name||!str(row.t,32)||!str(row.text,MAX_WORLD_TEXT)||!row.text.trim()||
   typeof row.id!=="string"||!row.id.startsWith("ordinary-dm-own:")||row.id.length>128||row.id.length<=16)return false;
 const keys=["id","t","from","text","ownOrdinaryText"];
 if(own(row,"edited")){if(row.edited!==true)return false;keys.push("edited");}
 if(own(row,"originallyPublished")){if(row.originallyPublished!==true)return false;keys.push("originallyPublished");}
 if(own(row,"deleted")){
  if(row.deleted!==true||row.text!=="Сообщение удалено"||own(row,"edited"))return false;
  keys.push("deleted");
 }
 return Object.keys(row).length===keys.length&&keys.every(key=>own(row,key));
}
// Once the contextual DM lesson has been reached, retain the real native
// incoming messages too. No player ownership, special NPC or synthetic row.
function savedIncomingDm(row,name,peer){
 return validDmRow(row,name,peer)&&row?.playerId===peer.id&&row.name===peer.name&&
   row.isSystem===false&&typeof row.text==="string"&&!!row.text.trim()&&!own(row,"stickerId")&&!own(row,"ownOrdinaryText");
}
const dmHistoryMaterial=(row,name,peer,learnedDm=false)=>own(row,"stickerId")||row?.ownOrdinaryText===true||
 (learnedDm&&savedIncomingDm(row,name,peer));
const ownDmIdsUnique=rows=>rows.filter(row=>own(row,"ownOrdinaryText")||(own(row,"stickerId")&&own(row,"playerId"))).every(row=>rows.filter(other=>other?.id===row.id).length===1);
const npcDmKeys=["id","t","timeMs","name","text","isSystem","playerId","mentions","isMentionedMe","stickerId"];
function validNpcDmRow(row,peer,lightClosed){
 return lightClosed===true&&peer?.id==="npc_meme"&&peer.npc===true&&peer.role==="crowd"&&
  row?.name===peer.name&&row.playerId===peer.id&&row.text===""&&row.isSystem===false&&validId(row.stickerId)&&
  Object.keys(row).length===npcDmKeys.length&&npcDmKeys.every(key=>own(row,key))&&
  str(row.id,128)&&row.id.length>0&&str(row.t,32)&&Number.isSafeInteger(row.timeMs)&&row.timeMs>=0&&
  Array.isArray(row.mentions)&&row.mentions.length===0&&row.isMentionedMe===false;
}
function validDmRow(row,name,peer,lightClosed=false){
 if(!row||typeof row!=="object"||Array.isArray(row)||!str(row.t,32)||!str(row.text,MAX_WORLD_TEXT))return false;
 if(own(row,"ownOrdinaryText"))return validOwnDmText(row,name);
 if(own(row,"stickerId"))return own(row,"playerId")?validNpcDmRow(row,peer,lightClosed):Object.keys(row).length===4&&row.from===name&&row.text===""&&validId(row.stickerId);
 if(own(row,"from"))return Object.keys(row).length===3&&[name,peer.name].includes(row.from);
 // Native incoming ordinary DM messages also carry the existing mention metadata.
 const nativeKeys=["id","t","timeMs","name","text","isSystem","playerId","mentions","isMentionedMe"];
 return Object.keys(row).length===nativeKeys.length&&nativeKeys.every(key=>own(row,key))&&
  str(row.id,128)&&row.id.length>0&&Number.isSafeInteger(row.timeMs)&&row.timeMs>=0&&
  [name,peer.name].includes(row.name)&&row.isSystem===false&&
  (row.playerId===null||row.playerId==="me"||row.playerId===peer.id)&&
  Array.isArray(row.mentions)&&row.mentions.length<=120&&row.mentions.every(id=>str(id,128))&&typeof row.isMentionedMe==="boolean";
}
// Optional extension of the existing settled world snapshot. No separate
// storage, account import, UI flags, system conversations, or special NPCs.
function captureDmHistory(state){
 const output={},name=state?.me?.name,lightClosed=state?.progress?.lightOnboarding?.sceneClosed===true,learnedDm=lightClosed&&state?.progress?.miniOnboarding?.learned?.privateChat===true;
 for(const [id,log] of Object.entries(state?.dm?.logs||{})){
  const peer=ordinaryPeer(state.players,id);if(!peer||!Array.isArray(log))continue;
  const visible=log.slice(-DM_LIMIT);
  if(!visible.some(row=>dmHistoryMaterial(row,name,peer,learnedDm)))continue;
  if(visible.some(row=>(own(row,"stickerId")||own(row,"ownOrdinaryText"))&&!validDmRow(row,name,peer,lightClosed)))throw Error("ordinary typed DM row");
  const rows=visible.filter(row=>row?.isSystem!==true&&[name,peer.name].includes(row?.from??row?.name));
  if(!ownDmIdsUnique(rows)||!rows.every(row=>validDmRow(row,name,peer,lightClosed)))throw Error("ordinary saved DM thread");
  output[id]=rows.map(row=>({...row,...(Array.isArray(row.mentions)?{mentions:row.mentions.slice()}: {})}));
 }
 return output;
}
function validDmHistory(history,players,name,learnedDm=false,lightClosed=false){
 if(!history||typeof history!=="object"||Array.isArray(history)||!Object.keys(history).length)return false;
 return Object.entries(history).every(([id,rows])=>{
  const peer=ordinaryPeer(players,id);
  return !!peer&&Array.isArray(rows)&&rows.length>0&&rows.length<=DM_LIMIT&&
   rows.some(row=>dmHistoryMaterial(row,name,peer,learnedDm))&&ownDmIdsUnique(rows)&&rows.every(row=>validDmRow(row,name,peer,lightClosed));
 });
}
function ordinaryMode(state=Game.__S){
 try{
  const config=Game.SocialConfig?.read?.();
  return config?.enabled===false&&config.reason==="FLAG_OFF"&&
    (state?.flags?.started===true||state?.isStarted===true)&&state?.flags?.stage715Demo!==true&&Game.OrdinaryProgressMode!=="server-owned";
 }catch(_){return false;}
}
function eligible(state=Game.__S){
 return ordinaryMode(state)&&typeof state?.me?.name==="string"&&state.me.name.trim().length>0;
}
// A manually entered nickname is valid local play, not a generated-name
// checkpoint identity. The existing world owner is the only persistence
// authority. Never attempt a write for a different or missing saved name.
function canPersist(state=Game.__S){
 try{
  return eligible(state)&&typeof Game.OrdinaryWorld?.captureConfirmed==="function"&&
   root.localStorage.getItem("AsyncScene_direct_default_nickname_v1")===state.me.name;
 }catch(_){return false;}
}
let lastStickerSave=null;
function saveHint(state=Game.__S){
 return !canPersist(state)||lastStickerSave===false?
  "Стикеры появятся в текущей игре. Сохранение после перезагрузки не подтверждено.":"";
}
function ordinaryDmContext(id,state=Game.__S){
 return ordinaryMode(state)&&!!ordinaryPeer(state?.players,id)&&state?.dm?.open===true&&state.dm.trophyOpen!==true&&
  state.dm.activeId===id&&state.dm.withId===id;
}
function canSendDm(id,state=Game.__S){
 return eligible(state)&&ordinaryDmContext(id,state);
}
function visibleNpcDm(id,state){
 const UI=Game.UI,d=root.document;
 if(!UI||!d||d.visibilityState==="hidden"||!ordinaryDmContext(id,state))return false;
 const block=d.getElementById("dmBlock"),log=d.getElementById("dmLog"),blocks=d.getElementById("blocks");
 if(!block?.isConnected||!log?.isConnected||!block.contains(log)||!block.getClientRects().length||!log.getClientRects().length)return false;
 if(UI.isMobilePanelMode?.()===true){if(d.getElementById("mobileTabDm")?.getAttribute("aria-selected")!=="true")return false;}
 else if(UI.isPanelCollapsed?.("dm")!==false||(blocks?.classList.contains("has-overlay-panel")&&!block.classList.contains("panel--full")))return false;
 const r=log.getBoundingClientRect(),c=block.getBoundingClientRect();
 return Math.min(r.right,c.right,root.innerWidth)>Math.max(r.left,c.left,0)&&Math.min(r.bottom,c.bottom,root.innerHeight)>Math.max(r.top,c.top,0);
}
function validNpcDmInput(state,id,name,playerId,stickerId){
 const n=state?.players?.npc_meme;
 return eligible(state)&&state.progress?.lightOnboarding?.sceneClosed===true&&id==="npc_meme"&&playerId===id&&
  n?.id===id&&n.npc===true&&n.role==="crowd"&&name===n.name&&visibleNpcDm(id,state)&&
  validId(stickerId)&&!!catalogue?.stickerById(stickerId);
}
function maybeNpcDmSticker(npc){
 const S=Game.__S;
 if(S?.players?.npc_meme!==npc||!validNpcDmInput(S,npc?.id,npc?.name,npc?.id,"046-0002"))return false;
 const learned=S.progress?.miniOnboarding?.learned?.sticker===true;
 if(Math.random()>=(learned?0.125:0.3333333333333333))return false;
 const ids=["046-0001","046-0002","046-0003","046-0007"],stickerId=ids[Math.floor(Math.random()*ids.length)];
 if(!validNpcDmInput(S,npc.id,npc.name,npc.id,stickerId)||!Game.__A?.pushDm)return false;
 const before=S.dm.logs?.[npc.id]?.at(-1)?.id;
 Game.__A.pushDm(npc.id,npc.name,"",{isSystem:false,playerId:npc.id,stickerId});
 const rows=S.dm.logs?.[npc.id],row=rows?.at(-1);
 if(!validNpcDmRow(row,npc,true)||row.id===before||rows.filter(item=>item.id===row.id).length!==1)return false;
 try{Game.OrdinaryWorld?.captureConfirmed?.();}catch(_){}
 return true;
}
let catalogue=null,loading=null,attempted=false,retryUsed=false,dialog=null,picker=null,selection=null,opener=null,status=null,mount=null;
const CATALOGUE_URL="./ordinary-sticker-picker.mjs?v=ordinary_stickers_catalogue_20261225";
function loadCatalogue(userRequested=false){
 if(catalogue)return Promise.resolve(catalogue);
 if(loading)return loading;
 if(attempted&&(!userRequested||retryUsed))return Promise.resolve(null);
 const retry=attempted;
 attempted=true;if(retry)retryUsed=true;
 // Failed dynamic imports may remain failed at the same module URL for the
 // lifetime of a page. One explicit user retry uses a distinct fixed URL.
 loading=import(CATALOGUE_URL+(retry?"&retry=1":"")).then(module=>{
  if(module.STICKERS.length!==12||!module.STICKERS.every(sticker=>validId(sticker.id)))throw Error("ordinary sticker catalogue");
  catalogue=module;return module;
 }).catch(()=>null).finally(()=>{
  loading=null;refresh();
  if(catalogue)Game.UI?.requestRenderAll?.();
 });
 return loading;
}
function refresh(){
 const document=root.document;if(!document)return;
 const state=Game.__S,local=eligible(state),chat=document.getElementById("ordinaryChatStickerBtn"),dm=document.getElementById("ordinaryDmStickerBtn");
 // Ordinary local delivery is independent of optional archival ownership.
 if(local&&!attempted)loadCatalogue();
 const title=catalogue?(saveHint(state)?"Стикеры · сохранение не подтверждено":"Стикеры"):loading?"Загрузка стикеров…":"Стикеры пока недоступны";
 if(chat){chat.hidden=!local;chat.title=title;chat.onclick=()=>openPicker("chat",chat);}
 if(dm){dm.hidden=!ordinaryDmContext(state?.dm?.activeId,state);dm.title=title;dm.onclick=()=>openPicker("dm",dm);}
 if(dialog?.open&&selection&&!local)dialog.close();
 else if(dialog?.open&&selection&&catalogue&&picker)showPickerStatus(saveHint(state),false);
}
function image(document,stickerId){
 const sticker=validId(stickerId)&&catalogue?.stickerById(stickerId);
 if(!sticker)return null;
 const img=document.createElement("img");img.className="ordinaryStickerImage";img.dataset.stickerId=sticker.id;
 img.alt=sticker.alt;img.width=512;img.height=512;img.decoding="async";
 img.src=new URL("stickers/"+encodeURIComponent(sticker.filename),document.baseURI).href;
 return img;
}
function renderChatSticker(document,row){
 const S=Game.__S;
 if(!eligible(S)||(!validChatRow(row,S.me?.name)&&!validNpcChatRow(row,S.players,S.progress?.lightOnboarding?.sceneClosed===true)))return null;
 return image(document,row.stickerId);
}
function renderDmSticker(document,row,id){
 const state=Game.__S,peer=ordinaryPeer(state?.players,id);
 if(!eligible(state)||!peer||!own(row,"stickerId")||!validDmRow(row,state.me.name,peer,state.progress?.lightOnboarding?.sceneClosed===true))return null;
 return image(document,row.stickerId);
}
function send(channel,id,stickerId){
 const S=Game.__S,UI=Game.UI;
 if(!eligible(S)||!validId(stickerId))return false;
 if(channel==="chat"){
  if(!UI?.pushChat||!Array.isArray(S.chat))return false;
  const messageId=Game.Util?.safeId?.()||("sticker_"+Date.now()+"_"+Math.floor(Math.random()*999999));
  if(S.chat.some(row=>row.id===messageId))return false;
  UI.pushChat({name:S.me.name,speakerId:"me",sourceTag:TAG,text:"",preserveText:true,stickerId,id:messageId});
  if(S.chat.filter(row=>row.id===messageId&&validChatRow(row,S.me.name)).length!==1)return false;
 }else if(channel==="dm"){
  if(!UI?.dmPushLine||!canSendDm(id,S))return false;
  const oldCount=S.dm.logs?.[id]?.length||0;
  UI.dmPushLine(id,S.me.name,"",{stickerId});
  const rows=S.dm.logs?.[id],last=rows?.at(-1);
  if(rows?.length!==Math.min(oldCount+1,DM_LIMIT)||last?.stickerId!==stickerId||!validDmRow(last,S.me.name,S.players[id]))return false;
 }else return false;
 // Existing settled world contract; pending rounds keep their previous recovery point.
 try{Game.MiniOnboarding?.stage?.("sticker");if(channel==="dm"&&id!==Game.LightOnboardingState?.ID)Game.MiniOnboarding?.stage?.("privateChat");}catch(_){}
 lastStickerSave=false;
 if(canPersist(S)){
  try{lastStickerSave=Game.OrdinaryWorld.captureConfirmed().kind==="saved";}catch(_){}
 }
 UI.requestRenderAll?.();
 return true;
}
function showPickerStatus(text,hidePicker=!!text){
 if(status){status.textContent=text;status.hidden=!text;}
 if(mount){mount.hidden=hidePicker;mount.style.display=hidePicker?"none":"";}
}
async function openPicker(channel,button){
 const S=Game.__S,id=channel==="dm"?S?.dm?.activeId:null;
 if(!eligible(S)||(channel==="dm"&&!ordinaryDmContext(id,S)))return;
 const document=root.document;
 if(!dialog){
  dialog=document.createElement("dialog");dialog.id="ordinaryStickerDialog";dialog.setAttribute("aria-label","Стикеры");
  const close=document.createElement("button");close.type="button";close.className="btn";close.textContent="Закрыть";close.addEventListener("click",()=>dialog.close());
  status=document.createElement("p");status.setAttribute("role","status");status.hidden=true;
  mount=document.createElement("div");dialog.append(close,status,mount);document.body.appendChild(dialog);
  dialog.addEventListener("close",()=>{if(dialog.open)return;selection=null;opener?.focus();opener=null;});
 }
 if(dialog.open)return;
 const selected={channel,id};selection=selected;opener=button;
 try{dialog.showModal();}catch(_){selection=null;opener=null;return;}
 showPickerStatus(catalogue?"":"Загрузка стикеров…");
 let ready=await loadCatalogue(true);
 // If the initial automatic request failed while this explicit tap was
 // waiting, it may consume the same single retry. No background retry loop.
 if(!ready&&selection===selected&&dialog.open&&!retryUsed)ready=await loadCatalogue(true);
 if(selection!==selected||!dialog.open)return;
 if(!eligible()||(channel==="dm"&&!canSendDm(id))){
  dialog.close();return;
 }
 if(!ready){showPickerStatus("Стикеры пока недоступны.");return;}
 if(!picker){
  picker=catalogue.createStickerPicker({mount,assetBase:new URL("stickers/",document.baseURI).href,canSend:true,onSend:({stickerId})=>{
   const selected=selection;if(!selected||!dialog.open||!send(selected.channel,selected.id,stickerId))throw Error("ordinary sticker unavailable");
   selection=null;dialog.close();
  }});
 }
 showPickerStatus(saveHint(),false);
}

Game.OrdinaryStickers=Object.freeze({validId,validChatRow,validNpcChatRow,validNpcChatInput,maybeNpcChatSticker,validOwnDmText,validDmHistory,savedIncomingDm,captureDmHistory,validNpcDmInput,maybeNpcDmSticker,validNpcDmRow,eligible,canSendDm,refresh,renderChatSticker,renderDmSticker,send});
if(root.document){
 root.document.addEventListener("DOMContentLoaded",refresh,{once:true});
 root.addEventListener?.("stage7:player-entered-game",refresh);
}
})(window);
