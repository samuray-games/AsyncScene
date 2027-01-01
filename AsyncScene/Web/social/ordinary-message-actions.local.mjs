// Existing approved text-revision controls for isolated ordinary mode only.
// Server owns author checks, expected revision, original ACL and tombstone.
export function bindOrdinaryMessageActions(bubble,m,{api,ownActorId,current,refresh,status,moveRecipients=null}){
 if(m.state!=="active"||!Number.isSafeInteger(m.revision)||m.revision<1)return;
 const d=bubble.ownerDocument,button=(name)=>{const b=d.createElement("button");b.type="button";b.className="btn";b.textContent=name;b.style.pointerEvents="auto";return b;};
 let menu=null,timer=null;
 function close(){menu?.remove();menu=null;}
 function host(){close();menu=d.createElement("div");menu.className="ordinaryMessageActions";bubble.append(menu);return menu;}
 function showHistory(){
  if(!current()||!bubble.isConnected)return;
  const row=host(),cancel=button("Закрыть");cancel.addEventListener("click",close);row.append(cancel);
  api.getOrdinaryMessageHistory(m.messageId).then(result=>{
   if(!current()||menu!==row||!Array.isArray(result?.versions))return;
   for(const v of result.versions){if(typeof v.text!=="string"||!Number.isSafeInteger(v.revision))continue;const div=d.createElement("div");div.textContent=(v.revision===1?"Исходное: ":"Версия "+v.revision+": ")+v.text;row.append(div);}
  }).catch(()=>{if(current()&&menu===row)status.textContent="История пока недоступна.";});
 }
 if(m.revision>1){const edit=button("Изменено");edit.addEventListener("click",showHistory);bubble.append(edit);}
 if(m.authorActorId!==ownActorId)return;
 function showMenu(){
  if(!current()||!bubble.isConnected)return;
  const row=host(),edit=button("Редактировать"),remove=button("Удалить"),cancel=button("Отмена");
  row.append(edit,remove);
  if(m.channel==="public"&&typeof moveRecipients==="function"){
   const recipients=moveRecipients();
   if(recipients.length){
    const move=button("Перенести в личку");row.append(move);
    move.addEventListener("click",()=>{
     const chooser=host(),select=d.createElement("select");select.className="input";select.style.pointerEvents="auto";select.setAttribute("aria-label","Получатель личного сообщения");
     const placeholder=d.createElement("option");placeholder.value="";placeholder.textContent="Выбери получателя";placeholder.disabled=true;placeholder.selected=true;select.append(placeholder);
     for(const [id,name] of recipients){const option=d.createElement("option");option.value=id;option.textContent=name;select.append(option);}
     const info=d.createElement("div");info.textContent="В общем чате останется отметка об удалении. Уже прочитанное не исчезнет из памяти других.";
     const confirm=button("Перенести"),cancel=button("Отмена");chooser.append(select,info,confirm,cancel);confirm.disabled=true;select.addEventListener("change",()=>{confirm.disabled=!select.value;});cancel.addEventListener("click",close);
     let pending=null;
     confirm.addEventListener("click",async()=>{
      if(confirm.disabled||!current()||!select.value)return;
      const recipient=select.value;if(!pending||pending.recipient!==recipient)pending={recipient,key:crypto.randomUUID()};
      confirm.disabled=true;select.disabled=true;
      try{const ack=await api.moveOrdinaryMessage(m.messageId,pending.key,m.revision,recipient);
       if(!current())return;
       if(ack?.ok!==true||ack.messageId!==m.messageId||ack.state!=="deleted"||ack.revision!==m.revision+1||typeof ack.privateMessageId!=="string"||ack.privateMessageId===m.messageId)throw Error("MOVE_ACK");
       close();status.textContent="";refresh();
      }catch(e){if(current()){status.textContent=e?.status===409?"Сообщение уже изменилось.":"Не удалось подтвердить перенос.";if(e?.status===409)refresh();}}finally{confirm.disabled=!select.value;select.disabled=false;}
     });
    });
   }
  }
  row.append(cancel);cancel.addEventListener("click",close);
  edit.addEventListener("click",()=>{
   const editor=host(),field=d.createElement("input");field.className="input";field.type="text";field.maxLength=2000;field.value=m.content.text;field.style.pointerEvents="auto";field.setAttribute("aria-label","Изменить сообщение");
   const save=button("Сохранить"),cancel=button("Отмена");editor.append(field,save,cancel);cancel.addEventListener("click",close);field.focus();
   let pending=null;
   save.addEventListener("click",async()=>{
    if(save.disabled||!current()||!field.value.trim())return;
    const text=field.value;if(!pending||pending.text!==text)pending={text,key:crypto.randomUUID()};
    const op=pending;save.disabled=true;
    try{const ack=await api.editOrdinaryMessage(m.messageId,op.key,m.revision,op.text);
      if(!current())return;if(ack?.ok!==true||ack.messageId!==m.messageId||ack.revision!==m.revision+1)throw Error("EDIT_ACK");
      close();status.textContent="";refresh();
    }catch(e){if(current()){status.textContent=e?.status===409?"Сообщение уже изменилось.":"Не удалось подтвердить правку.";if(e?.status===409)refresh();}}finally{save.disabled=false;}
   });
  });
  const key=crypto.randomUUID();
  remove.addEventListener("click",async()=>{
   if(remove.disabled||!current())return;remove.disabled=true;
   try{const ack=await api.deleteOrdinaryMessage(m.messageId,key,m.revision);
    if(!current())return;if(ack?.ok!==true||ack.messageId!==m.messageId||ack.state!=="deleted")throw Error("DELETE_ACK");
    close();status.textContent="";refresh();
   }catch(e){if(current()){status.textContent=e?.status===409?"Сообщение уже изменилось.":"Не удалось подтвердить удаление.";if(e?.status===409)refresh();}}finally{remove.disabled=false;}
  });
 }
 bubble.addEventListener("contextmenu",e=>{if(e.target.closest("button,input,textarea,select,option"))return;e.preventDefault();showMenu();});
 bubble.addEventListener("pointerdown",e=>{if(e.pointerType!=="touch"||e.target.closest("button,input,textarea,select,option"))return;timer=setTimeout(()=>{timer=null;showMenu();},550);});
 const cancel=()=>{if(timer){clearTimeout(timer);timer=null;}};
 for(const event of ["pointerup","pointercancel","pointermove"])bubble.addEventListener(event,cancel);
}
