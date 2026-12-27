import assert from 'node:assert/strict';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';
const db={prepare(){throw Error('unexpected storage access');},batch(){throw Error('unexpected storage access');}};
const origin='https://fictional-staging.example';
const opts={env:{DB:db,ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'},
 fixturePeople:[{personId:'fixture-a',role:'citizen',displayName:'Fictional A'},{personId:'fixture-b',role:'citizen',displayName:'Fictional B'}],
 now:()=>Date.now(),checkPair:()=>({ok:false}),buildGenesis:()=>null,isOrdinaryPairAvailable:()=>false,namedJudgeRoster:[],config:{}};
assert.throws(()=>createOrdinaryStagingCompositionDraft(opts),/Explicit fictional staging/);
const env={...opts.env,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging'};
assert.throws(()=>createOrdinaryStagingCompositionDraft({...opts,env,fixturePeople:[{personId:'real',role:'citizen',displayName:'Not fictional'}]}));
const app=createOrdinaryStagingCompositionDraft({...opts,env});
assert.equal(typeof app.readOwnNpcPairMemory,'function');
assert.equal(typeof app.readOwnNpcRelationship,'function');
assert.equal((await app.fetch(new Request(origin+'/v1/ordinary/npc-relationship'))).status,404);
assert.equal((await app.fetch(new Request('https://different.example/v1/me'))).status,404);
assert.equal((await app.fetch(new Request(origin+'/admin/anything'))).status,404);
assert.equal((await app.fetch(new Request(origin+'/v1/me',{headers:{Authorization:'Bearer legacy'}}))).status,401);
assert.equal((await app.fetch(new Request(origin+'/v1/me',{headers:{Cookie:'legacy=old'}}))).status,401);
assert.equal((await app.fetch(new Request(origin+'/v1/invited/login'))).status,404);
assert.equal((await app.fetch(new Request(origin+'/v1/ordinary/public-messages?after=0'))).status,404);
// The private producer and mailbox are connected only as an explicit paired
// extension of the complete fictional personal-battle scenario.
assert.throws(()=>createOrdinaryStagingCompositionDraft({...opts,env,npcPrivateReplies:true}),/Complete typed fictional private NPC reply fixture/);
assert.throws(()=>createOrdinaryStagingCompositionDraft({...opts,env,publicChat:true,privateChat:true,npcPrivateReplies:true}),/Complete typed fictional private NPC reply fixture/);
const complete={...opts,env,publicChat:true,privateChat:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,npcPrivateReplies:true};
const npcPrivateApp=createOrdinaryStagingCompositionDraft(complete);
assert.equal(typeof npcPrivateApp.fetch,'function');
console.log('ORDINARY_PRIVATE_NPC_COMPOSITION_OPT_IN_PASS');
console.log('ORDINARY_STAGING_COMPOSITION_BOUNDARY_PASS');
