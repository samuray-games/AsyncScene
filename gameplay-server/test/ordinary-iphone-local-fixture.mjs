// Fresh isolated schema/roster shared by the two local entry checks.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {installOrdinaryRepeatViewerEffect} from '../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs';
import {npcNames} from '../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs';
export async function openIphoneLocalFixture({npcStickers=false}={}){
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+f));
for(const f of ['identity-session-schema.sql','invited-identity-enrollment-schema.sql','invited-credential-canonical-schema.sql','invited-login-canonical-state-schema.sql','invited-login-proof-receipt-schema.sql','owner-battle-pair-schema.sql','chat-battle-create-effect.sql','chat-battle-commit-effect.sql'])sql.exec(read('../production/'+f));
for(const f of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-signed-move-draft.sql','ordinary-player-npc-ready-draft.sql','ordinary-player-npc-vote-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+f));
if(npcStickers)for(const f of ['ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+f));
function bind(s,args=[]){return {s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}};}
const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
const row=(q,...v)=>sql.prepare(q).get(...v);
for(const id of Object.keys(npcNames))sql.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").run(id);
for(const id of ['worldBank','sink','crowd_pool'])sql.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").run(id);
await installOrdinaryRepeatViewerEffect(db);
return {sql,db,row};
}
