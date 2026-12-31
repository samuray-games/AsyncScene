// Social battles: K1 HTTP client. Every request is signed with the device-bound session.
(function (root) {
  "use strict";

  class SocialApiError extends Error {
    constructor(code, status) {
      super(code);
      this.code = code;
      this.status = status;
    }
  }

  function create({ apiOrigin, sessionId, session = root.Game.SocialSession, fetchImpl = root.fetch.bind(root) }) {
    const readCtrl = typeof AbortController === "function" ? new AbortController() : null;
    const writeCtrl = typeof AbortController === "function" ? new AbortController() : null;
    let disposed = false;

    async function request(method, path, body, {
      successBodyReadErrorCode = null,
      postDispatchDisposeErrorCode = null,
    } = {}) {
      if (disposed) throw new SocialApiError("DISPOSED", 0);
      const ctrl = method === "GET" ? readCtrl : writeCtrl;
      const bodyText = body === undefined ? "" : JSON.stringify(body);
      const headers = await session.signRequest({ method, path, bodyText, sessionId });
      if (disposed) throw new SocialApiError("DISPOSED", 0);
      if (body !== undefined) headers["Content-Type"] = "application/json";
      let response;
      try {
        const opts = { method, headers, body: body === undefined ? undefined : bodyText,
          credentials: "omit", cache: "no-store", mode: "cors" };
        if (ctrl) opts.signal = ctrl.signal;
        response = await fetchImpl(apiOrigin + path, opts);
      } catch (_) {
        const code = disposed && postDispatchDisposeErrorCode
          ? postDispatchDisposeErrorCode
          : ctrl && ctrl.signal.aborted ? "DISPOSED" : "NETWORK_ERROR";
        throw new SocialApiError(code, 0);
      }
      if (disposed) {
        throw new SocialApiError(postDispatchDisposeErrorCode || "DISPOSED", 0);
      }
      let payload = null;
      try { payload = await response.json(); } catch (_) {
        if (response.ok && successBodyReadErrorCode) {
          throw new SocialApiError(successBodyReadErrorCode, 0);
        }
        payload = null;
      }
      if (disposed) {
        throw new SocialApiError(postDispatchDisposeErrorCode || "DISPOSED", 0);
      }
      if (!response.ok) {
        let code = payload && typeof payload.error === "string" ? payload.error : "HTTP_" + response.status;
        // Only this endpoint's exact one-field 503 marker proves a known postcommit operation.
        if (path === "/v1/ordinary/npc-initiative" && ["NPC_PREPARATION_PENDING", "NPC_CATALOG_PENDING"].includes(code)
            && (response.status !== 503 || Array.isArray(payload) || Object.keys(payload).length !== 1))
          code = "NPC_INITIATIVE_UNKNOWN";
        throw new SocialApiError(code, response.status);
      }
      return payload;
    }

    // Retries reuse the same id so the server can replay the original receipt.
    async function withRetry(fn, attempts = 3) {
      let last;
      for (let i = 0; i < attempts; i++) {
        if (disposed) throw new SocialApiError("DISPOSED", 0);
        try { return await fn(); } catch (error) {
          last = error;
          if (!(error instanceof SocialApiError) || error.code !== "NETWORK_ERROR") throw error;
        }
      }
      throw last;
    }

    async function castVote(battleId, choice) {
      if (typeof battleId !== "string" ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(battleId)) {
        throw new SocialApiError("INVALID_BATTLE_ID", 0);
      }
      if (choice !== "A" && choice !== "B") {
        throw new SocialApiError("INVALID_VOTE_CHOICE", 0);
      }
      // A lost response does not tell us whether the server stored the vote.
      // Do not retry or report success: surface the outcome as explicitly unknown.
      let receipt;
      try {
        receipt = await request(
          "POST",
          "/v1/battles/" + encodeURIComponent(battleId) + "/votes",
          { choice },
          {
            successBodyReadErrorCode: "VOTE_OUTCOME_UNKNOWN",
            postDispatchDisposeErrorCode: "VOTE_OUTCOME_UNKNOWN",
          },
        );
      } catch (error) {
        if (error instanceof SocialApiError && error.code === "NETWORK_ERROR") {
          throw new SocialApiError("VOTE_OUTCOME_UNKNOWN", 0);
        }
        throw error;
      }
      if (!receipt || receipt.choice !== choice || typeof receipt.replayed !== "boolean") {
        throw new SocialApiError("INVALID_VOTE_RESPONSE", 0);
      }
      if (disposed) throw new SocialApiError("VOTE_OUTCOME_UNKNOWN", 0);
      return Object.freeze({ choice: receipt.choice, replayed: receipt.replayed });
    }

    const enc = encodeURIComponent;
    return Object.freeze({
      me: () => request("GET", "/v1/me"),
      moveOrdinaryTerritory(territoryId) {
        if (!["pond","yard","district","center"].includes(territoryId)) throw new SocialApiError("INVALID_TERRITORY",0);
        return request("POST","/v1/ordinary-profile",{action:"move-territory",territoryId});
      },
      players: () => request("GET", "/v1/players?scope=challengeable"),
      listBattles: () => request("GET", "/v1/battles?scope=mine"),
      listPublicBattles: (cursor) => request("GET", "/v1/battles?scope=public" + (cursor ? "&cursor=" + enc(cursor) : "")),
      getBattle: (battleId) => request("GET", "/v1/battles/" + enc(battleId)),
      async getVoteEligibility(battleId) {
        if (typeof battleId !== "string" ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(battleId)) {
          throw new SocialApiError("INVALID_BATTLE_ID", 0);
        }
        const result = await request("GET", "/v1/battles/" + enc(battleId) + "/votes");
        if (!result || typeof result.eligible !== "boolean") {
          throw new SocialApiError("INVALID_VOTE_ELIGIBILITY", 0);
        }
        return result.eligible;
      },
      castVote,
      listOrdinaryPublicMessages: (after,revisionAfter=null) => {
        if(!Number.isSafeInteger(after)||after<0)throw new SocialApiError("INVALID_CURSOR",0);
        if(revisionAfter!==null&&(!Number.isSafeInteger(revisionAfter)||revisionAfter<0))throw new SocialApiError("INVALID_CURSOR",0);
        return request("GET","/v1/ordinary/public-messages?after="+String(after)+(revisionAfter===null?"":"&revisionAfter="+String(revisionAfter)));
      },
      sendOrdinaryPublicMessage: (clientOperationId,text) =>
        withRetry(() => request("POST","/v1/ordinary/public-messages",
          {type:"message.create",clientOperationId,content:{text}})),
      sendOrdinaryPublicTrophy: (clientOperationId,trophyBattleId) =>
        withRetry(()=>request("POST","/v1/ordinary/public-messages",{type:"message.create",clientOperationId,content:{trophyBattleId}})),
      sendOrdinaryPublicSticker: (clientOperationId,stickerId) =>
        withRetry(()=>request("POST","/v1/ordinary/public-messages",{type:"message.create",clientOperationId,content:{stickerId}})),
      sendOrdinaryPrivateSticker: (clientOperationId,recipientActorId,stickerId) =>
        withRetry(()=>request("POST","/v1/ordinary/private-messages",{type:"message.create",clientOperationId,recipientActorId,content:{stickerId}})),
      sendOrdinaryNpcPrivateSticker: (clientOperationId,npcId,stickerId) =>
        withRetry(()=>request("POST","/v1/ordinary/private-messages",{type:"npc-private-sticker.create",clientOperationId,npcId,content:{stickerId}})),
      listOrdinaryPrivateMessages: (after,revisionAfter=null) => {
        if(!Number.isSafeInteger(after)||after<0)throw new SocialApiError("INVALID_CURSOR",0);
        if(revisionAfter!==null&&(!Number.isSafeInteger(revisionAfter)||revisionAfter<0))throw new SocialApiError("INVALID_CURSOR",0);
        return request("GET","/v1/ordinary/private-messages?after="+String(after)+(revisionAfter===null?"":"&revisionAfter="+String(revisionAfter)));
      },
      sendOrdinaryPrivateMessage: (clientOperationId,recipientActorId,text) =>
        withRetry(() => request("POST","/v1/ordinary/private-messages",
          {type:"message.create",clientOperationId,recipientActorId,content:{text}})),
      getOrdinaryMessageHistory: id => request("GET","/v1/ordinary/messages/"+enc(id)+"/history"),
      editOrdinaryMessage: (id,clientOperationId,expectedRevision,text) =>
        withRetry(()=>request("PATCH","/v1/ordinary/messages/"+enc(id),{clientOperationId,expectedRevision,content:{text}})),
      deleteOrdinaryMessage: (id,clientOperationId,expectedRevision) =>
        withRetry(()=>request("DELETE","/v1/ordinary/messages/"+enc(id),{clientOperationId,expectedRevision})),
      moveOrdinaryMessage: (id,clientOperationId,expectedRevision,recipientActorId) =>
        withRetry(()=>request("POST","/v1/ordinary/messages/"+enc(id)+"/move-to-dm",{clientOperationId,expectedRevision,recipientActorId})),
      requestOrdinaryNpcInitiative: (clientOperationId, recoveryMode=false) => {
        if(recoveryMode!==false&&recoveryMode!==true&&recoveryMode!=="catalog")throw new SocialApiError("INVALID_RECOVERY_MODE",0);
        const body=recoveryMode===true?{clientOperationId,recoverOnly:true}:recoveryMode==="catalog"?{clientOperationId,recoverCatalogOnly:true}:{clientOperationId};
        return request("POST","/v1/ordinary/npc-initiative",body);
      },
      createBattle: (opponentActorId, clientOperationId) =>
        withRetry(() => request("POST", "/v1/battles", { opponentActorId, clientOperationId })),
      commit: (battleId, commandId, selection, textIntent) =>
        withRetry(() => request("POST", "/v1/battles/" + enc(battleId) + "/commit", { commandId, selection, textIntent })),
      // A departing document owns transport cancellation of its already
      // dispatched reads. Explicit session disposal still aborts both kinds;
      // pagehide can avoid racing WebKit's navigation cancellation for GETs.
      dispose({abortReads=true}={}) {
        disposed=true;
        if(abortReads && readCtrl)readCtrl.abort();
        if(writeCtrl)writeCtrl.abort();
      }
    });
  }

  root.Game = root.Game || {};
  root.Game.SocialApi = Object.freeze({ create, SocialApiError });
})(typeof window === "object" ? window : globalThis);
