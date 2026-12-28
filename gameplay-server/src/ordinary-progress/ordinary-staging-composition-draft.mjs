// Explicit disposable fictional staging composition. Never imported by the
// production owner entrypoint. No real identity provision, grants, deployment,
// live DB or default route: all inputs are provided by the trusted test owner.
import {createGameplayWorker,prepareSignedChatCommitForWorker,prepareSignedChatBattleReadForWorker,prepareNativeChatCatalogForWorker} from '../worker.js';
import {createSignedSpectatorVoteHandler} from '../../production/signed-spectator-ballot-store.mjs';
import {playerLine} from '../../production/first-battle-existing-lines.mjs';
import {createOrdinarySpectatorResultDraft,createOrdinarySpectatorNamesDraft,createOrdinarySpectatorDialogueDraft} from './ordinary-spectator-result-draft.mjs';
import {createOrdinaryProfileAdmissionDraft} from './ordinary-profile-admission-draft.mjs';
import {createOrdinaryChallengeDraft} from './ordinary-challenge-draft.mjs';
import {createOrdinaryIncomingNpcDraft} from './ordinary-incoming-npc-draft.mjs';
import {createOrdinarySignedStartupDraft} from './ordinary-signed-startup-draft.mjs';
import {ordinarySignedBattleLoader} from './ordinary-signed-move-draft.mjs';
import {createOrdinaryScopedBattlePersistence} from './ordinary-scoped-battle-persistence.mjs';
import {registerScopedOrdinaryFixture} from './ordinary-joint-draft.local.mjs';
import {createOrdinaryPublicChatDraft} from './ordinary-public-chat-draft.mjs';
import {createOrdinaryPrivateChatDraft} from './ordinary-private-chat-draft.mjs';
import {createOrdinaryMessageRevisionDraft} from './ordinary-message-revision-draft.mjs';
import {createOrdinaryMessageMoveDraft} from './ordinary-message-move-draft.mjs';
import {createOrdinaryNpcCardHistoryDraft} from './ordinary-npc-card-history-draft.mjs';
import {createOrdinaryEventHistoryDraft} from './ordinary-event-history-draft.mjs';
import {createOrdinaryNpcWitnessFactDraft} from './ordinary-npc-memory-draft.mjs';
import {createOrdinaryNpcPairMemoryDraft,createOrdinaryNpcRelationshipDraft} from './ordinary-npc-relationship-draft.mjs';
import {createOrdinaryNpcDirectRoundDraft,createOrdinaryNpcOpponentDraft,createOrdinaryNpcEventCloseDraft,createOrdinaryNpcCycleOnceDraft} from './ordinary-npc-direct-round-draft.mjs';
import {createOrdinaryPlayerNpcReadyDraft} from './ordinary-player-npc-ready-draft.mjs';
import {createOrdinaryRepeatViewerEffect} from './ordinary-repeat-viewer-effect-draft.mjs';

