/* One-time contextual lessons after the real local light onboarding.
   No additional battle, conversation, economic effect or signed-mode action. */
(function(root){
"use strict";
const G=root.Game=root.Game||{};
const outcomes=Object.freeze({
 win:"Ты выиграл самостоятельный спор. Дальше решает твой ход, а не готовая победа.",
 lose:"Ты проиграл самостоятельный спор. Это обычная игра: результат зависит от ходов обеих сторон.",
 draw:"Спор завершился ничьей. В обычной игре заранее заданной победы нет."
});
const captions=Object.freeze({
 privateChat:"Личка видна только тебе и собеседнику. Ответ может прийти позже.",
 sticker:"Стикеры — ещё один способ общения. Они не дают боевого преимущества.",
 authored:"Своя реплика — это твоё высказывание. Судьи учитывают выбранные приёмы и свои предпочтения; смысл текста отдельно не оценивается.",
 crowdParticipant:"Толпа решает спор по действующим правилам. Ты участник: голоса других влияют на итог.",
 crowdViewer:"Ты зритель. Можешь голосовать или воздержаться; действующая стоимость видна перед голосом.",
 colorY:"Жёлтый цвет — один из уровней влияния. Цвет не решает спор автоматически.",
 colorO:"Оранжевый цвет отличается силой влияния. Тактика и допустимость пары всё равно важны.",
 colorR:"Красный цвет — высокий уровень влияния. Соперники встречаются только по действующим правилам."
});
const keys=new Set(["firstBattle",...Object.keys(captions)]);
const valueOK=(k,v)=>keys.has(k)&&(k==="firstBattle"?Object.hasOwn(outcomes,v):v===true);
function validRecord(record){
 if(!record||!record.learned||typeof record.learned!=="object"||Array.isArray(record.learned)||
    !Object.entries(record.learned).every(([k,v])=>valueOK(k,v)))return false;
 if(record.version===1)return Object.keys(record).length===2;
 const proof=record.firstBattleProof;
 return record.version===2&&Object.keys(record).length===3&&proof&&Object.keys(proof).length===3&&
   typeof proof.battleId==="string"&&proof.battleId.length>0&&typeof proof.opponentId==="string"&&proof.opponentId.length>0&&
   Object.hasOwn(outcomes,proof.result)&&record.learned.firstBattle===proof.result;
}
let pending=[],tracking=null;
function eligible(){
 const S=G.__S;
 return !!S?.progress?.lightOnboarding?.sceneClosed&&
 (S.flags?.started===true||S.isStarted===true)&&S.flags?.stage715Demo!==true&&
 G.SocialConfig?.read?.()?.reason==="FLAG_OFF"&&G.SocialConfig?.read?.()?.enabled===false&&G.OrdinaryProgressMode!=="server-owned"&&G.Stage715Demo?.isActive?.()!==true;
}
function resetOwner(){
 const S=G.__S,owner=S?.me?.name;
 if(tracking?.state!==S||tracking?.owner!==owner){tracking={state:S,owner,firstId:null};pending=[];}
 return tracking;
}
function stage(key,value=true){
 if(!eligible()||!valueOK(key,value))return false;
 const S=G.__S;
 resetOwner();
 if(S.progress.miniOnboarding===undefined)S.progress.miniOnboarding={version:1,learned:{}};
 const r=S.progress.miniOnboarding;
 if(!validRecord(r)||Object.hasOwn(r.learned,key))return false;
 r.learned[key]=value;
 pending.push({key,value});
 return true;
}
function observe(key,value=true){
 if(!stage(key,value))return false;
 // The established checkpoint owner determines whether the event can be saved.
 // Pending work never forces a save or opens a new game action.
 G.OrdinaryWorld?.captureConfirmed?.();
 return true;
}
function ordinaryBattle(b){
 const S=G.__S,op=S?.players?.[b?.opponentId];
 return eligible()&&typeof b?.id==="string"&&b.id.length>0&&
 S.battles?.some(x=>x===b)&&op?.npc===true&&op.role==="crowd"&&
 b.opponentId!==G.LightOnboardingState?.ID&&b.meta?.stage715OlegEscape!==true;
}
function noteBattleStart(b){
 if(!ordinaryBattle(b)||b.resolved||b.finished)return;
 const t=resetOwner();
 if(!t.firstId)t.firstId=b.id;
}
function stageBattleResult(b){
 if(!ordinaryBattle(b)||b.localDraftMode!=="two-role-v1"||!b.finished||!b.resolved||b.status!=="finished"||!Object.hasOwn(outcomes,b.result))return false;
 const t=resetOwner();
 // The first accepted ordinary dispute owns this lesson; an earlier pending
 // dispute may still resolve after a later one. Never expose its hidden info.
 if(t.firstId&&t.firstId!==b.id&&G.__S.battles.some(x=>x.id===t.firstId&&!x.finished))return false;
 if(!stage("firstBattle",b.result))return false;
 const old=G.__S.progress.miniOnboarding;
 G.__S.progress.miniOnboarding={version:2,learned:old.learned,firstBattleProof:{battleId:b.id,opponentId:b.opponentId,result:b.result}};
 return true;
}
// An existing native local DM only, not an empty tab, system row or forged
// player message. The active private surface is checked by its real renderer.
function incomingOrdinaryDm(peerId,row){
 const S=G.__S,p=S?.players?.[peerId];
 return eligible()&&p?.id===peerId&&p.npc===true&&p.role==="crowd"&&peerId!==G.LightOnboardingState?.ID&&
   S.dm?.logs?.[peerId]?.includes(row)&&row?.playerId===peerId&&row.name===p.name&&
   row.isSystem===false&&typeof row.id==="string"&&row.id.length>0&&
   Number.isSafeInteger(row.timeMs)&&typeof row.text==="string"&&row.text.trim().length>0&&
   G.OrdinaryStickers?.savedIncomingDm?.(row,S.me.name,p)===true;
}
function noteIncomingDm(peerId,row){
 const dm=G.__S?.dm;
 if(dm?.open!==true||dm.trophyOpen===true||dm.activeId!==peerId||!incomingOrdinaryDm(peerId,row))return false;
 return observe("privateChat");
}
// Use only the already scheduled Sad NPC's natural DM selection. No new timer,
// forced NPC, fake message, duplicated sender or synthetic encounter.
function sadDmIntroduction(npc){
 const S=G.__S;
 if(!eligible()||npc?.id!=="npc_sad"||S.players?.[npc.id]!==npc||npc.npc!==true||npc.role!=="crowd"||
   S.progress.miniOnboarding?.learned?.privateChat===true||Object.entries(S.dm?.logs||{}).some(([id,rows])=>S.players?.[id]?.npc===true&&S.players[id].role==="crowd"&&rows?.some(row=>row?.isSystem!==true&&(row.playerId===id||row.from===S.players[id].name||row.from===S.me.name)))||
   !S.battles?.some(b=>ordinaryBattle(b)&&b.opponentId===npc.id&&b.localDraftMode==="two-role-v1"&&b.resolved===true&&b.finished===true&&b.status==="finished"))return null;
 return "неохота при всех выяснять всякое. тут можно нормально поговорить";
}
function noteRevealed(b){
 if(!ordinaryBattle(b)||b.localDraftMode!=="two-role-v1"||!b.localDraftExchange)return false;
 const turn=b.localDraftExchange,ranks=turn.actorRanks;
 let changed=false;
 if(turn.authoredText===true)changed=stage("authored")||changed;
 const k=({y:"colorY",o:"colorO",r:"colorR"})[ranks?.npc];
 if(k)changed=stage(k)||changed;
 if(changed)G.OrdinaryWorld?.captureConfirmed?.();
 return changed;
}
// Optional editor cue: confirmed-world UI receipt, never authored completion.
function authoredCueAvailable(b){
 if(!ordinaryBattle(b)||b.localDraftMode!=="two-role-v1"||b.localDraftExchange||b.resolved||b.finished)return false;
 const scope=guideScope(),record=scope?G.OrdinaryWorld?.miniSavedLessons?.():null;
 const live=G.__S?.progress?.miniOnboarding;
 return !!scope&&(!live||(validRecord(live)&&live.learned.authored!==true))&&
   (!record||(validRecord(record)&&record.learned.authored!==true));
}
function authoredCueDismissed(b){
 if(!authoredCueAvailable(b))return true;
 const scope=guideScope();if(!scope)return true;
 if(resetOwner().dismissedAuthoredScope===scope)return true;
 try{return root.localStorage.getItem(scope+":cue:authored-editor")==="1";}catch(_){return true;}
}
function dismissAuthoredCue(b){
 if(!authoredCueAvailable(b))return false;
 const scope=guideScope();if(!scope)return false;
 resetOwner().dismissedAuthoredScope=scope;
 try{
  const key=scope+":cue:authored-editor";
  root.localStorage.setItem(key,"1");
  return root.localStorage.getItem(key)==="1";
 }catch(_){return false;}
}
// Crowd is learned while the real vote is open. Its separate, typed UI
// receipt is bound to the confirmed tutorial world, never an economic effect.
const guideRoles=Object.freeze(["crowdParticipant","crowdViewer"]);
const guideCopy=Object.freeze({
 crowdParticipant:"Если спор дошёл до толпы, зрители голосуют за одну из сторон. Ты участник, за себя не голосуешь; итог определяют реальные голоса.",
 crowdViewer:"Ты можешь отдать один голос за сторону или воздержаться. Стоимость видна в карточке перед выбором. Голос влияет на итог настоящего спора."
});
function guideScope(){return eligible()?G.OrdinaryWorld?.miniGuideScope?.():null;}
function guideReceipts(){
 const scope=guideScope();if(!scope)return [];
 try{return guideRoles.filter(role=>root.localStorage.getItem(scope+":"+role)==="1");}catch(_){return [];}
}
function renderGuidePair(d,host,boxHost,buttonId,boxId,roles,before){
 if(!host||!boxHost)return;
 let button=d.getElementById(buttonId),box=d.getElementById(boxId);
 if(!roles.length){button?.remove();box?.remove();return;}
 if(!button){
  button=d.createElement("button");button.id=buttonId;button.type="button";button.className="btn";
  button.textContent="Райхан · подсказка";button.style.cssText="min-height:44px;max-width:100%;font-size:12px;";
  button.setAttribute("aria-controls",boxId);button.setAttribute("aria-expanded","false");
  button.addEventListener("click",ev=>{ev.stopPropagation();const msg=d.getElementById(boxId);if(!msg)return;
   msg.hidden=!msg.hidden;button.setAttribute("aria-expanded",String(!msg.hidden));
  });
  host.append(button);
 }
 if(!box){
  box=d.createElement("section");box.id=boxId;box.hidden=true;box.style.cssText="padding:8px;border:1px solid currentColor;border-radius:8px;white-space:pre-line;overflow-wrap:anywhere;";
  box.setAttribute("role","region");box.setAttribute("aria-label","Личная учебная подсказка Райхана");
  if(before)boxHost.insertBefore(box,before);else boxHost.append(box);
 }
 box.textContent=roles.map(k=>"Райхан: "+guideCopy[k]).join("\n\n");
}
function renderGuide(){
 if(!root.document)return;
 const d=root.document,header=d.getElementById("dmHeader"),log=d.getElementById("dmLog"),empty=d.getElementById("mobileDmEmpty");
 const roles=guideReceipts();
 // Both full and empty private surfaces are visible at phone width. The
 // independent receipt is never inserted into dm.logs or ordinary tabs.
 renderGuidePair(d,header,log?.parentNode,"miniObGuideButton","miniObGuideMessage",roles,log);
 if(empty){
  empty.classList?.toggle("miniObGuideAvailable",roles.length>0);
  const label=d.getElementById("mobileDmEmptyLabel");
  if(label)label.hidden=roles.length>0;
  renderGuidePair(d,empty,empty,"miniObGuideEmptyButton","miniObGuideEmptyMessage",roles,null);
 }
}
function recordCrowdGuide(role){
 const scope=guideScope();if(!scope||!guideRoles.includes(role))return false;
 try{
  const key=scope+":"+role,prior=root.localStorage.getItem(key);
  if(prior!==null)return false;
  root.localStorage.setItem(key,"1");
  if(root.localStorage.getItem(key)!=="1")return false;
 }catch(_){return false;}
 renderGuide();
 return true;
}
function noteCrowdParticipant(b){
 if(!ordinaryBattle(b)||b.localDraftMode!=="two-role-v1"||b.status!=="crowd"||
    b.crowd?.ordinaryLocalBallot!==true||b.crowd.decided===true||!b.localDraftExchange)return false;
 return recordCrowdGuide("crowdParticipant");
}
function noteCrowdViewer(e){
 const S=G.__S,a=S?.players?.[e?.aId],b=S?.players?.[e?.bId];
 if(!eligible()||!S.events?.some(x=>x===e)||e.canonicalNpcRound!==true||e.state!=="open"||
    e.closed===true||e.crowd?.decided===true||a?.npc!==true||a.role!=="crowd"||b?.npc!==true||b.role!=="crowd"||
    a.id===b.id||a.id===G.LightOnboardingState?.ID||b.id===G.LightOnboardingState?.ID)return false;
 return recordCrowdGuide("crowdViewer");
}
function renderSavedLessons(){
 if(!root.document)return;
 const d=root.document,host=d.getElementById("chatHeader"),scope=guideScope(),record=G.OrdinaryWorld?.miniSavedLessons?.();
 if(!host?.parentNode)return;
 let notice=d.getElementById("miniObNotice");
 if(!scope||!validRecord(record)){notice?.remove();return;}
 if(notice&&notice.__miniScope!==scope){notice.remove();notice=null;}
 let items;
 try{items=Object.entries(record.learned).filter(([k])=>!guideRoles.includes(k)&&root.localStorage.getItem(scope+":seen:"+k)!=="1");}
 catch(_){return;}
 if(!items.length){notice?.remove();return;}
 if(!notice){
  notice=d.createElement("section");notice.id="miniObNotice";notice.__miniScope=scope;
  notice.style.cssText="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;margin:2px 0;border:1px solid currentColor;border-radius:8px;font-size:14px;line-height:1.35;";
  const body=d.createElement("div");body.id="miniObNoticeText";body.style.cssText="flex:1;min-width:0;white-space:pre-line;overflow-wrap:anywhere;";
  body.setAttribute("role","status");body.setAttribute("aria-live","polite");
  const close=d.createElement("button");close.type="button";close.className="btn";close.textContent="×";close.setAttribute("aria-label","Закрыть подсказку");close.style.cssText="min-width:44px;min-height:44px;flex:none;";
  close.addEventListener("click",()=>{const curr=guideScope(),saved=G.OrdinaryWorld?.miniSavedLessons?.();if(!curr||curr!==scope||!validRecord(saved))return;
   try{for(const k of Object.keys(saved.learned))if(!guideRoles.includes(k))root.localStorage.setItem(curr+":seen:"+k,"1");}catch(_){return;}
   renderSavedLessons();
  });
  notice.append(body,close);host.parentNode.insertBefore(notice,host.nextSibling);
 }
 const body=d.getElementById("miniObNoticeText");
 if(body){const txt=items.map(([k,v])=>{
  if(k!=="firstBattle")return captions[k];
  const direct=G.OrdinaryWorld?.miniSavedFirstBattleMoney?.();
  const crowd=direct?null:G.OrdinaryWorld?.miniSavedFirstBattleCrowdMoney?.();
  const money=direct||crowd;
  if(!money||!["win","lose"].includes(v))return outcomes[v];
  const lines=[];
  if(money.entry!==null)lines.push("За вызов списано: "+money.entry+" Ⓔ.");
  lines.push(v==="win"?"За победу получено: "+money.resultAmount+" Ⓔ.":"За поражение списано: "+money.resultAmount+" Ⓔ.");
  if(crowd){
   lines.push(v==="win"?"Штраф проигравшего получен: "+crowd.penaltyAmount+" Ⓔ.":"Штраф по решению толпы списан: "+crowd.penaltyAmount+" Ⓔ.");
   if(crowd.remainderAmount!==null)lines.push("Из остатка голосов получено: "+crowd.remainderAmount+" Ⓔ.");
  }
  return outcomes[v]+"\n"+lines.join(" ");
 }).join("\n");if(body.textContent!==txt)body.textContent=txt;}
}
function afterSaved(){
 if(!eligible()){pending=[];return;}
 resetOwner();
 pending=[];
 renderSavedLessons();
}
G.MiniOnboarding=Object.freeze({validRecord,stage,observe,noteBattleStart,stageBattleResult,noteIncomingDm,sadDmIntroduction,noteRevealed,authoredCueAvailable,authoredCueDismissed,dismissAuthoredCue,noteCrowdParticipant,noteCrowdViewer,renderGuide,renderSavedLessons,afterSaved});
})(window);
