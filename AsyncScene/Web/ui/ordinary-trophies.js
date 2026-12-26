// Ordinary local private trophy presentation, derived from the already saved
// personal battle history. No server proof, new account, or automatic share.
(function(root){
  "use strict";
  const Game=root.Game=root.Game||{};
  const resultLabels=Object.freeze({win:"Победа",lose:"Поражение",draw:"Ничья"});
  function trophies(state=Game.__S){
    try{
      const h=Game.OrdinaryHistory?.forState?.(state)?.read();
      if(h?.kind!=="history"||typeof state?.me?.name!=="string"||!state.me.name)return [];
      return h.rows.map(r=>Object.freeze({id:r.id,me:state.me.name,opponent:r.npcName,result:r.result,lines:r.lines.map(v=>Object.freeze({speaker:v[0]==="me"?state.me.name:r.npcName,kind:v[1],text:v[2]}))})).reverse();
    }catch(_){return [];}
  }
  const get=id=>trophies().find(t=>t.id===id)||null;
  function shareText(t){
    return ["полЕмия · Трофей спора",t.me+" × "+t.opponent,"Итог: "+resultLabels[t.result],...t.lines.map(line=>line.speaker+" · "+line.kind+": "+line.text),"Локальная игровая история"].join("\n");
  }
  const label=t=>"🏆 Трофей спора: "+t.me+" × "+t.opponent+" · "+resultLabels[t.result];
  function validTrophy(t){
    const str=(v,n)=>typeof v==="string"&&v.length>0&&v.length<=n;
    return !!(t&&Object.keys(t).length===5&&str(t.id,128)&&str(t.me,128)&&str(t.opponent,128)&&Object.hasOwn(resultLabels,t.result)&&
      Array.isArray(t.lines)&&t.lines.length===4&&t.lines.every(l=>l&&Object.keys(l).length===3&&[t.me,t.opponent].includes(l.speaker)&&["Атака","Защита","Ответ"].includes(l.kind)&&typeof l.text==="string"&&l.text.length<=1200));
  }
  function sharedCard(message){
    const S=Game.__S,t=message?.trophyCard;
    if(!Game.OrdinaryHistory?.forState?.(S)||!validTrophy(t)||t.me!==S.me.name||message.id!==t.id+":trophy-share"||message.trophyId!==t.id||message.sourceTag!=="ordinary_trophy_share"||message.speakerId!=="me"||message.name!==t.me||message.text!==label(t))return null;
    const retained=get(t.id);
    if(retained&&JSON.stringify(retained)!==JSON.stringify(t))return null;
    return t;
  }
  function publish(id){
    const t=get(id),S=Game.__S,UI=Game.UI;
    if(!t||!UI?.pushChat||!Array.isArray(S?.chat))return {ok:false};
    const messageId=t.id+":trophy-share";
    const matching=()=>S.chat.filter(m=>m.id===messageId);
    const accepted=m=>!!sharedCard(m)&&JSON.stringify(m.trophyCard)===JSON.stringify(t);
    const before=matching();if(before.length)return {ok:before.length===1&&accepted(before[0]),existing:true};
    UI.pushChat({name:t.me,speakerId:"me",text:label(t),sourceTag:"ordinary_trophy_share",trophyId:t.id,trophyCard:JSON.parse(JSON.stringify(t)),id:messageId,preserveText:true});
    const after=matching();if(after.length!==1||!accepted(after[0]))return {ok:false};
    try{Game.OrdinaryWorld?.captureConfirmed?.();}catch(_){}
    return {ok:true};
  }
  async function shareImage(id,document=root.document){
    const t=get(id);if(!t)return {ok:false};
    return shareTrophyImage(t,document);
  }
  async function shareTrophyImage(t,document,notice="Локальная игровая история"){
    const blob=png(t,document,notice),file=typeof root.File==="function"?new root.File([blob],"polemia-trophy.png",{type:"image/png"}):null;
    const nav=root.navigator;
    if(file&&nav?.share&&nav?.canShare?.({files:[file]})){
      try{await nav.share({files:[file],title:"полЕмия · Трофей спора"});return {ok:true,kind:"shared"};}
      catch(e){if(e?.name==="AbortError")return {ok:false,kind:"cancelled"};}
    }
    const url=root.URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="polemia-trophy.png";document.body.appendChild(a);a.click();a.remove();root.setTimeout(()=>root.URL.revokeObjectURL(url),1000);
    return {ok:true,kind:"downloaded"};
  }
  function renderCard(document,t,controls=true,notice="Локальная игровая история"){
    const card=document.createElement("article");card.className="ordinaryTrophy trophy-"+t.result;card.dataset.trophyId=t.id;
    function append(parent,tag,cls,body){const e=document.createElement(tag);if(cls)e.className=cls;if(body!=null)e.textContent=body;parent.appendChild(e);return e;}
    const top=append(card,"div","ordinaryTrophyTop",null);append(top,"span","ordinaryTrophyBrand","полЕмия");append(top,"span","ordinaryTrophyLabel","ТРОФЕЙ СПОРА");
    append(card,"div","ordinaryTrophyResult",resultLabels[t.result]);
    const duel=append(card,"div","ordinaryTrophyDuel",null);append(duel,"strong","ordinaryTrophyPlayer",t.me);append(duel,"span","ordinaryTrophyVersus","×");append(duel,"strong","ordinaryTrophyOpponent",t.opponent);
    const lines=append(card,"div","ordinaryTrophyLines",null);for(const l of t.lines){const quote=append(lines,"div","ordinaryTrophyLine",null);append(quote,"span","ordinaryTrophySpeaker",l.speaker+" · "+l.kind);append(quote,"p","ordinaryTrophyQuote",l.text);}
    append(card,"small","ordinaryTrophyNotice",notice);
    if(controls){
      const actions=append(card,"div","ordinaryTrophyActions",null);
      const inChat=append(actions,"button","ordinaryTrophyAction","В чат");inChat.type="button";
      inChat.addEventListener("click",e=>{e.stopPropagation();const r=publish(t.id);inChat.textContent=r.ok?"В чате":"Не удалось";});
      const share=append(actions,"button","ordinaryTrophyAction","Поделиться");share.type="button";
      share.addEventListener("click",async e=>{e.stopPropagation();share.disabled=true;try{const r=await shareImage(t.id,document);share.textContent=r.kind==="downloaded"?"Скачать PNG":r.ok?"Готово":"Поделиться";}catch(_){share.textContent="Не удалось";}finally{share.disabled=false;}});
    }
    return card;
  }
  function png(t,document=root.document,notice="Локальная игровая история"){
    const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1350;
    const ctx=canvas.getContext("2d");if(!ctx)throw Error("trophy image unavailable");
    const accent={win:"#d7b764",lose:"#e18282",draw:"#9dc6e7"}[t.result];
    const gradient=ctx.createLinearGradient(0,0,1080,1350);gradient.addColorStop(0,"#28384c");gradient.addColorStop(1,"#121823");ctx.fillStyle=gradient;ctx.fillRect(0,0,1080,1350);
    ctx.fillStyle=accent;ctx.fillRect(0,0,1080,13);
    const text=(value,x,y,size,color="#f6f4ee",bold=false)=>{ctx.font=(bold?"700 ":"400 ")+size+"px system-ui, sans-serif";ctx.fillStyle=color;ctx.fillText(value,x,y);};
    function wrap(value,x,y,width,size,lines,color,bold=false){
      ctx.font=(bold?"700 ":"400 ")+size+"px system-ui, sans-serif";ctx.fillStyle=color;
      let rows=[],line="",cut=false;const words=String(value).replace(/\s+/g," ").trim().split(" ");
      for(let i=0;i<words.length;i++){
        let w=words[i];if(ctx.measureText(w).width>width){while(w&&ctx.measureText(w+"…").width>width)w=w.slice(0,-1);w+="…";}
        const next=line?line+" "+w:w;
        if(line&&ctx.measureText(next).width>width){rows.push(line);line=w;if(rows.length===lines){cut=true;break;}}
        else line=next;
      }
      if(line&&rows.length<lines)rows.push(line);if(cut&&rows.length){let last=rows[rows.length-1];while(last&&ctx.measureText(last+"…").width>width)last=last.slice(0,-1);rows[rows.length-1]=last+"…";}
      rows.forEach((r,i)=>ctx.fillText(r,x,y+i*Math.round(size*1.25)));return y+rows.length*Math.round(size*1.25);
    }
    text("полЕмия",70,112,52,accent,true);text("ТРОФЕЙ СПОРА",70,170,24,"#a7b6cc",true);
    text(resultLabels[t.result],70,280,85,accent,true);
    wrap(t.me+" × "+t.opponent,70,355,940,42,2,"#f6f4ee",true);
    ctx.fillStyle="#526274";ctx.fillRect(70,440,940,2);
    let y=515;
    for(const l of t.lines){text(l.kind.toUpperCase(),70,y,24,"#a7b6cc",true);y+=43;
      y=wrap(l.speaker+": "+l.text,70,y,940,32,2,"#f6f4ee")+50;}
    text("Короткая версия · "+notice,70,1275,25,"#9eacbf");
    const data=canvas.toDataURL("image/png"),raw=root.atob(data.split(",")[1]);
    return new root.Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:"image/png"});
  }
  // Derive a private trophy only from an already recognized own final view.
  // No new source of truth, storage, public feed, or inferred winner.
  function fromNetworkView(view,battleId,actorId){
    if(!view||view.battleId!==battleId||!actorId||view.participants?.self!==actorId||
       !view.participants.opponent||view.participants.opponent===actorId||
       view.phase!=="final"||view.revealed!==true||view.selfCommitted!==true||view.opponentCommitted!==true||
       !["A","B"].includes(view.selfSide)||!["A_WIN","B_WIN","DRAW"].includes(view.recognizedOutcome))return null;
    const self=view.selfSide,rival=self==="A"?"B":"A",me=view.participantNames?.self,opponent=view.participantNames?.opponent;
    const result=view.recognizedOutcome==="DRAW"?"draw":view.recognizedOutcome===self+"_WIN"?"win":"lose";
    const order=view.npcInitiated===true?[[rival,"attack",opponent],[self,"defense",me],[self,"attack",me],[rival,"defense",opponent]]:[[self,"attack",me],[rival,"defense",opponent],[rival,"attack",opponent],[self,"defense",me]];
    const lines=order.map(([side,channel,speaker])=>({
      speaker,kind:channel==="attack"?"Атака":"Защита",text:view.committedTexts?.[side]?.[channel]?.text
    }));
    const t={id:battleId,me,opponent,result,lines};
    return validTrophy(t)?Object.freeze({...t,lines:Object.freeze(lines.map(Object.freeze))}):null;
  }
  // Explicit public-share PREVIEW only. Never sends or treats local fields as
  // server proof; the future ordinary message owner must derive the same shape
  // from an actual saved result before publishing. No debate text is included.
  function publicSummaryPreview(t){
    if(!validTrophy(t))return null;
    return Object.freeze({id:t.id,me:t.me,opponent:t.opponent,result:t.result,lines:Object.freeze([])});
  }
  function validPublicSummary(t){
    const str=(v,n)=>typeof v==="string"&&v.length>0&&v.length<=n;
    return !!(t&&Object.keys(t).sort().join(",")==="id,lines,me,opponent,result"&&str(t.id,128)&&str(t.me,128)&&str(t.opponent,128)&&Object.hasOwn(resultLabels,t.result)&&Array.isArray(t.lines)&&t.lines.length===0);
  }
  function renderPublicSummaryPreview(document,t){
    return validPublicSummary(t)?renderCard(document,t,false,"Предпросмотр · без реплик спора"):null;
  }
  function publicMessageSummary(message){
    const c=message?.content;
    if(message?.kind!=="trophy"||message.channel!=="public"||message.state!=="active"||message.revision!==1||!c||
      Object.keys(c).sort().join(",")!=="id,me,opponent,result"||message.authorDisplayName!==c.me)return null;
    const t={...c,lines:[]};return validPublicSummary(t)?Object.freeze({...t,lines:Object.freeze([])}):null;
  }
  function renderPublishedSummary(document,t){return validPublicSummary(t)?renderCard(document,t,false,"Подтверждённая сетевая история · кратко"):null;}
  function renderNetworkCard(document,t,current,sendPublic=null){
    if(!validTrophy(t))return null;
    const notice="Подтверждённая сетевая история",card=renderCard(document,t,false,notice);
    const actions=document.createElement("div");actions.className="ordinaryTrophyActions";
    const share=document.createElement("button");share.type="button";share.className="ordinaryTrophyAction";share.textContent="Поделиться";
    share.addEventListener("click",async e=>{
      e.stopPropagation();if(!current())return;share.disabled=true;
      try{const r=await shareTrophyImage(t,document,notice);if(current())share.textContent=r.kind==="downloaded"?"Скачать PNG":r.ok?"Готово":"Поделиться";}
      catch(_){if(current())share.textContent="Не удалось";}finally{if(current())share.disabled=false;}
    });
    actions.appendChild(share);
    if(typeof sendPublic==="function"){
      const publish=document.createElement("button");publish.type="button";publish.className="ordinaryTrophyAction";publish.textContent="В чат";
      let preview=null,submitting=false,published=false;
      publish.addEventListener("click",e=>{
        e.stopPropagation();if(!current()||preview||published)return;
        const summary=publicSummaryPreview(t);if(!summary)return;
        preview=document.createElement("section");preview.className="ordinaryTrophySharePreview";
        const image=renderPublicSummaryPreview(document,summary);if(!image){preview=null;return;}preview.appendChild(image);
        const confirm=document.createElement("button");confirm.type="button";confirm.className="ordinaryTrophyAction";confirm.textContent="Подтвердить публикацию";
        const cancel=document.createElement("button");cancel.type="button";cancel.className="ordinaryTrophyAction";cancel.textContent="Отмена";
        const status=document.createElement("small");status.setAttribute("role","status");
        cancel.addEventListener("click",e=>{e.stopPropagation();if(submitting)return;preview.remove();preview=null;publish.disabled=false;});
        confirm.addEventListener("click",async e=>{
          e.stopPropagation();if(!current()||submitting||published)return;submitting=true;confirm.disabled=true;cancel.disabled=true;
          try{if(!await sendPublic(summary))throw Error("TROPHY_ACK");if(current()){published=true;preview.remove();preview=null;publish.textContent="В чате";publish.disabled=true;}}
          catch(_){if(current()){status.textContent="Не удалось подтвердить отправку. Повтори.";confirm.disabled=false;cancel.disabled=false;}}
          finally{submitting=false;}
        });
        preview.appendChild(confirm);preview.appendChild(cancel);preview.appendChild(status);publish.disabled=true;card.appendChild(preview);
      });actions.appendChild(publish);
    }
    card.appendChild(actions);return card;
  }
  function eligible(state=Game.__S){return !!Game.OrdinaryHistory?.forState?.(state);}
  function restoreDmChrome(document=root.document){
    for(const id of ["dmInputRow","dmExtraRow","teachPanel","dmActions"]){document?.getElementById?.(id)?.classList.remove("ordinaryTrophyHidden");}
    const box=document?.getElementById?.("dmLog");if(box?.dataset.trophyRows!==undefined)delete box.dataset.trophyRows;
  }
  function renderInbox(document=root.document,box=document?.getElementById?.("dmLog")){
    const S=Game.__S;if(!box||!S?.dm?.trophyOpen||!eligible(S))return false;
    const title=document.getElementById("dmTitle");if(title)title.textContent="Личка: Трофеи · Система";
    for(const id of ["dmInputRow","dmExtraRow","teachPanel","dmActions"]){document.getElementById(id)?.classList.add("ordinaryTrophyHidden");}
    const rows=trophies(),key=JSON.stringify([rows.map(r=>r.id),S.dm.activeId||null]);
    if(box.dataset.trophyRows===key)return true;
    box.replaceChildren();box.dataset.trophyRows=key;
    const back=document.createElement("button");back.type="button";back.className="ordinaryTrophyAction ordinaryTrophyExit";back.textContent=S.dm.activeId?"К переписке":"Закрыть трофеи";
    back.addEventListener("click",()=>{S.dm.trophyOpen=false;restoreDmChrome(document);if(!S.dm.activeId)Game.UI?.closeDM?.();else{Game.UI?.renderDM?.();Game.UI?.requestRenderAll?.();}});box.appendChild(back);
    if(!rows.length){const empty=document.createElement("p");empty.textContent="Здесь появятся карточки твоих завершённых споров.";box.appendChild(empty);}
    for(const t of rows)box.appendChild(renderCard(document,t));
    return true;
  }
  function refresh(document=root.document){
    const S=Game.__S,isEligible=eligible(S),rows=isEligible?trophies():[];
    for(const id of ["ordinaryTrophyInboxBtn","ordinaryTrophyDmBtn"]){const b=document?.getElementById?.(id);if(b){b.hidden=!isEligible;b.textContent="🏆 Трофеи"+(rows.length?" · "+rows.length:"");b.onclick=e=>{e.stopPropagation();openInbox(document);};}}
    if(S?.dm?.trophyOpen&&S.dm.open&&isEligible)renderInbox(document);
  }
  function openInbox(document=root.document){
    const S=Game.__S;if(!eligible(S))return false;
    S.dm=S.dm||{open:false,openIds:[],activeId:null,logs:{}};S.dm.trophyOpen=true;S.dm.open=true;
    const block=document?.getElementById?.("dmBlock");block?.classList.remove("hidden");
    Game.UI?.setPanelSize?.("dm","medium");Game.UI?.selectMobilePanel?.("dm");
    // A restored layout can run its ordinary closed-DM renderer while panel
    // selection changes. Reassert only this explicit system-inbox view.
    S.dm.trophyOpen=true;S.dm.open=true;block?.classList.remove("hidden");
    Game.UI?.renderDM?.();Game.UI?.requestRenderAll?.();return true;
  }
  function bind(document=root.document){refresh(document);}
  Game.OrdinaryTrophies=Object.freeze({list:trophies,get,sharedCard,renderCard,shareText,png,publish,shareImage,refresh,eligible,renderInbox,restoreDmChrome,openInbox,fromNetworkView,renderNetworkCard,publicSummaryPreview,renderPublicSummaryPreview,publicMessageSummary,renderPublishedSummary});
  if(root.document?.readyState==="loading")root.addEventListener?.("DOMContentLoaded",()=>bind());else bind();
})(window);
