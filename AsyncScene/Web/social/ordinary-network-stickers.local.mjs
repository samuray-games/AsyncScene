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
export function mountNetworkStickerPicker(form,{api,channel,current,recipient=()=>null,refresh,status}){
 const d=form.ownerDocument,button=d.createElement("button"),host=d.createElement("div");
 button.type="button";button.className="btn";button.textContent="Стикеры";button.setAttribute("aria-expanded","false");
 host.hidden=true;host.style.display="none";host.className="ordinary-network-sticker-picker";form.append(button);form.after(host);
 let target=null,pending=null,inFlight=false;
 const directed=channel==="private"||channel==="npc-private";
 function close(){host.hidden=true;host.style.display="none";button.setAttribute("aria-expanded","false");target=null;}
 function update(){const allowed=current()&&(channel==="public"||typeof recipient()==="string");button.disabled=!allowed||inFlight;if(!allowed||!host.hidden&&directed&&target!==recipient())close();}
 const picker=createStickerPicker({mount:host,assetBase,canSend:true,onSend:async({stickerId})=>{
  if(!current()||host.hidden||inFlight||!ordinaryStickerKnown(stickerId)||directed&&(!target||recipient()!==target))throw Error("STALE_STICKER_TARGET");
  const to=target;
  if(!pending||pending.id!==stickerId||pending.to!==to)pending={id:stickerId,to,key:crypto.randomUUID()};
  const operation=pending;inFlight=true;update();
  try{
   const ack=channel==="public"?await api.sendOrdinaryPublicSticker(operation.key,operation.id):channel==="npc-private"?await api.sendOrdinaryNpcPrivateSticker(operation.key,operation.to,operation.id):await api.sendOrdinaryPrivateSticker(operation.key,operation.to,operation.id);
   if(!current()||ack?.ok!==true||ack.clientOperationId!==operation.key||ack.message?.kind!==(channel==="npc-private"?"npc-private-sticker":"sticker")||ack.message.content?.stickerId!==operation.id||channel==="private"&&ack.message.recipientActorId!==operation.to||channel==="npc-private"&&(ack.message.npcId!==operation.to||typeof ack.message.messageId!=="string"))throw Error("STICKER_ACK");
   pending=null;status.textContent="";close();refresh();
  }catch(e){if(current())status.textContent="Не удалось подтвердить стикер.";throw e;}
  finally{inFlight=false;update();}
 }});
 button.addEventListener("click",()=>{if(button.disabled||!current())return;if(!host.hidden){close();return;}target=directed?recipient():null;host.hidden=false;host.style.display="";button.setAttribute("aria-expanded","true");});
 update();
 return {update,close,dispose(){close();pending=null;picker.destroy();host.remove();button.remove();}};
}
