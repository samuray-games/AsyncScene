// Dedicated LOCAL fixture page only. The production config and game source
// are not modified. Existing registration and device signing remain owners.
(()=>{
 'use strict';
 const button=document.getElementById('openOrdinary'),status=document.getElementById('status');
 if(location.protocol!=='https:'||location.hostname!=='localhost'||location.pathname!=='/'){status.textContent='Закрытый локальный стенд недоступен.';return;}
 const origin=location.origin, G=window.Game=window.Game||{};
 const current=()=>({enabled:true,apiOrigin:origin});
 // Existing invited entry only interacts with this local page's exact origin.
 G.SocialConfig=Object.freeze({read:current,confirmInvitedEntry(value){if(value===origin)button.disabled=false;}});
 let busy=false;
 button.addEventListener('click',async()=>{
  if(busy)return;busy=true;button.disabled=true;
  try{
   const session=await G.SocialSession.getSession(origin);if(!session?.sessionId)throw Error('SESSION_REQUIRED');
   const path='/v1/ordinary-profile',bodyText=JSON.stringify({action:'enter'});
   const headers=await G.SocialSession.signRequest({method:'POST',path,bodyText,sessionId:session.sessionId});
   const response=await fetch(origin+path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:bodyText,credentials:'omit',cache:'no-store',redirect:'error'});
   const data=await response.json(),again=await G.SocialSession.getSession(origin);
   if(!response.ok||data?.role!=='citizen'||data.ranklessFirstBattle===true||data.ordinaryProgressMode!=='server-owned'||data.ordinaryProgress?.kind!=='available'||again?.sessionId!==session.sessionId)throw Error('PROFILE_NOT_CONFIRMED');
   localStorage.setItem('asynchronia.socialBattles.v1',JSON.stringify({enabled:true,apiOrigin:origin,ordinaryPublicChat:true,ordinaryPrivateChat:true,ordinaryNetworkPanels:true,ordinaryRevisionChat:true,ordinaryMoveChat:true,...(button.dataset.fixtureNpcStickers==="true"?{ordinaryStickerChat:true,ordinaryNpcPrivateStickers:true}:{})}));
   localStorage.setItem('AsyncScene_ordinary_gameplay_mode_preference_v1','server-owned');
   location.assign(origin+'/AsyncScene/');
  }catch{status.textContent='Сетевой профиль не подтверждён.';button.disabled=false;}finally{busy=false;}
 });
 // Access to an existing, device-bound session must still pass the ordinary
 // signed profile owner before opening the game. No automatic admission.
 document.addEventListener('DOMContentLoaded',()=>void(async()=>{try{if(await G.SocialSession.getSession(origin))button.disabled=false;}catch{}})(),{once:true});
})();
