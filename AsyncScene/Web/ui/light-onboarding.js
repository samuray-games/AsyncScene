/* Mandatory first local lesson. Ordinary game actions resume only after the
   native settled world, its archive projection, and farewell are confirmed. */
(function(root){
  "use strict";
  const G=root.Game, UI=G?.UI, W=()=>G.OrdinaryWorld, schema=()=>G.LightOnboardingState;
  if(!G||!UI)return;
  let timer=null, started=false, resumeWorld=null, finishing=false, newMessages=false, mountedChallenge=false;
  const $=id=>document.getElementById(id);
  const record=()=>G.__S?.progress?.lightOnboarding;
  const active=()=>G.SocialConfig?.read?.()?.reason==="FLAG_OFF"&&!!record()&&!record().sceneClosed;
  const panel=()=> $("lightObCard");
  const prefix="light-ob-v1:";
  const lineList=[
    ["explain1","ха, не видишь мои ответки?"],
    ["explain2","и не увидишь, пока не выберешь как атаковать будешь 😛 тебе придётся попробовать догадаться какую тактику я буду использовать"],
    ["explain3","я тоже твой выпад не увижу сразу, кэп"],
    ["explain4","потом посмотрим кто кого!"],
    ["explain5","думай сколько пожелаешь, я подожду"]
  ];
  function button(label,run){
    const b=document.createElement("button");b.type="button";b.className="btn localDraftControl";
    b.textContent=label;b.addEventListener("click",run);return b;
  }
  function emit(id,text,player=false){
    const S=G.__S,full=prefix+id;
    if(S.chat.some(m=>m.id===full))return false;
    const log=$("chatLog");
    if(log&&log.scrollHeight-log.clientHeight-log.scrollTop>40)newMessages=true;
    UI.pushChat({id:full,name:player?S.me.name:schema().NAME,text,preserveText:true,
      speakerId:player?"me":schema().ID,sourceTag:"light_onboarding"});
    return S.chat.some(m=>m.id===full);
  }
  function syncMessages(){
    const r=record(),S=G.__S,name=S.me.name,priorIds=new Set(S.chat.map(m=>m.id));
    let changed=emit("greeting","всем привет в этом чатике!");
    changed=emit("expand",name+" кстати разверни чат, так удобнее")||changed;
    if(r.reminded)changed=emit("reminder",name+", а ты чо не здороваешься?")||changed;
    if(r.phase!=="greeting")changed=emit("challenge","слыш а чо как грубо?! пошли пообщаемся шоль?? жми на моё имя или сообщение и вызывай на спор!")||changed;
    if(["choosing","done"].includes(r.phase))for(const [id,text] of lineList)changed=emit(id,text)||changed;
    if(changed&&W().captureConfirmed().kind!=="saved"){
      // Retry reconstructs only the missing exact script rows from the saved phase.
      for(let i=S.chat.length-1;i>=0;i--)if(S.chat[i]?.sourceTag==="light_onboarding"&&!priorIds.has(S.chat[i].id))S.chat.splice(i,1);
      UI.renderChatSmart?.();return false;
    }
    const indicator=$("lightObJump");
    if(indicator)indicator.hidden=!newMessages;
    UI.renderChatSmart?.();
    return true;
  }
  function displayStatus(text,retry){
    const card=panel();if(!card)return;
    card.hidden=false;card.replaceChildren();
    const status=document.createElement("p");status.setAttribute("role","status");status.textContent=text;
    card.append(status);if(retry)card.append(button("Повторить",retry));
  }
  function updatePhase(){
    const app=$("app"),r=record();
    if(!app)return;
    if(active())app.setAttribute("data-light-ob-phase",r.phase);
    else app.removeAttribute("data-light-ob-phase");
    const shortcut=$("lightObBattleLink");
    if(shortcut)shortcut.hidden=!active()||r.phase!=="choosing";
  }
  function scheduleReminder(){
    clearTimeout(timer);
    if(record()?.phase!=="greeting"||record().reminded)return;
    timer=setTimeout(()=>{
      if(record()?.phase!=="greeting"||record().reminded)return;
      const result=W().advanceLightOnboarding("reminder",Date.now());
      if(result.kind==="saved"){
        if(!syncMessages())displayStatus("Не удалось сохранить реплику Райхана.",()=>{if(syncMessages()&&panel())panel().hidden=true;});
      }else displayStatus("Не удалось сохранить подсказку. Попробуй ещё раз.",scheduleReminder);
    },Math.max(0,record().reminderAt-Date.now()));
  }
  function handleReply(text){
    if(!active())return false;
    if(record().phase!=="greeting")return true;
    if(!String(text||"").trim())return true;
    const inp=$("chatInput"),S=G.__S;
    const previousLength=S.chat.length;
    emit("reply",String(text).trim(),true);
    const result=W().advanceLightOnboarding("reply",text);
    if(result.kind!=="saved"){
      if(S.chat.length===previousLength+1&&S.chat.at(-1)?.id===prefix+"reply")S.chat.pop();
      UI.renderChatSmart?.();
      displayStatus("Сообщение не удалось сохранить. Попробуй отправить ещё раз.");
      return true;
    }
    if(inp)inp.value="";
    clearTimeout(timer);
    if(panel())panel().hidden=true;
    updatePhase();
    if(!syncMessages())displayStatus("Не удалось сохранить приглашение.",()=>{if(syncMessages()&&panel())panel().hidden=true;});
    return true;
  }
  function canChallenge(id){return active()&&record().phase==="challenge"&&id===schema().ID;}
  function beginChallenge(id){
    if(!canChallenge(id)||W().advanceLightOnboarding("challenge",id).kind!=="saved")return false;
    updatePhase();
    if(!syncMessages())displayStatus("Не удалось сохранить реплики Райхана.",()=>{if(syncMessages())renderChoices();});
    else renderChoices();
    return true;
  }
  function renderChoices(){
    const card=panel(),r=record(),D=G.LocalDraftDuel;
    if(!card||r?.phase!=="choosing"||!D)return;
    card.hidden=false;card.replaceChildren();
    const heading=document.createElement("h3");heading.textContent="Спор с Райханом";
    const note=document.createElement("p");note.textContent="Ответ Райхана скрыт. Выбери атаку и защиту.";
    card.append(heading,note);
    for(const key of ["attack","defense"]){
      const label=document.createElement("div");label.textContent=key==="attack"?"Как атаковать?":"Как защищаться?";
      const row=document.createElement("div");row.className="localDraftChoices";row.setAttribute("role","group");row.setAttribute("aria-label",label.textContent);
      const labels=key==="attack"?D.ATTACK:D.DEFENSE;
      labels.forEach((text,index)=>{
        const b=button(text,()=>{
          if(W().advanceLightOnboarding(key,index).kind!=="saved"){displayStatus("Не удалось сохранить выбор.",renderChoices);return;}
          renderChoices();
          requestAnimationFrame(()=>panel()?.querySelector("[data-light-ob-choice='"+key+"-"+index+"']")?.focus({preventScroll:true}));
        });
        b.dataset.lightObChoice=key+"-"+index;b.setAttribute("aria-pressed",String(r[key]===index));row.append(b);
      });
      card.append(label,row);
      if(Number.isInteger(r[key])){
        const preview=document.createElement("p");preview.className="localDraftPreview";
        preview.textContent=D.playerLine(key,r[key],false);card.append(preview);
      }
    }
    const reveal=button("Раскрыть бой",settle);
    reveal.id="lightObReveal";reveal.disabled=!Number.isInteger(r.attack)||!Number.isInteger(r.defense);
    card.append(reveal);
    if(!mountedChallenge){
      mountedChallenge=true;
      requestAnimationFrame(()=>{
        if(record()?.phase!=="choosing"||!active())return;
        UI.selectMobilePanel?.("battles");
        UI.ensurePanelExpanded?.("battles");
        card.scrollIntoView?.({block:"nearest"});
      });
    }
  }
  function closeScene(){
    if(record()?.phase!=="done")return;
    if(!record().historyVerified&&W().repairLightOnboardingHistory().kind!=="saved"){
      displayStatus("Бой сохранён. Историю пока не удалось записать.",closeScene);return;
    }
    emit("farewell","ладно ладно ниари, но я тебе ещё припомню! иди пока поищи себе неприятности");
    if(W().closeLightOnboardingScene().kind!=="saved"){
      displayStatus("Не удалось сохранить завершение знакомства.",closeScene);return;
    }
    clearTimeout(timer);
    if($("mobileTabBattles")?.getAttribute("aria-expanded")==="true")$("mobileTabBattles").click();
    updatePhase();
    if(panel())panel().hidden=true;
    if($("lightObJump"))$("lightObJump").hidden=true;
    UI.renderAll?.();
    if(resumeWorld){const run=resumeWorld;resumeWorld=null;run();}
  }
  function settle(){
    if(finishing||record()?.phase!=="choosing")return;
    finishing=true;
    try{
      const result=G.Conflict.settleLightOnboarding();
      if(record()?.phase==="done")closeScene();
      else if(result?.reason==="checkpoint_failed"){
        displayStatus("Сохранение боя не завершилось. Перезагрузи игру и восстанови последнее подтверждённое состояние.",()=>root.location.reload());
      }else if(!result?.ok)displayStatus("Не удалось завершить спор. Попробуй ещё раз.",renderChoices);
    }finally{finishing=false;}
  }
  function resume(run){
    if(!active())return false;
    resumeWorld=run;
    if(!started){
      started=true;
      $("lightObBattleLink")?.addEventListener("click",()=>panel()?.scrollIntoView({block:"nearest",behavior:"smooth"}));
      $("lightObJump")?.addEventListener("click",()=>{const log=$("chatLog");if(log)log.scrollTop=log.scrollHeight;newMessages=false;$("lightObJump").hidden=true;});
      $("chatLog")?.addEventListener("scroll",()=>{const log=$("chatLog");if(log&&log.scrollHeight-log.clientHeight-log.scrollTop<40){newMessages=false;if($("lightObJump"))$("lightObJump").hidden=true;}},{passive:true});
    }
    updatePhase();
    if(!syncMessages()){displayStatus("Не удалось сохранить знакомство. Попробуй ещё раз.",()=>resume(run));return true;}
    if(record().phase==="greeting")scheduleReminder();
    else if(record().phase==="choosing")renderChoices();
    else if(record().phase==="done")closeScene();
    return true;
  }
  G.LightOnboardingUI=Object.freeze({active,canChallenge,handleReply,beginChallenge,resume});
})(window);
