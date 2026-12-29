// Isolated mixed personal encounter projection from the existing result.
// The typed native NPC is not another admitted person. No new history table,
// public spectator access or autonomous posting.
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
const terminal=`
 SELECT r.battle_id AS battleId,r.battle_version AS battleVersion,r.sequence,
  s.territory_id AS territoryId,p.display_name AS nameA,c.npc_opponent_id AS npcId,
  json_extract(b.state_json,'$.mechanicalOutcome') AS mechanicalOutcome,
  COALESCE(rec.social_outcome,json_extract(b.state_json,'$.socialOutcome')) AS socialOutcome,
  r.recognized_outcome AS recognizedOutcome,rec.vote_id AS voteId,
  COALESCE(deadline.closed_at_ms,final.created_at_ms) AS completedAt,final.event_id AS nativeFinalEventId
 FROM ordinary_draft_result r
 JOIN ordinary_draft_battle_scope s ON s.battle_id=r.battle_id AND s.territory_id IS NOT NULL
 JOIN gameplay_battles b ON b.battle_id=r.battle_id AND b.version=r.battle_version
 JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=b.battle_id AND c.opponent_id IS NULL
 JOIN gameplay_battle_persons a ON a.battle_id=b.battle_id AND a.side='A' AND a.person_id=c.actor_id
 JOIN ordinary_draft_profile_admission p ON p.person_id=a.person_id
 JOIN ordinary_draft_progress npc ON npc.actor_id=c.npc_opponent_id AND npc.role='crowd'
 JOIN gameplay_battle_text_commits t ON t.battle_id=b.battle_id AND t.side='B' AND t.ordinary_npc_id=npc.actor_id
  AND t.signed_session_id IS NULL AND t.signed_nonce IS NULL
 LEFT JOIN gameplay_closed_draw_recognition rec ON rec.battle_id=r.battle_id AND rec.battle_version=b.version AND rec.recognized_outcome=r.recognized_outcome
 LEFT JOIN gameplay_social_vote_deadlines deadline ON deadline.vote_id=rec.vote_id AND deadline.status='closed'
 LEFT JOIN gameplay_event_outbox final ON final.battle_id=r.battle_id AND final.event_id=r.battle_id||':final' AND final.version=r.battle_version AND final.event_type='battle.finalized'
`;
const conditions=`
 WHERE json_extract(b.state_json,'$.participants.A.id')=a.person_id
 AND json_extract(b.state_json,'$.participants.A.role')='citizen'
 AND json_extract(b.state_json,'$.participants.B.id')=npc.actor_id
 AND json_extract(b.state_json,'$.participants.B.role')='crowd'
 AND NOT EXISTS(SELECT 1 FROM gameplay_battle_persons humanB WHERE humanB.battle_id=b.battle_id AND humanB.side='B')
 AND ((b.phase='final' AND final.event_id IS NOT NULL AND json_extract(b.state_json,'$.recognizedOutcome')=r.recognized_outcome)
 OR (b.phase='revealed' AND rec.vote_id IS NOT NULL AND deadline.closed_at_ms IS NOT NULL))
`;
const valid=r=>Object.hasOwn(npcNames,r.npcId)&&typeof r.nameA==='string'&&r.nameA.trim()&&
 Number.isSafeInteger(r.completedAt)&&r.completedAt>=0&&Number.isSafeInteger(r.battleVersion)&&
 ['A_WIN','B_WIN','DRAW'].includes(r.mechanicalOutcome)&&['NONE','A_SUPPORT','B_SUPPORT'].includes(r.socialOutcome)&&['A_WIN','B_WIN','DRAW'].includes(r.recognizedOutcome);
const project=r=>({sequence:r.sequence,eventId:'ordinary-result:'+r.battleId,battleId:r.battleId,voteId:r.voteId??null,battleVersion:r.battleVersion,
 participants:{A:r.nameA,B:npcNames[r.npcId]},mechanicalOutcome:r.mechanicalOutcome,socialOutcome:r.socialOutcome,recognizedOutcome:r.recognizedOutcome,
 territoryId:r.territoryId,completedAt:r.completedAt,provenance:r.voteId?'native-vote-recognition':'native-final-event',nativeFinalEventId:r.nativeFinalEventId??null});
