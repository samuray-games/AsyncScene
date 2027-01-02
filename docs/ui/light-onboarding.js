/* Mandatory first local lesson. Ordinary game actions resume only after the
   native settled world, its archive projection, and farewell are confirmed. */
(function(root){
  "use strict";
  const G=root.Game, UI=G?.UI, W=()=>G.OrdinaryWorld, schema=()=>G.LightOnboardingState;
  if(!G||!UI)return;
  let timer=null, deliveryTimer=null, started=false, resumeWorld=null, finishing=false, newMessages=false, mountedChallenge=false;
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
  function scriptRows(){
    const r=record(),name=G.__S.me.name;
    const rows=[["greeting","всем привет в этом чатике!"],["expand",name+" кстати разверни чат, так удобнее"]];
    if(r.reminded&&r.phase==="greeting")rows.push(["reminder","ну молодец, а чо не здороваешься слыш?"]);
    if(r.phase!=="greeting")rows.push(["challenge","слыш а чо как грубо?! пошли пообщаемся шоль?? жми на моё имя или сообщение и вызывай на спор!"]);
    if(["choosing","done"].includes(r.phase))rows.push(...lineList);
    if(r.phase==="done"&&r.historyVerified)rows.push(["farewell","ладно ладно ниари, но я тебе ещё припомню! иди пока поищи себе неприятности"]);
    return rows;
  }
  const hasRow=id=>G.__S.chat.some(m=>m.id===prefix+id);
  const initialReady=()=>hasRow("greeting")&&hasRow("expand");
  // The prompt itself is not the action. Desktop already shows the full chat;
  // mobile needs the actual expanded state, and both need a visible log.
  const greetingGatePassed=()=>Number.isSafeInteger(record()?.chatExpandedAt)||record()?.reminded===true||record()?.phase!=="greeting";
  function chatActuallyExpanded(){
    const app=$("app"),log=$("chatLog"),toggle=$("chatFocusToggle");
    if(!app||!log||app.hidden||log.hidden||app.hasAttribute("data-mobile-panel-focus")||!log.getClientRects?.().length)return false;
    const rect=log.getBoundingClientRect?.(),style=root.getComputedStyle?.(log);
    if(!rect||!(rect.width>0&&rect.height>0)||style&&(style.display==="none"||style.visibility==="hidden"||style.visibility==="collapse"||style.opacity==="0"))return false;
    // The native mobile installer disables this toggle on the desktop layout.
    // Do not infer visible full chat merely from a viewport width.
    return app.hasAttribute("data-chat-focus")||(UI.isMobilePanelMode?.()===false&&toggle?.disabled===true);
  }
  function chatFocusChanged(){
    if(!active()||record()?.phase!=="greeting"||!initialReady())return;
    if(!greetingGatePassed()){
      if(!chatActuallyExpanded())return;
      const result=W().advanceLightOnboarding("chatExpanded",Date.now());
      if(result.kind!=="saved"){
        if(result.kind==="conflict")displayStatus("Сохранение изменилось в другой вкладке. Перезагрузи игру, чтобы продолжить.",()=>root.location.reload(),"Перезагрузить");
        else displayStatus("Не удалось сохранить раскрытие чата.",chatFocusChanged);
        return;
      }
      if(panel())panel().hidden=true;
      refreshControls();
    }
    scheduleReminder();
  }
  const explanationsReady=()=>lineList.every(([id])=>hasRow(id));
  const revealReady=()=>Number.isInteger(record()?.attack)&&Number.isInteger(record()?.defense)&&explanationsReady();
  function refreshControls(){
    const send=$("btnSend");
    if(send&&active()&&record()?.phase==="greeting"&&(!initialReady()||!greetingGatePassed())){send.disabled=true;send.dataset.lightObWaiting="1";}
    else if(send?.dataset.lightObWaiting==="1"){send.disabled=false;delete send.dataset.lightObWaiting;}
    const reveal=$("lightObReveal");if(reveal&&record()?.phase==="choosing")reveal.disabled=!revealReady();
  }
  function clearDelivery(){
    if(deliveryTimer!==null){clearTimeout(deliveryTimer);deliveryTimer=null;}
  }
  function syncMessages(){
    if(!active()||deliveryTimer!==null)return;
    if(!scriptRows().some(([id])=>!hasRow(id))){
      if(record().phase==="done")closeScene();
      return;
    }
    deliveryTimer=setTimeout(()=>{
      deliveryTimer=null;
      if(!active())return;
      const next=scriptRows().find(([id])=>!hasRow(id));
      if(!next){syncMessages();return;}
      const [id,text]=next,S=G.__S;
      const saved=emit(id,text)?W().captureConfirmed():{kind:"unavailable"};
      if(saved.kind!=="saved"){
        const i=S.chat.findIndex(m=>m.id===prefix+id&&m.sourceTag==="light_onboarding");
        if(i>=0)S.chat.splice(i,1);
        UI.renderChatSmart?.();
        if(saved.kind==="conflict"){displayStatus("Сохранение изменилось в другой вкладке. Перезагрузи игру, чтобы продолжить.",()=>root.location.reload(),"Перезагрузить");return;}
        displayStatus("Не удалось сохранить реплику Райхана.",()=>{
          if(record()?.phase==="done"){closeScene();return;}
          if(record()?.phase==="choosing")renderChoices();
          else if(panel())panel().hidden=true;
          syncMessages();
        });
        return;
      }
      const indicator=$("lightObJump");
      if(indicator)indicator.hidden=!newMessages;
      UI.renderChatSmart?.();
      refreshControls();
      if(id==="expand"&&record()?.phase==="greeting")chatFocusChanged();
      syncMessages();
    },800+Math.floor(Math.random()*1001));
  }
  function displayStatus(text,retry,retryLabel="Повторить"){
    const card=panel();if(!card)return;
    card.hidden=false;card.replaceChildren();
    const status=document.createElement("p");status.setAttribute("role","status");status.textContent=text;
    card.append(status);if(retry)card.append(button(retryLabel,retry));
  }
  function updatePhase(){
    const app=$("app"),r=record();
    refreshControls();
    if(!app)return;
    if(active())app.setAttribute("data-light-ob-phase",r.phase);
    else app.removeAttribute("data-light-ob-phase");
    const shortcut=$("lightObBattleLink");
    if(shortcut)shortcut.hidden=!active()||r.phase!=="choosing";
  }
  function scheduleReminder(){
    clearTimeout(timer);
    if(record()?.phase!=="greeting"||record().reminded||!initialReady()||!greetingGatePassed())return;
    timer=setTimeout(()=>{
      if(record()?.phase!=="greeting"||record().reminded||!greetingGatePassed())return;
      const S=G.__S;
      const added=emit("reminder","ну молодец, а чо не здороваешься слыш?");
      const result=added?W().advanceLightOnboarding("reminder",Date.now()):{kind:"unavailable"};
      if(result.kind==="saved"){
        const indicator=$("lightObJump");if(indicator)indicator.hidden=!newMessages;
        UI.renderChatSmart?.();syncMessages();
      }else {
        if(added){const i=S.chat.findIndex(m=>m.id===prefix+"reminder"&&m.sourceTag==="light_onboarding");if(i>=0)S.chat.splice(i,1);UI.renderChatSmart?.();}
        if(result.kind==="conflict")displayStatus("Сохранение изменилось в другой вкладке. Перезагрузи игру, чтобы продолжить.",()=>root.location.reload(),"Перезагрузить");
        else displayStatus("Не удалось сохранить подсказку. Попробуй ещё раз.",scheduleReminder);
      }
    },Math.max(0,record().reminderAt-Date.now()));
  }
  function handleReply(text){
    if(!active())return false;
    if(record().phase!=="greeting"||!initialReady()||!greetingGatePassed())return true;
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
    syncMessages();
    return true;
  }
  function canChallenge(id){return active()&&record().phase==="challenge"&&id===schema().ID&&hasRow("challenge");}
  function beginChallenge(id){
    if(!canChallenge(id)||W().advanceLightOnboarding("challenge",id).kind!=="saved")return false;
    updatePhase();
    renderChoices();
    syncMessages();
    return true;
  }
  function renderChoices(){
    const card=panel(),r=record(),D=G.LocalDraftDuel;
    if(!card||r?.phase!=="choosing"||!D||finishing)return;
    card.hidden=false;card.replaceChildren();
    const heading=document.createElement("h3");heading.textContent="Спор с Райханом";
    const note=document.createElement("p");note.textContent="Ответ Райхана скрыт. Выбери атаку и защиту. Емия (Ⓔ) — местная монета.";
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
    reveal.id="lightObReveal";reveal.disabled=!revealReady();
    card.append(reveal);
    if(!mountedChallenge){
      mountedChallenge=true;
      requestAnimationFrame(()=>{
        if(record()?.phase!=="choosing"||!active())return;
        // The training card is already inside chat; switching lower panels
        // on mobile would collapse the full-screen chat.
        if(UI.isMobilePanelMode?.()===true)UI.focusMobileChat?.();
        else {
          UI.selectMobilePanel?.("battles");
          UI.ensurePanelExpanded?.("battles");
        }
        card.scrollIntoView?.({block:"nearest"});
      });
    }
  }
  function closeScene(){
    if(record()?.phase!=="done")return;
    if(!record().historyVerified&&W().repairLightOnboardingHistory().kind!=="saved"){
      clearDelivery();displayStatus("Бой сохранён. Историю пока не удалось записать.",closeScene);return;
    }
    if(!hasRow("farewell")){displayStatus("Спор завершён. Райхан ещё отвечает.");syncMessages();return;}
    if(W().closeLightOnboardingScene().kind!=="saved"){
      displayStatus("Не удалось сохранить завершение знакомства.",closeScene);return;
    }
    clearTimeout(timer);clearDelivery();
    if($("mobileTabBattles")?.getAttribute("aria-expanded")==="true")$("mobileTabBattles").click();
    updatePhase();
    if(panel())panel().hidden=true;
    if($("lightObJump"))$("lightObJump").hidden=true;
    UI.renderAll?.();
    if(resumeWorld){const run=resumeWorld;resumeWorld=null;run();}
  }
  function settle(){
    if(finishing||record()?.phase!=="choosing"||!revealReady())return;
    finishing=true;
    const pending=record(),attack=pending.attack,defense=pending.defense;
    // Presentation only: leave the existing atomic settlement untouched until
    // the visible pause finishes. Reload simply restores the saved choices.
    displayStatus("Райхан думает на мгновение…");
    setTimeout(()=>{
      if(!active()||record()!==pending||pending.phase!=="choosing"||pending.attack!==attack||pending.defense!==defense||!revealReady()){
        finishing=false;
        if(active()&&record()?.phase==="choosing")displayStatus("Состояние спора изменилось. Перезагрузи игру, чтобы продолжить.",()=>root.location.reload(),"Перезагрузить");
        return;
      }
      finishSettlement();
    },1500+Math.floor(Math.random()*1001));
  }
  function finishSettlement(){
    try{
      const result=G.Conflict.settleLightOnboarding();
      if(record()?.phase==="done")closeScene();
      else if(result?.requiresRecovery===true||["checkpoint_failed","checkpoint_conflict","checkpoint_unavailable","training_strategy_unavailable","training_not_ready"].includes(result?.reason)){
        clearDelivery();
        const message=result.reason==="checkpoint_conflict"?"Игра открылась в другой вкладке или сохранение изменилось. Перезагрузи эту страницу, чтобы восстановить последнюю подтверждённую игру.":"Не удалось завершить спор. Перезагрузи игру и восстанови последнее подтверждённое состояние.";
        const reason=["checkpoint_failed","checkpoint_conflict","checkpoint_unavailable","training_existing_battle","training_strategy_unavailable","training_not_ready","settlement_rank_unavailable","choose_both","not_pending","training_start_exception","training_settlement_exception"].includes(result?.reason)?result.reason:"training_recovery";
        displayStatus(message+" ("+reason+")",()=>root.location.reload(),"Перезагрузить");
      }else if(!result?.ok){
        const reason=["training_mode_unavailable","training_legacy_pending","security_blocked","no_points","cooldown","training_start_failed","territory_mismatch","not_eligible"].includes(result?.reason)?result.reason:"training_start_failed";
        displayStatus("Не удалось завершить спор. ("+reason+")",renderChoices);
      }
    }catch(_){
      clearDelivery();
      displayStatus("Не удалось завершить спор. Перезагрузи игру и восстанови последнее подтверждённое состояние. (training_recovery)",()=>root.location.reload(),"Перезагрузить");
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
    if(record().phase==="done")closeScene();
    else {
      if(record().phase==="greeting")chatFocusChanged();
      else if(record().phase==="choosing")renderChoices();
      syncMessages();
    }
    return true;
  }
  G.LightOnboardingUI=Object.freeze({active,canChallenge,handleReply,beginChallenge,resume,chatFocusChanged});
})(window);