export function createOrdinaryStagingCompositionDraft({env,fixturePeople,now,checkPair,buildGenesis,isOrdinaryPairAvailable,
 namedJudgeRoster,config,mixed=false,repeatVoter=false,publicChat=false,privateChat=false,revisionChat=false,moveChat=false,typedTrophies=false,npcPublicHistory=false,playerNpcDraft=false,playerNpcReadyDraft=false,playerNpcVoteDraft=false,allowAdjacentNpcOutgoing=false,playerNpcIncomingDraft=false,pickNpcReady=null,humanPairCooldown=false,combinedPaidVotes=false,npcPrivateReplies=false,npcPrivateStickers=false}={}){
 if(env?.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||!env.DB||!Array.isArray(fixturePeople)||fixturePeople.length<2||
  !fixturePeople.every(x=>x?.role==='citizen'&&typeof x.personId==='string'&&typeof x.displayName==='string'&&x.displayName.startsWith('Fictional '))||
  new Set(fixturePeople.map(x=>x.personId)).size!==fixturePeople.length||
  [now,checkPair,buildGenesis,isOrdinaryPairAvailable].some(x=>typeof x!=='function')||!Array.isArray(namedJudgeRoster)||repeatVoter&&!mixed||privateChat&&!publicChat||revisionChat&&!privateChat||moveChat&&!revisionChat||typedTrophies&&(!publicChat||!privateChat))
  throw TypeError('Explicit fictional staging composition required');
 if(npcPrivateReplies===true&&(!publicChat||!privateChat||playerNpcVoteDraft!==true))throw TypeError('Complete typed fictional private NPC reply fixture required');
 if(playerNpcVoteDraft===true&&(playerNpcReadyDraft!==true||mixed&&!combinedPaidVotes))throw TypeError("Isolated seven-NPC paid vote fixture required");
 if(combinedPaidVotes===true&&(!mixed||!playerNpcVoteDraft))throw TypeError("Combined fixture requires both existing game modes");
 if(npcPrivateStickers===true&&(npcPrivateReplies!==true||playerNpcDraft!==true))throw TypeError('Complete fictional NPC private contact required');
 if(playerNpcIncomingDraft===true&&playerNpcVoteDraft!==true)throw TypeError('Complete typed ordinary incoming fixture required');
 if(playerNpcReadyDraft===true&&playerNpcDraft!==true)throw TypeError("Typed NPC fixture required");
 if(allowAdjacentNpcOutgoing===true&&playerNpcVoteDraft!==true)throw TypeError("Complete typed NPC fixture required for adjacent outgoing");
 const db=env.DB,origin=env.ALLOWED_ORIGIN,approvedSettings={maxClockSkewMs:Number(env.SIGNED_VOTE_MAX_CLOCK_SKEW_MS),maxBodyBytes:Number(env.SIGNED_VOTE_MAX_BODY_BYTES)};
 if(typeof origin!=='string'||new URL(origin).origin!==origin||env.SIGNED_VOTE_API_ORIGIN!==origin)throw TypeError('Exact staging origin required');
 const people=new Map(fixturePeople.map(x=>[x.personId,Object.freeze({...x})]));
 const ordinaryNpcRoster=playerNpcDraft===true?namedJudgeRoster:null;
 const args={db,expectedDestinationOrigin:origin,approvedSettings,now,resolveOrdinaryAdmission:id=>people.get(id),isOrdinaryPairAvailable,checkPair,ordinaryNpcRoster,allowAdjacentNpcOutgoing,humanPairCooldown};
 const profile=createOrdinaryProfileAdmissionDraft({...args,readOrdinaryStartup:createOrdinarySignedStartupDraft(args).read});
 const prepareNpcTurn=playerNpcReadyDraft===true?createOrdinaryPlayerNpcReadyDraft({db,now,...(pickNpcReady?{pick:pickNpcReady}:{})}):null;
 const challenge=createOrdinaryChallengeDraft({...args,prepareNpcTurn,ensureCatalog:prepareNativeChatCatalogForWorker(env,playerLine,{allowTypedOrdinaryNpc:playerNpcDraft===true}),buildGenesis});
 const incoming=playerNpcIncomingDraft===true?createOrdinaryIncomingNpcDraft({...args,prepareNpcTurn,ensureCatalog:prepareNativeChatCatalogForWorker(env,playerLine,{allowTypedOrdinaryNpc:true}),buildGenesis}):null;
 const loader=ordinarySignedBattleLoader(args.resolveOrdinaryAdmission,ordinaryNpcRoster);
 const pub=publicChat?createOrdinaryPublicChatDraft({...args,revisionReads:revisionChat,typedTrophies,includeTypedPlayerNpc:playerNpcReadyDraft===true,npcPrivateReplies}):null;
 const dm=privateChat?createOrdinaryPrivateChatDraft({...args,revisionReads:revisionChat,npcPrivateReplies,npcPrivateStickers}):null;
 const revisions=revisionChat?createOrdinaryMessageRevisionDraft(args):null;
 const move=moveChat?createOrdinaryMessageMoveDraft(args):null;
 const privateHistory=createOrdinaryEventHistoryDraft(db,{includeTypedPlayerNpc:playerNpcReadyDraft===true}),npcHistory=createOrdinaryNpcCardHistoryDraft(db);
 const readHistory=npcPublicHistory?async personId=>{
  const own=await privateHistory(personId);
  if(!people.has(personId)||!await db.prepare('SELECT person_id FROM ordinary_draft_profile_admission WHERE person_id=?').bind(personId).first())return own;
  const common=await npcHistory();
  return [...own,...common].sort((a,b)=>b.completedAt-a.completedAt||a.eventId.localeCompare(b.eventId)).slice(0,50);
 }:privateHistory;
 registerScopedOrdinaryFixture(db,createOrdinaryScopedBattlePersistence(db,config,{incomingDirection:playerNpcIncomingDraft===true}),now,{namedJudgeRoster,paidPersonal:true,paidViewerMixed:mixed,combinedPaidVotes});
 const worker=createGameplayWorker({voteClosure:{db,now,allowTypedOrdinaryNpc:playerNpcReadyDraft===true,allowTypedOrdinaryNpcVote:playerNpcVoteDraft===true},signedChatStart:profile.readOwn,signedChatBattle:challenge,
  signedChatCommit:prepareSignedChatCommitForWorker(env,now,()=>({quorum:7,durationMs:60000}),null,loader,{allowTypedOrdinaryNpc:playerNpcReadyDraft===true,allowTypedOrdinaryNpcVote:playerNpcVoteDraft===true}),
  readSignedChatBattle:prepareSignedChatBattleReadForWorker(env,now,loader),
  signedVote:createSignedSpectatorVoteHandler({...args,requireVoteWindow:true,ordinaryOnly:true,npcOnlyTypedVotes:playerNpcVoteDraft===true,
   readOrdinaryViewerResult:createOrdinarySpectatorResultDraft(db,{includeVoteId:true}),readOrdinaryViewerNames:createOrdinarySpectatorNamesDraft(db),
   readOrdinaryViewerDialogue:createOrdinarySpectatorDialogueDraft(db),readOrdinaryEventHistory:readHistory,
   ...(repeatVoter?{prepareOrdinaryViewerEffect:createOrdinaryRepeatViewerEffect(db,config)}:{})})});
 return Object.freeze({
  // One explicit fictional NPC encounter, no HTTP route or scheduler.
  selectOrdinaryNpcOpponent:createOrdinaryNpcOpponentDraft({db,roster:namedJudgeRoster}),
  runOrdinaryNpcDirectRound:createOrdinaryNpcDirectRoundDraft({db,roster:namedJudgeRoster,config,now}),
  closeOrdinaryNpcEvent:createOrdinaryNpcEventCloseDraft({db,roster:namedJudgeRoster,config,now}),
  runOrdinaryNpcCycleOnce:createOrdinaryNpcCycleOnceDraft({db,roster:namedJudgeRoster,config,now}),
  // Internal projections only; no HTTP route, posting or relationship effect.
  readOrdinaryNpcCardHistory:npcHistory,
  readOwnNpcWitnessFact:createOrdinaryNpcWitnessFactDraft(db,{includeTypedPlayerNpc:playerNpcVoteDraft===true}),
  readOwnNpcPairMemory:createOrdinaryNpcPairMemoryDraft(db),
  readOwnNpcRelationship:createOrdinaryNpcRelationshipDraft(db),
  async fetch(request,lifecycle){
   const url=new URL(request.url);
   if(url.origin!==origin)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
   const path=url.pathname;
   if(request.headers.has("authorization")||request.headers.has("cookie"))return new Response(null,{status:401,headers:{"Cache-Control":"no-store"}});
   if(path==='/v1/ordinary-profile')return profile.enter(request);
   if(path==='/v1/ordinary/npc-initiative'&&incoming)return incoming(request);
   if(path==='/v1/ordinary/public-messages'&&pub)return pub(request,npcPrivateReplies===true?lifecycle:undefined);
   if(path==='/v1/ordinary/private-messages'&&dm)return dm(request);
   if(path.startsWith('/v1/ordinary/messages/')&&path.endsWith('/move-to-dm')&&move)return move(request);
   if(path.startsWith('/v1/ordinary/messages/')&&revisions)return revisions(request);
   if(!["/v1/me","/v1/players","/v1/battles"].includes(path)&&!/^\/v1\/battles\/[0-9a-f-]{36}(?:\/(?:commit|votes))?$/.test(path))return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
   return worker.fetch(request,env);
  },
  async scheduled(event){return worker.scheduled(event,env);}
 });
}