export function createOrdinaryPlayerNpcHistoryDraft(db){
 return async function readOwnVerifiedHistory(personId){
  if(typeof personId!=='string'||!personId||personId.length>64)return [];
  const rows=await db.prepare(terminal+conditions+' AND a.person_id=? ORDER BY r.sequence DESC LIMIT 50').bind(personId).all();
  return (rows.results||[]).filter(valid).map(r=>{const {sequence,...fact}=project(r);return fact;});
 };
}
// Internal candidate only: the caller is the verified participant's own
// ordinary private reply owner, never public chat, another mailbox or an NPC
// pretending to be an admitted citizen. No write, new identity or route.
export function createOrdinaryPlayerNpcPrivateReactionFactDraft(db){
 return async function readOwnPrivateNpcReactionFact(personId,npcId,beforeMs=null){
  if(typeof personId!=='string'||!personId||personId.length>64||!Object.hasOwn(npcNames,npcId)||
    (beforeMs!==null&&(!Number.isSafeInteger(beforeMs)||beforeMs<0)))return null;
  // Choose the latest typed same-pair encounter at the source boundary
  // before asking whether that exact encounter had a valid terminal fact.
  // A pending or invalid newer encounter must never expose an older result.
  const createdBoundary=beforeMs===null?'':' AND c.created_at_ms<=?';
  const createArgs=beforeMs===null?[personId,npcId]:[personId,npcId,beforeMs];
  const creates=await db.prepare(`
   SELECT c.battle_id AS battleId,c.created_at_ms AS createdAt,
    json_extract(c.genesis_json,'$.battleId') AS genesisBattleId,
    json_extract(c.genesis_json,'$.participants.A.id') AS genesisPerson,
    json_extract(c.genesis_json,'$.participants.A.role') AS genesisRoleA,
    json_extract(c.genesis_json,'$.participants.B.id') AS genesisNpc,
    json_extract(c.genesis_json,'$.participants.B.role') AS genesisRoleB
   FROM ordinary_draft_chat_battle_creates c
   WHERE c.actor_id=? AND c.npc_opponent_id=? AND c.opponent_id IS NULL`+createdBoundary+
   ' ORDER BY c.created_at_ms DESC LIMIT 2').bind(...createArgs).all();
  const [latest,other]=creates.results||[];
  if(!latest||typeof latest.battleId!=='string'||!latest.battleId||
    !Number.isSafeInteger(latest.createdAt)||latest.createdAt<0||other?.createdAt===latest.createdAt||
    (beforeMs!==null&&latest.createdAt>=beforeMs)||latest.genesisBattleId!==latest.battleId||
    latest.genesisPerson!==personId||latest.genesisRoleA!=='citizen'||latest.genesisNpc!==npcId||latest.genesisRoleB!=='crowd')return null;
  const boundary=beforeMs===null?'':' AND COALESCE(deadline.closed_at_ms,final.created_at_ms) < ?';
  const args=beforeMs===null?[personId,npcId,latest.battleId]:[personId,npcId,latest.battleId,beforeMs];
  const rows=await db.prepare(terminal+conditions+' AND a.person_id=? AND npc.actor_id=? AND r.battle_id=?'+boundary+' LIMIT 1').bind(...args).all();
  const row=rows.results?.[0];
  if(!row||row.npcId!==npcId||!valid(row))return null;
  // Canonical recognition is from the citizen's A side, as in local play.
  const block={A_WIN:'defeat',B_WIN:'victory',DRAW:'neutral'}[row.recognizedOutcome];
  return Object.freeze({npcId:row.npcId,block,battleId:row.battleId,completedAt:row.completedAt});
 };
}
export function createOrdinaryPlayerNpcWitnessDraft(db){
 return async function readActualNpcWitness(npcId){
  if(!Object.hasOwn(npcNames,npcId))return [];
  const rows=await db.prepare(terminal.replace('final.event_id AS nativeFinalEventId','final.event_id AS nativeFinalEventId,ballot.choice AS witnessedChoice')+`
  JOIN gameplay_social_npc_ballots ballot ON ballot.vote_id=rec.vote_id AND ballot.ordinary_npc_id=? AND ballot.ordinary_judge_version='ordinary_style_v1'
  `+conditions+` AND npc.actor_id<>ballot.ordinary_npc_id ORDER BY r.sequence DESC LIMIT 50`).bind(npcId).all();
  // Read the stored ballot choice in the SELECT, not from a guessed winner.
  return (rows.results||[]).filter(r=>valid(r)&&['A','B'].includes(r.witnessedChoice)).map(r=>({...project(r),witnessedChoice:r.witnessedChoice}));
 };
}
