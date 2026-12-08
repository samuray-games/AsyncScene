import { DurableObject } from "cloudflare:workers";
import {
  applyTransition,
  authorityUnavailable,
  createInitialState,
  digestRequest,
  serializeState,
  stateFromJson
} from "./authority.mjs";

const SCOPE_ID = "chat05b";
const STATE_KEY = "authority-v1";

export class Chat05bAuthorityGate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS authority_state (scope_id TEXT PRIMARY KEY, body TEXT NOT NULL)"
      );
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS authority_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, scope_id TEXT NOT NULL, event TEXT NOT NULL, command_id TEXT NOT NULL, evidence_id TEXT NOT NULL, at_ms INTEGER NOT NULL, generation INTEGER NOT NULL, reservation_id TEXT)"
      );
      const rows = this.ctx.storage.sql.exec(
        "SELECT body FROM authority_state WHERE scope_id = ?",
        SCOPE_ID
      ).toArray();
      if (rows.length === 0) {
        // A missing snapshot beside an existing ledger is not a new authority.
        const priorEvents = this.ctx.storage.sql.exec(
          "SELECT 1 AS present FROM authority_events WHERE scope_id = ? LIMIT 1",
          SCOPE_ID
        ).toArray();
        if (priorEvents.length !== 0) return;
        this.ctx.storage.sql.exec(
          "INSERT INTO authority_state (scope_id, body) VALUES (?, ?)",
          SCOPE_ID,
          serializeState(createInitialState())
        );
      }
    });
  }

  // Internal Durable Object RPC only. No fetch handler or public route is exposed.
  async transition(operation, untrustedRequest) {
    const authority = this.env.R333_TRUSTED_AUTHORITY;
    if (!authority || typeof authority.verify !== "function") return authorityUnavailable();

    // Freeze the bytes authenticated across the async verifier boundary.
    let request;
    let requestDigest;
    try {
      request = JSON.parse(JSON.stringify(untrustedRequest));
      requestDigest = await digestRequest(operation, request);
    } catch {
      return { accepted: false, code: "INVALID_REQUEST" };
    }

    // This binding must independently attest owner authorization, succession,
    // source/checkpoint evidence and writer exclusion. No caller-supplied proof is trusted.
    let proof;
    try {
      proof = await authority.verify({ scopeId: SCOPE_ID, operation, requestDigest, request });
    } catch {
      return { accepted: false, code: "TRUSTED_AUTHORITY_UNAVAILABLE" };
    }
    if (!proof || proof.verified !== true || proof.requestDigest !== requestDigest) {
      return { accepted: false, code: "TRUSTED_AUTHORITY_REQUIRED" };
    }

    const nowMs = Date.now();
    try {
      return this.ctx.storage.transactionSync(() => {
        const rows = this.ctx.storage.sql.exec(
          "SELECT body FROM authority_state WHERE scope_id = ?",
          SCOPE_ID
        ).toArray();
        if (rows.length !== 1) return { accepted: false, code: "STATE_ROW_MISSING" };
        const current = stateFromJson(rows[0].body);
        if (!current) return { accepted: false, code: "STATE_CORRUPT" };
        const result = applyTransition(current, operation, request, proof, requestDigest, nowMs);
        if (!result.accepted) return { accepted: false, code: result.code };
        const body = serializeState(result.state);
        this.ctx.storage.sql.exec(
          "UPDATE authority_state SET body = ? WHERE scope_id = ?",
          body,
          SCOPE_ID
        );
        const newEvents = result.state.audit.slice(current.audit.length);
        for (const event of newEvents) {
          this.ctx.storage.sql.exec(
            "INSERT INTO authority_events (scope_id, event, command_id, evidence_id, at_ms, generation, reservation_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
            SCOPE_ID,
            event.event,
            event.commandId,
            event.evidenceId,
            event.atMs,
            event.generation,
            event.reservationId
          );
        }
        return { accepted: true, code: result.code, generation: result.state.generation, status: result.state.status };
      });
    } catch {
      return { accepted: false, code: "TRANSACTION_FAILED" };
    }
  }
}
