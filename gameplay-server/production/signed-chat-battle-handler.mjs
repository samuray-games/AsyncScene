import {createK1RequestVerifier} from './k1-request-auth.mjs';
import {createSessionEffectStore} from './session-effect-store.mjs';
import {readBoundBattleRoles} from './invited-owner-service.mjs';
import {createChatBattleRoute} from './create-chat-battle-route.mjs';
import {prepareChatBattleCreate,readChatBattleReceipt} from './chat-battle-create-statement.mjs';

const proofFields = [
  'sessionId','actorId','sessionEpoch','actorEpoch','deviceKeyEpoch',
  'nonce','timestampMs','path','method','destinationOrigin','bodySha256',
];

// buildGenesis is the server's existing battle lifecycle/configuration,
// not a state object or a deadline chosen by the client.
export function createSignedChatBattleHandler({
  db, expectedDestinationOrigin, approvedSettings, buildGenesis,
  now = Date.now, cryptoProvider = globalThis.crypto, ensureCatalog = () => true,
}) {
  const seam = {expectedDestinationOrigin,expectedMethod:'POST',expectedPath:'/v1/battles',
    approvedSettings,now};
  const createK1Verifier = input => createK1RequestVerifier({...input,cryptoProvider});
  const sessionEffects = createSessionEffectStore({...seam,db,createK1Verifier});
  const verify = createK1Verifier({...seam,resolveTrustedSession:sessionEffects.resolveTrustedSession});
  return createChatBattleRoute(async (request, command) => {
    if (request.headers.has('authorization') || request.headers.has('cookie')) {
      return {error:'UNAUTHORIZED'};
    }
    const signed = await verify(request);
    if (signed?.ok !== true) return {error:'UNAUTHORIZED'};
    const identity = signed.verifiedRequest;
    const actor = identity.actorId;
    if (actor === command.opponentActorId) return {error:'NOT_FOUND'};
    const roles = await readBoundBattleRoles(db, actor, command.opponentActorId);
    if (!roles) return {error:'NOT_FOUND'};
    const genesis = buildGenesis({createdAt:now(),participants:{
      A:{id:actor,role:roles[0]}, B:{id:command.opponentActorId,role:roles[1]},
    }});
    if (!genesis) return {error:'COMMIT_REJECTED'};

    const applied = await sessionEffects.applySignedRequest({
      request,
      composeTrustedEffect: ({verifiedRequest}) =>
        proofFields.every(k=>verifiedRequest[k] === identity[k])
          ? prepareChatBattleCreate(db,command,actor,genesis)
          : null,
    });
    if (!applied?.ok || !applied.nonceConsumed || !applied.effectApplied) {
      return {error:applied?.reason === 'unauthorized'?'UNAUTHORIZED':'COMMIT_REJECTED'};
    }
    const receipt = await readChatBattleReceipt(db, actor, command, genesis.battleId);
    return receipt && await ensureCatalog(receipt.battleId)
      ? receipt : {error:'COMMIT_REJECTED'};
  });
}
