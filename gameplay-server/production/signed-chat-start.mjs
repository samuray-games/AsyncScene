import {createK1RequestVerifier} from './k1-request-auth.mjs';
import {createSessionEffectStore} from './session-effect-store.mjs';

// Use the game's existing contract URLs, with no new player data or balance.
const scopeOf = new Map([
  ['/v1/me','me'], ['/v1/players?scope=challengeable','challengeable'],
  ['/v1/battles?scope=mine','mine'],
]);

export function createSignedChatStart({
  db, expectedDestinationOrigin, approvedSettings, now=Date.now, readOwnChatStartup,
}) {
  const send=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if(typeof readOwnChatStartup!=='function') throw new TypeError('Existing server player source required');
  return async function handleStart(request){
    const url=new URL(request.url);
    const path=url.pathname+url.search;
    const scope=scopeOf.get(path);
    if(!scope || request.method!=='GET') return send({error:'NOT_FOUND'},404);
    if(request.headers.has('authorization') || request.headers.has('cookie')) return send({error:'UNAUTHORIZED'},401);
    const seam={expectedDestinationOrigin,expectedMethod:'GET',expectedPath:path,approvedSettings,now};
    const session=createSessionEffectStore({...seam,db,createK1Verifier:createK1RequestVerifier});
    const verify=createK1RequestVerifier({...seam,resolveTrustedSession:session.resolveTrustedSession});
    const checked=await verify(request);
    if(checked?.ok!==true) return send({error:'UNAUTHORIZED'},401);
    // This server-only reader must scope all data by the verified identity.
    // Never fill missing profile/progression with client defaults.
    const result=await readOwnChatStartup({scope,identity:checked.verifiedRequest});
    if(!result || (scope==='me' && result.actorId!==checked.verifiedRequest.actorId)) {
      return send({error:'PLAYER_PROFILE_UNAVAILABLE'},503);
    }
    return send(result,200);
  };
}
