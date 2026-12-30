// Existing approved catalogue and picker; isolated ordinary signed message transport.
import {createStickerPicker,stickerById} from "../ui/ordinary-sticker-picker.mjs";
const assetBase=new URL("../stickers/",import.meta.url).href;
export function ordinaryStickerKnown(id){return !!stickerById(id);}
export function renderOrdinarySticker(document,id){
 const sticker=stickerById(id);if(!sticker)return null;
 const image=document.createElement("img");image.alt=sticker.alt;image.title=sticker.title;image.loading="lazy";image.decoding="async";
 image.style.maxWidth="112px";image.style.maxHeight="112px";image.style.objectFit="contain";
 image.src=assetBase+encodeURIComponent(sticker.filename);
 return image;
}
export function mountNetworkStickerPicker(form,{api,channel,current,recipient=()=>null,recipientName=()=>null,refresh,status}){
 const d=form.ownerDocument,button=d.createElement("button"),host=d.createElement("div");
 button.type="button";button.className="btn";button.textContent="Стикеры";button.setAttribute("aria-expanded","false");
 host.hidden=true;host.style.display="none";host.className="ordinary-network-sticker-picker";form.append(button);form.after(host);
 let target=null,pending=null,inFlight=false,focusIntent=null;
 const directed=channel==="private"||channel==="npc-private";
 function clearFocusIntent(){const previous=focusIntent;focusIntent=null;previous?.cleanup();}
 function startFocusIntent(activation){
  clearFocusIntent();
  const view=d.defaultView;if(activation?.keyboardActivation!==true||!view)return null;
  // Cancel intent on any new input, real focus movement or page departure.
  // A native blur to body after disabling the send button is not new intent.
  const intent={cleanup:()=>{
   d.removeEventListener("pointerdown",cancel,true);d.removeEventListener("keydown",cancel,true);
   d.removeEventListener("focusin",onFocus,true);d.removeEventListener("visibilitychange",cancel);
   view.removeEventListener("blur",cancel);
  }};
  const cancel=()=>{if(focusIntent===intent)clearFocusIntent();};
  const onFocus=event=>{if(event.target!==d.body&&event.target!==d.documentElement)cancel();};
  focusIntent=intent;
  d.addEventListener("pointerdown",cancel,true);d.addEventListener("keydown",cancel,true);
  d.addEventListener("focusin",onFocus,true);d.addEventListener("visibilitychange",cancel);
  view.addEventListener("blur",cancel);
  return intent;
 }
 function stillOwnsFocus(intent,to){
  return !!intent&&focusIntent===intent&&current()&&(!directed||recipient()===to)&&
   button.isConnected&&!d.hidden&&d.hasFocus()&&button.getClientRects().length>0&&
   d.defaultView.getComputedStyle(button).visibility==="visible"&&
   (d.activeElement===host||d.activeElement===d.body);
 }
 function close(keepFocusIntent=false){if(!keepFocusIntent)clearFocusIntent();host.hidden=true;host.style.display="none";button.setAttribute("aria-expanded","false");target=null;}
 function update(){const allowed=current()&&(channel==="public"||typeof recipient()==="string");button.disabled=!allowed||inFlight;if(!allowed||!host.hidden&&directed&&target!==recipient())close();}
 const picker=createStickerPicker({mount:host,assetBase,canSend:true,onSend:async({stickerId},activation)=>{
  if(!current()||host.hidden||inFlight||!ordinaryStickerKnown(stickerId)||directed&&(!target||recipient()!==target))throw Error("STALE_STICKER_TARGET");
  const to=target,toName=channel==="npc-private"&&recipient()===to?recipientName():null;
  if(!pending||pending.id!==stickerId||pending.to!==to)pending={id:stickerId,to,key:crypto.randomUUID()};
  const operation=pending,intent=startFocusIntent(activation);let restoreAfterAck=false;inFlight=true;
  try{
   update();
   const ack=channel==="public"?await api.sendOrdinaryPublicSticker(operation.key,operation.id):channel==="npc-private"?await api.sendOrdinaryNpcPrivateSticker(operation.key,operation.to,operation.id):await api.sendOrdinaryPrivateSticker(operation.key,operation.to,operation.id);
   if(!current()||ack?.ok!==true||ack.clientOperationId!==operation.key||ack.message?.kind!==(channel==="npc-private"?"npc-private-sticker":"sticker")||ack.message.content?.stickerId!==operation.id||channel==="private"&&ack.message.recipientActorId!==operation.to||channel==="npc-private"&&(ack.message.npcId!==operation.to||typeof ack.message.messageId!=="string"))throw Error("STICKER_ACK");
   restoreAfterAck=!host.hidden&&target===to&&stillOwnsFocus(intent,to);
   pending=null;status.textContent="";close(restoreAfterAck);refresh();
  }catch(e){if(current())status.textContent=channel==="npc-private"&&recipient()!==to?"Не удалось подтвердить стикер для "+(typeof toName==="string"&&toName.trim()?toName:"предыдущего собеседника")+".":"Не удалось подтвердить стикер.";throw e;}
  finally{
   inFlight=false;let restore=false;
   try{update();restore=restoreAfterAck&&!button.disabled&&stillOwnsFocus(intent,to);}
   finally{clearFocusIntent();}
   if(restore)button.focus();
  }
 }});
 button.addEventListener("click",()=>{if(button.disabled||!current())return;if(!host.hidden){close();return;}target=directed?recipient():null;host.hidden=false;host.style.display="";button.setAttribute("aria-expanded","true");});
 update();
 return {update,close,dispose(){close();pending=null;picker.destroy();host.remove();button.remove();}};
}
