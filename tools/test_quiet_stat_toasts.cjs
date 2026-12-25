const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const profiles=['boomer','genX','millennial','zoomer','alpha'];
const ordinary={
 points:['money_received','money_spent','money_changed_positive','money_changed_negative','income_event','expense_event','economy_neutral','poverty_state','rich_state'],
 rep:['reputation_increased','reputation_decreased','reputation_unchanged','reputation_high','reputation_low','reputation_recovered','reputation_damaged']
};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
  for(const tree of ['docs','AsyncScene/Web']){
   for(const profile of profiles){
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.setContent('<style>body{margin:0}.statToast{position:fixed;padding:5px}#balance{height:50px;display:flex;gap:8px}#chatLog{height:600px;width:390px} .statIcon{display:inline-block}</style><div id="app"><div id="topBar"><div id="balance">'+['points','rep','influence','wins'].map(k=>'<span data-profile-stat="'+k+'"><b class="statIcon">'+k+'</b><span class="statValue">10</span></span>').join('')+'</div></div><div id="chatLog"></div><div id="chatInput"></div></div>');
    await page.evaluate(profile=>{
     const text={};for(const p of ['boomer','genX','millennial','zoomer','alpha'])text[p]={};
     window.Game={Data:{UI_PROFILE:profile,getUiProfile(){return this.UI_PROFILE},TEXTS:text},
       UI:{getStatAnchor(kind){return document.querySelector('[data-profile-stat="'+kind+'"] .statIcon')}},
       System:{profileText(){return ''},say(){return ''},deliveryPolicy(kind,code){return {toast:true,statKind:'points',kind,code}}},Util:{},__S:{me:{points:10,rep:10,influence:10,wins:10}},__DEV:{}};
    },profile);
    await page.addScriptTag({path:path.resolve(process.env.TOAST_SOURCE_DIR||'.',tree,'ui','ui-profile-visual-tone-repair.js')});
    assert.equal(await page.evaluate(()=>!!Game.UI.showStatToast?.__stage6UnifiedToastV4),true,'actual unified owner installed');
    await page.evaluate(keys=>{
     for(const [kind,list] of Object.entries(keys)){
      Game.UI.emitStatDelta(kind,2);
      Game.UI.emitStatDelta(kind,-1);
      for(const key of list) Game.UI.showStatToast(kind,Game.System.profileText(key,{X:2}));
     }
    },ordinary);
    await page.waitForTimeout(160);
    const quiet=await page.evaluate(()=>({
     deltaPoints:!!document.getElementById('stage6DeltaToast_points'),
     deltaRep:!!document.getElementById('stage6DeltaToast_rep'),
     unified:!!document.getElementById('stage6UnifiedStatToast'),
     points:Game.__S.me.points,rep:Game.__S.me.rep
    }));
    assert.deepEqual(quiet,{deltaPoints:false,deltaRep:false,unified:false,points:10,rep:10},tree+' '+profile+' routine');
    const warnings=await page.evaluate(()=>{
     const a=Game.System.profileText('not_enough_money'),b=Game.System.profileText('not_enough_stars'),c=Game.System.profileText('generic_error'),d=Game.System.profileText('reward_received');
     const routed=Game.System.deliver('errors','insufficientPoints',{}).text,escape=Game.System.deliver('warnings','escapeNeedsPoints',{}).text,paid=Game.System.deliver('notifications','escapeVoteCost',{escapeCost:2}).text;
     Game.UI.showStatToast('points',a);Game.UI.showStatToast('rep',b);Game.UI.showStatToast('points',c);Game.UI.showStatToast('points',d);
     Game.UI.emitStatDelta('influence',1);Game.UI.emitStatDelta('wins',1);
     return [a,b,c,d,routed,escape,paid];
    });
    await page.waitForTimeout(160);
    const visible=await page.evaluate(()=>({text:document.getElementById('stage6UnifiedStatToast')?.textContent,
      influence:!!document.getElementById('stage6DeltaToast_influence'),wins:!!document.getElementById('stage6DeltaToast_wins')}));
    assert.ok(visible.text,tree+' '+profile+' important message');
    for(const [index,message] of warnings.entries()){const shown=index===1?message.split('⭐').join('').trim():message;assert.ok(visible.text.includes(shown),tree+' '+profile+' missing '+shown+' => '+visible.text);}
    assert.ok(visible.influence && visible.wins,tree+' '+profile+' preserve non-economy delta');
    assert.deepEqual(errors,[],tree+' '+profile+' errors');
    console.log(tree+' '+profile+' QUIET_ROUTINE_STAT_TOASTS_PASS');
    await page.close();
   }
  }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
