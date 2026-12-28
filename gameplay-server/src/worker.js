// Isolated ordinary product fixture integration, not the real Worker.
import {runJointFixtureTransition,runJointFixtureVoteClose,planJointFixtureNamedNpcVotes,hasScopedOrdinaryFixture} from "./ordinary-progress/ordinary-joint-draft.local.mjs";
// Chat 03B2 PRIVATE ALPHA PROTOTYPE. NOT DEPLOYED.
// Separate gameplay D1, separate admin secret; never telemetry owner credentials.
// Participants authenticate by server-minted, battle-scoped random capabilities.
// The bootstrap admin distributes each capability privately. This is NOT
// permanent account identity and must pass a separate auth/privacy review.

import "../../AsyncScene/Web/conflict/tactical-resolver.js";
import "../../AsyncScene/Web/conflict/tactical-lifecycle.js";
import { prepareRanklessFirstBattleStart } from "../production/first-battle-chat-start.mjs";
import { readFirstBattlePair } from "../production/invited-owner-service.mjs";
import { buildOrdinaryBattleCatalog } from "../production/ordinary-battle-catalog.mjs";
import { createSignedChatBattleCommit } from "../production/signed-chat-battle-commit.mjs";
import { createSignedChatBattleRead } from "../production/signed-chat-battle-read.mjs";
import { createSignedChatBattleHandler } from "../production/signed-chat-battle-handler.mjs";
import { createSignedSpectatorVoteHandler } from "../production/signed-spectator-ballot-store.mjs";
import { deriveSocialVoteId, canonicalWordSignature, TEXT_NORMALIZATION_VERSION } from "./social-vote-contract.mjs";

const lifecycle = globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const MAX_BODY = 8192;
const MAX_COMMAND_RETRIES = 5;
const te = new TextEncoder();
const SELECTION_FIELDS = ["attackColor", "defenseColor", "attackType", "defenseType", "role"];
const SELECTION_COLORS = new Set(["y", "o", "r", "k"]);
const SELECTION_ATTACKS = new Set(["N", "P", "T"]);
const SELECTION_DEFENSES = new Set(["S", "C", "G"]);
const TEXT_CHANNELS = ["attack", "defense"];
const TEXT_SIDES = ["A", "B"];
const MAX_TEXT_BYTES = 4096;
const MAX_TEXT_CODEPOINTS = 1000;

function normalizeSelection(selection, expectedRole) {
  if (!selection || typeof selection !== "object" || Array.isArray(selection) ||
      Object.keys(selection).some(key => !SELECTION_FIELDS.includes(key)) ||
      SELECTION_FIELDS.some(key => !Object.prototype.hasOwnProperty.call(selection, key) ||
        typeof selection[key] !== "string")) return null;
  if (!SELECTION_COLORS.has(selection.attackColor) || !SELECTION_COLORS.has(selection.defenseColor) ||
      !SELECTION_ATTACKS.has(selection.attackType) || !SELECTION_DEFENSES.has(selection.defenseType) ||
      !selection.role.trim() || selection.role.trim() !== selection.role ||
      selection.role !== expectedRole ||
      (selection.role !== "mafia" && (selection.attackColor === "k" || selection.defenseColor === "k"))) {
    return null;
  }
  return Object.fromEntries(SELECTION_FIELDS.map(key => [key, selection[key]]));
}

function encodeJSON(value, status = 200, origin = null) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "Origin");
    headers.set("access-control-allow-headers", "Authorization, Content-Type");
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  }
  return new Response(JSON.stringify(value), { status, headers });
}

function canonical(x) {
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return "[" + x.map(canonical).join(",") + "]";
  return "{" + Object.keys(x).sort().map(key => JSON.stringify(key) + ":" + canonical(x[key])).join(",") + "}";
}

function secretEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length > 512) return false;
  const x = te.encode(a), y = te.encode(b);
  let delta = x.length ^ y.length;
  const count = Math.max(x.length, y.length);
  for (let i = 0; i < count; i++) delta |= (x[i] || 0) ^ (y[i] || 0);
  return delta === 0;
}

function bearer(request) {
  const auth = request.headers.get("authorization") || "";
  return /^Bearer [A-Za-z0-9_-]{32,512}$/.test(auth) ? auth.slice(7) : null;
}

async function sha256hex(value) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(value)));
  return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
}

function newCapability() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function bytesToBase64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw Error("INVALID_RECOVERY_KEY");
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function recoveryKeyring(env) {
  let keys;
  try { keys = JSON.parse(env.CREATE_RECOVERY_KEYS || "{}"); }
  catch (_) { throw Error("CREATE_RECOVERY_CONFIG_INVALID"); }
  const currentVersion = env.CREATE_RECOVERY_KEY_CURRENT;
  if (!keys || typeof keys !== "object" || Array.isArray(keys) ||
      typeof currentVersion !== "string" || !Object.prototype.hasOwnProperty.call(keys, currentVersion)) {
    throw Error("CREATE_RECOVERY_CONFIG_INVALID");
  }
  for (const [version, encoded] of Object.entries(keys)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(version) || base64UrlToBytes(encoded).length !== 32) {
      throw Error("CREATE_RECOVERY_CONFIG_INVALID");
    }
  }
  return { keys, currentVersion };
}

async function encryptCapabilities(tokens, keyVersion, encodedKey, aad) {
  const key = await crypto.subtle.importKey("raw", base64UrlToBytes(encodedKey), "AES-GCM", false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
    name: "AES-GCM", iv: nonce, additionalData: te.encode(aad), tagLength: 128,
  }, key, te.encode(JSON.stringify(tokens))));
  return { keyVersion, nonce: bytesToBase64Url(nonce), ciphertext: bytesToBase64Url(ciphertext) };
}

async function decryptCapabilities(row, keyring, aad) {
  const encodedKey = keyring.keys[row.recovery_key_version];
  if (!encodedKey) throw Error("CREATE_RECOVERY_KEY_UNAVAILABLE");
  const key = await crypto.subtle.importKey("raw", base64UrlToBytes(encodedKey), "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: base64UrlToBytes(row.recovery_nonce_base64url),
    additionalData: te.encode(aad), tagLength: 128,
  }, key, base64UrlToBytes(row.capabilities_ciphertext_base64url));
  const recovered = JSON.parse(new TextDecoder().decode(plaintext));
  if (!recovered || !Number.isSafeInteger(recovered.deadlineAt) ||
      !recovered.capabilities?.A || !recovered.capabilities?.B ||
      !/^[A-Za-z0-9_-]{2,64}$/.test(recovered.capabilities.A.participantId || "") ||
      !/^[A-Za-z0-9_-]{2,64}$/.test(recovered.capabilities.B.participantId || "") ||
      !/^[A-Za-z0-9_-]{43}$/.test(recovered.capabilities.A.token || "") ||
      !/^[A-Za-z0-9_-]{43}$/.test(recovered.capabilities.B.token || "")) {
    throw Error("CREATE_RECOVERY_RECORD_INVALID");
  }
  return recovered;
}

function adminAuthorized(req, env) {
  const secret = env.ADMIN_CONTROL_TOKEN;
  return typeof secret === "string" && secret.length >= 32 &&
    secretEquals(bearer(req), secret);
}

function operatorReadAuthorized(req, env) {
  const secret = env.OPERATOR_READ_TOKEN;
  const adminSecret = env.ADMIN_CONTROL_TOKEN;
  return typeof secret === "string" && secret.length >= 32 &&
    !(typeof adminSecret === "string" && secretEquals(secret, adminSecret)) &&
    secretEquals(bearer(req), secret);
}

function config(env) {
  if (!env.DB || typeof env.ADMIN_CONTROL_TOKEN !== "string" || env.ADMIN_CONTROL_TOKEN.length < 32) {
    throw new Error("GAMEPLAY_CONFIG_MISSING");
  }
  if (typeof env.OPERATOR_READ_TOKEN === "string" &&
      env.OPERATOR_READ_TOKEN === env.ADMIN_CONTROL_TOKEN) {
    throw new Error("GAMEPLAY_CONFIG_INVALID");
  }
  return gameplayCommitWindowMs(env);
}

function gameplayCommitWindowMs(env) {
  const windowMs = Number(env.COMMIT_WINDOW_MS);
  if (!Number.isSafeInteger(windowMs) || windowMs < 60000 || windowMs > 604800000) {
    throw new Error("GAMEPLAY_WINDOW_POLICY_MISSING");
  }
  return windowMs;
}

async function parseBody(request) {
  // Reject oversized bodies *while reading*, including chunked uploads with
  // no Content-Length. A post-read string-length check is too late and counts
  // UTF-16 code units instead of UTF-8 bytes.
  const advertised = request.headers.get("content-length");
  if (advertised !== null && Number(advertised) > MAX_BODY) throw Error("BODY_TOO_LARGE");
  if (!request.body) throw Error("INVALID_BODY");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let totalBytes = 0, jsonText = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY) throw Error("BODY_TOO_LARGE");
      jsonText += decoder.decode(value, { stream: true });
    }
    jsonText += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const obj = JSON.parse(jsonText);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw Error("INVALID_BODY");
  return obj;
}

function exactKeys(obj, keys) {
  return Object.keys(obj).every(k => keys.includes(k));
}

function participantValid(p) {
  return p && typeof p === "object" && !Array.isArray(p) &&
    exactKeys(p, ["id", "role"]) &&
    typeof p.id === "string" && /^[A-Za-z0-9_-]{2,64}$/.test(p.id) &&
    typeof p.role === "string" && /^[A-Za-z0-9_-]{2,32}$/.test(p.role) &&
    p.role !== "mafia"; // V12 black-color/mafia gate not approved
}

function exactObjectKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

function validText(value) {
  if (typeof value !== "string" || !value.trim() ||
      te.encode(value).length > MAX_TEXT_BYTES || Array.from(value).length > MAX_TEXT_CODEPOINTS ||
      value.includes("\u0000")) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function validateTextOffers(body) {
  if (!exactObjectKeys(body, ["catalogVersion", "offers"]) ||
      typeof body.catalogVersion !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(body.catalogVersion) ||
      !Array.isArray(body.offers) || body.offers.length < 4 || body.offers.length > 256) return null;
  const seen = new Set(), counts = new Set(), normalized = [];
  for (const offer of body.offers) {
    if (!exactObjectKeys(offer, ["side", "channel", "offerId", "text"]) ||
        !TEXT_SIDES.includes(offer.side) || !TEXT_CHANNELS.includes(offer.channel) ||
        typeof offer.offerId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(offer.offerId) || !validText(offer.text)) return null;
    const key = offer.side + ":" + offer.channel + ":" + offer.offerId;
    if (seen.has(key)) return null;
    seen.add(key);
    counts.add(offer.side + ":" + offer.channel);
    normalized.push({ side: offer.side, channel: offer.channel, offerId: offer.offerId,
      phraseText: offer.text, wordSignature: canonicalWordSignature(offer.text) });
  }
  if (counts.size !== 4) return null;
  return { catalogVersion: body.catalogVersion, normalizationVersion: TEXT_NORMALIZATION_VERSION, offers: normalized };
}

async function pinTextOffers(db, battleId, body, allowTypedOrdinaryNpc = false) {
  const catalog = validateTextOffers(body);
  if (!catalog) return { error: "INVALID_TEXT_CATALOG", status: 400 };
  const battle = await db.prepare("SELECT state_json FROM gameplay_battles WHERE battle_id=?").bind(battleId).first();
  if (!battle) return { error: "NOT_FOUND", status: 404 };
  const state = JSON.parse(battle.state_json);
  if (!["created", "waiting"].includes(state.phase) || Object.keys(state.commits || {}).length !== 0) {
    return { error: "TEXT_CATALOG_TOO_LATE", status: 409 };
  }
  const bindings = await db.prepare("SELECT COUNT(*) AS count FROM gameplay_battle_persons WHERE battle_id=?")
    .bind(battleId).first();
  if (bindings?.count !== 2) {
    // Only the explicitly composed ordinary mixed draft uses this typed
    // receipt. A server NPC is not a second person or capability. The
    // generic/admin and legacy catalog paths retain the original gate.
    if (!allowTypedOrdinaryNpc || bindings?.count !== 1 || catalog.catalogVersion !== "ordinary-chat-existing-lines-v1")
      return { error: "TEXT_PARTICIPANTS_UNBOUND", status: 409 };
    const typed = await db.prepare(`SELECT 1 AS present FROM ordinary_draft_chat_battle_creates c
      JOIN ordinary_draft_battle_scope s ON s.battle_id=c.battle_id
      JOIN gameplay_battle_persons p ON p.battle_id=c.battle_id AND p.side='A' AND p.person_id=c.actor_id
      JOIN ordinary_draft_profile_admission a ON a.person_id=p.person_id
      JOIN ordinary_draft_progress npc ON npc.actor_id=c.npc_opponent_id AND npc.role='crowd'
      JOIN gameplay_battles b ON b.battle_id=c.battle_id
      WHERE c.battle_id=? AND c.opponent_id IS NULL
        AND c.npc_opponent_id IN ('npc_weak','npc_sad','npc_meme','npc_rin','npc_troll','npc_hot','npc_yuna','npc_queen','npc_veteran')
        AND json_extract(b.state_json,'$.participants.A.id')=p.person_id
        AND json_extract(b.state_json,'$.participants.A.role')='citizen'
        AND json_extract(b.state_json,'$.participants.B.id')=c.npc_opponent_id
        AND json_extract(b.state_json,'$.participants.B.role')='crowd'`).bind(battleId).first();
    if (!typed?.present) return { error: "TEXT_PARTICIPANTS_UNBOUND", status: 409 };
  }
  const manifestOffers = catalog.offers.slice().sort((a, b) =>
    (a.side + ":" + a.channel + ":" + a.offerId).localeCompare(b.side + ":" + b.channel + ":" + b.offerId));
  const manifestHash = await sha256hex(canonical({
    catalogVersion: catalog.catalogVersion,
    normalizationVersion: catalog.normalizationVersion,
    offers: manifestOffers,
  }));
  const writes = [
    db.prepare("INSERT INTO gameplay_battle_text_catalogs (battle_id,catalog_version,normalization_version,expected_offer_count,manifest_sha256,sealed,created_at_ms) VALUES (?,?,?,?,?,0,?)")
      .bind(battleId, catalog.catalogVersion, catalog.normalizationVersion, catalog.offers.length, manifestHash, Date.now()),
    ...catalog.offers.map(offer => db.prepare(
      "INSERT INTO gameplay_battle_text_offers (battle_id,side,channel,offer_id,phrase_text,word_signature) VALUES (?,?,?,?,?,?)"
    ).bind(battleId, offer.side, offer.channel, offer.offerId, offer.phraseText, offer.wordSignature)),
    db.prepare("UPDATE gameplay_battle_text_catalogs SET sealed=1 WHERE battle_id=? AND sealed=0").bind(battleId),
  ];
  try {
    await db.batch(writes);
    return { status: 201, catalogVersion: catalog.catalogVersion, normalizationVersion: catalog.normalizationVersion };
  } catch (error) {
    if (String(error).includes("TEXT_CATALOG_IMMUTABLE")) return { error: "TEXT_CATALOG_IMMUTABLE", status: 409 };
    if (String(error).includes("TEXT_CATALOG_TOO_LATE")) return { error: "TEXT_CATALOG_TOO_LATE", status: 409 };
    throw error;
  }
}

async function prepareTextIntent(db, battleId, side, body) {
  const catalog = await db.prepare("SELECT catalog_version,normalization_version FROM gameplay_battle_text_catalogs WHERE battle_id=? AND sealed=1")
    .bind(battleId).first();
  const supplied = Object.prototype.hasOwnProperty.call(body, "textIntent");
  if (!catalog) return supplied ? { error: "TEXT_NOT_ENABLED", status: 409 } : { value: null };
  if (!supplied || !exactObjectKeys(body.textIntent, TEXT_CHANNELS)) return { error: "TEXT_INTENT_REQUIRED", status: 409 };
  if (catalog.normalization_version !== TEXT_NORMALIZATION_VERSION) return { error: "TEXT_NORMALIZATION_UNSUPPORTED", status: 409 };
  const prepared = { catalogVersion: catalog.catalog_version, normalizationVersion: catalog.normalization_version };
  for (const channel of TEXT_CHANNELS) {
    const intent = body.textIntent[channel];
    if (!intent || typeof intent !== "object" || Array.isArray(intent) ||
        !Object.prototype.hasOwnProperty.call(intent, "offerId") ||
        Object.keys(intent).some(key => !["offerId", "finalText"].includes(key)) ||
        typeof intent.offerId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(intent.offerId) ||
        (Object.prototype.hasOwnProperty.call(intent, "finalText") && !validText(intent.finalText))) return { error: "INVALID_TEXT_INTENT", status: 400 };
    const offer = await db.prepare("SELECT phrase_text,word_signature FROM gameplay_battle_text_offers WHERE battle_id=? AND side=? AND channel=? AND offer_id=?")
      .bind(battleId, side, channel, intent.offerId).first();
    if (!offer) return { error: "UNKNOWN_TEXT_OFFER", status: 409 };
    const finalText = Object.prototype.hasOwnProperty.call(intent, "finalText") ? intent.finalText : offer.phrase_text;
    const signature = canonicalWordSignature(finalText);
    prepared[channel] = { offerId: intent.offerId, finalText, wordSignature: signature, wordsEdited: signature !== offer.word_signature };
  }
  return { value: prepared };
}

async function participantView(db, state, participantId) {
  const view = lifecycle.getPublicView(state, participantId);
  const side = state.participants.A?.id === participantId ? "A" : state.participants.B?.id === participantId ? "B" : null;
  if (!side) return view;
  const catalog = await db.prepare("SELECT catalog_version,normalization_version FROM gameplay_battle_text_catalogs WHERE battle_id=? AND sealed=1")
    .bind(state.battleId).first();
  if (!catalog) return view;
  if (state.phase !== "revealed" && !(state.phase === "final" && state.socialVoteTrigger === "NONE")) {
    const rows = await db.prepare("SELECT channel,offer_id,phrase_text FROM gameplay_battle_text_offers WHERE battle_id=? AND side=? ORDER BY channel,offer_id")
      .bind(state.battleId, side).all();
    const offers = rows.results || [];
    return { ...view, readyTextOffers: { catalogVersion: catalog.catalog_version,
      normalizationVersion: catalog.normalization_version,
      offers: catalog.catalog_version === "ordinary-chat-existing-lines-v1"
        ? offers.map(row => ({channel:row.channel,offerId:row.offer_id,text:row.phrase_text,
          tacticType:row.offer_id.split("_").at(-1)})) : offers } };
  }
  const rows = await db.prepare("SELECT side,attack_offer_id,attack_text,attack_words_edited,defense_offer_id,defense_text,defense_words_edited FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side")
    .bind(state.battleId).all();
  if ((rows.results || []).length !== 2) throw Error("TEXT_REVEAL_INCOMPLETE");
  return { ...view, committedTexts: Object.fromEntries(rows.results.map(row => [row.side, {
    attack: { offerId: row.attack_offer_id, text: row.attack_text, wordsEdited: row.attack_words_edited === 1 },
    defense: { offerId: row.defense_offer_id, text: row.defense_text, wordsEdited: row.defense_words_edited === 1 },
  }])) };
}

// Only an explicitly configured server-side reader may project a persisted
// terminal result. The view never derives a winner from ballot counts.
async function applySavedParticipantOutcome(view, readFinalOutcome) {
  if (!readFinalOutcome || view.phase !== "revealed" || view.socialOutcome !== "PENDING") return view;
  const result = await readFinalOutcome({
    battleId: view.battleId, version: view.version,
  });
  if (!result || result.battleId !== view.battleId || result.version !== view.version ||
      result.phase !== "final" || !["A_WIN", "B_WIN", "DRAW"].includes(result.recognizedOutcome) ||
      !["NONE", "A_SUPPORT", "B_SUPPORT"].includes(result.socialOutcome)) return view;
  return { ...view, phase: "final", recognizedOutcome: result.recognizedOutcome,
    socialOutcome: result.socialOutcome };
}

async function load(db, id) {
  const row = await db.prepare(
    "SELECT version,state_json FROM gameplay_battles WHERE battle_id=?"
  ).bind(id).first();
  if (!row) return null;
  const restored = lifecycle.restore(row.state_json);
  if (!restored.ok || restored.state.version !== row.version) throw Error("CORRUPT_BATTLE");
  return restored.state;
}

async function loadAuthorized(db, id, authorized) {
  // Keep authorization and the battle snapshot in one read statement. A
  // revocation committed before this query returns no state. A revoke after
  // this query's SQLite read snapshot may still race network response delivery.
  const row = await db.prepare(
    `SELECT b.version,b.state_json
     FROM gameplay_battles AS b
     JOIN gameplay_battle_capabilities AS c ON c.battle_id=b.battle_id
     WHERE b.battle_id=? AND c.side=? AND c.participant_id=?
       AND c.token_sha256=? AND c.status='active' AND c.generation=?
       AND json_extract(b.state_json,'$.participants.' || c.side || '.id')=c.participant_id`
  ).bind(id, authorized.side, authorized.participant_id,
    authorized.token_sha256, authorized.generation).first();
  if (!row) return null;
  const restored = lifecycle.restore(row.state_json);
  if (!restored.ok || restored.state.version !== row.version) throw Error("CORRUPT_BATTLE");
  return restored.state;
}

async function authorizePlayer(db, id, token) {
  if (!token) return null;
  const key = await sha256hex(token);
  return db.prepare(
    `SELECT side,participant_id,token_sha256,generation
     FROM gameplay_battle_capabilities
     WHERE battle_id=? AND token_sha256=? AND status='active'`
  ).bind(id, key).first();
}

async function storedReceipt(db, id, commandId) {
  return db.prepare(
    "SELECT fingerprint,code,event_ids_json,recorded_version FROM gameplay_command_receipts WHERE battle_id=? AND command_id=?"
  ).bind(id, commandId).first();
}

async function storedParticipantReceipt(db, id, commandId, authorized) {
  // Receipt disclosure is authorized by one SQL read that linearizes against
  // revocation/generation changes. A later revoke may race response delivery,
  // but a capability already revoked at this read cannot retrieve a receipt.
  return db.prepare(
    `SELECT r.fingerprint,r.code,r.event_ids_json,r.recorded_version
     FROM gameplay_command_receipts AS r
     WHERE r.battle_id=? AND r.command_id=?
       AND EXISTS (
         SELECT 1 FROM gameplay_battle_capabilities AS c
         WHERE c.battle_id=r.battle_id AND c.side=?
           AND c.participant_id=? AND c.token_sha256=?
           AND c.status='active' AND c.generation=?
       )`
  ).bind(id, commandId, authorized.side, authorized.participant_id,
    authorized.token_sha256, authorized.generation).first();
}

function transitionStatement(db, current, result, commandId, fingerprint, now) {
  const newlyEmitted = result.state.events.filter(x => result.eventIds.includes(x.eventId));
  if (newlyEmitted.length !== result.eventIds.length) throw Error("EVENT_SOURCE_MISMATCH");
  return db.prepare(
    `INSERT INTO gameplay_apply_transition (
       battle_id,expected_version,command_id,fingerprint,receipt_code,
       receipt_event_ids_json,next_state_json,events_json,trusted_now_ms)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).bind(
    current.battleId, current.version, commandId, fingerprint, result.code,
    JSON.stringify(result.eventIds), JSON.stringify(result.state), JSON.stringify(newlyEmitted), now,
  );
}

function textTransitionStatement(db, current, result, commandId, fingerprint, now, authorized, textIntent) {
  const newlyEmitted = result.state.events.filter(x => result.eventIds.includes(x.eventId));
  if (newlyEmitted.length !== result.eventIds.length) throw Error("EVENT_SOURCE_MISMATCH");
  return db.prepare(
    `INSERT INTO gameplay_apply_participant_text_transition (battle_id,expected_version,command_id,fingerprint,receipt_code,receipt_event_ids_json,next_state_json,events_json,trusted_now_ms,capability_side,capability_token_sha256,expected_generation,catalog_version,normalization_version,attack_offer_id,attack_text,attack_signature,attack_words_edited,defense_offer_id,defense_text,defense_signature,defense_words_edited) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(current.battleId, current.version, commandId, fingerprint, result.code, JSON.stringify(result.eventIds),
    JSON.stringify(result.state), JSON.stringify(newlyEmitted), now, authorized.side, authorized.token_sha256, authorized.generation,
    textIntent.catalogVersion, textIntent.normalizationVersion, textIntent.attack.offerId, textIntent.attack.finalText,
    textIntent.attack.wordSignature, Number(textIntent.attack.wordsEdited), textIntent.defense.offerId,
    textIntent.defense.finalText, textIntent.defense.wordSignature, Number(textIntent.defense.wordsEdited));
}
function insertTransition(db, current, result, commandId, fingerprint, now) {
  return runJointFixtureTransition(db,transitionStatement(db,current,result,commandId,fingerprint,now),result.state,now);
}

function insertParticipantTransition(db, current, result, commandId, fingerprint, now, authorized) {
  const newlyEmitted = result.state.events.filter(x => result.eventIds.includes(x.eventId));
  if (newlyEmitted.length !== result.eventIds.length) throw Error("EVENT_SOURCE_MISMATCH");
  return db.prepare(
    `INSERT INTO gameplay_apply_participant_transition (
       battle_id,expected_version,command_id,fingerprint,receipt_code,
       receipt_event_ids_json,next_state_json,events_json,trusted_now_ms,
       capability_side,capability_token_sha256,expected_generation)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    current.battleId, current.version, commandId, fingerprint, result.code,
    JSON.stringify(result.eventIds), JSON.stringify(result.state), JSON.stringify(newlyEmitted), now,
    authorized.side, authorized.token_sha256, authorized.generation,
  ).run();
}

async function registerPerson(db, idempotencyKey) {
  const keyHash = await sha256hex("chat05a:person-registration:v1:" + idempotencyKey);
  const prior = await db.prepare(
    "SELECT person_id FROM gameplay_person_registration_requests WHERE idempotency_key_sha256=?"
  ).bind(keyHash).first();
  if (prior) return { personId: prior.person_id, status: 200 };
  const personId = crypto.randomUUID();
  const now = Date.now();
  try {
    await db.batch([
      db.prepare("INSERT INTO gameplay_persons (person_id,created_at_ms) VALUES (?,?)")
        .bind(personId, now),
      db.prepare("INSERT INTO gameplay_person_registration_requests (idempotency_key_sha256,person_id,created_at_ms) VALUES (?,?,?)")
        .bind(keyHash, personId, now),
    ]);
  } catch (error) {
    const winner = await db.prepare(
      "SELECT person_id FROM gameplay_person_registration_requests WHERE idempotency_key_sha256=?"
    ).bind(keyHash).first();
    if (winner) return { personId: winner.person_id, status: 200 };
    throw error;
  }
  return { personId, status: 201 };
}

function validPersonId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

async function issueSpectatorCapability(db, battleId, personId, expectedGeneration) {
  if (!validPersonId(personId) || !Number.isSafeInteger(expectedGeneration) ||
      expectedGeneration < 0 || expectedGeneration >= 9007199254740991) {
    return { error: "INVALID_SPECTATOR_CAPABILITY_REQUEST", status: 400 };
  }
  const battle = await db.prepare("SELECT 1 AS found FROM gameplay_battles WHERE battle_id=?")
    .bind(battleId).first();
  if (!battle) return { error: "BATTLE_NOT_FOUND", status: 404 };
  const person = await db.prepare("SELECT person_id FROM gameplay_persons WHERE person_id=?")
    .bind(personId).first();
  if (!person) return { error: "PERSON_NOT_FOUND", status: 404 };
  const participant = await db.prepare(
    "SELECT 1 AS found FROM gameplay_battle_persons WHERE battle_id=? AND person_id=?"
  ).bind(battleId, personId).first();
  if (participant) return { error: "PARTICIPANT_CANNOT_RECEIVE_SPECTATOR_CAPABILITY", status: 409 };

  const current = await db.prepare(
    "SELECT status,generation FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?"
  ).bind(battleId, personId).first();
  if ((expectedGeneration === 0 && current) ||
      (expectedGeneration > 0 && (!current || current.generation !== expectedGeneration))) {
    return { error: "STALE_GENERATION", status: 409 };
  }

  const token = newCapability();
  const digest = await sha256hex(token);
  const now = Date.now();
  if (expectedGeneration === 0) {
    try {
      await db.prepare(
        `INSERT INTO gameplay_battle_spectator_capabilities
         (battle_id,person_id,token_sha256,created_at_ms,status,generation)
         VALUES (?,?,?,?,'active',1)`
      ).bind(battleId, personId, digest, now).run();
    } catch (_) {
      return { error: "STALE_GENERATION", status: 409 };
    }
    return { personId, token, generation: 1, status: 201 };
  }
  const updated = await db.prepare(
    `UPDATE gameplay_battle_spectator_capabilities
     SET token_sha256=?,status='active',generation=generation+1
     WHERE battle_id=? AND person_id=? AND generation=?
     RETURNING generation`
  ).bind(digest, battleId, personId, expectedGeneration).all();
  const row = updated.results?.[0];
  if (!row) return { error: "STALE_GENERATION", status: 409 };
  return { personId, token, generation: row.generation, status: 200 };
}

async function revokeSpectatorCapability(db, battleId, personId, expectedGeneration) {
  if (!validPersonId(personId) || !Number.isSafeInteger(expectedGeneration) ||
      expectedGeneration < 1 || expectedGeneration >= 9007199254740991) {
    return { error: "INVALID_EXPECTED_GENERATION", status: 400 };
  }
  const updated = await db.prepare(
    `UPDATE gameplay_battle_spectator_capabilities
     SET status='revoked',generation=generation+1
     WHERE battle_id=? AND person_id=? AND status='active' AND generation=?
     RETURNING generation`
  ).bind(battleId, personId, expectedGeneration).all();
  const row = updated.results?.[0];
  if (!row) return { error: "STALE_GENERATION", status: 409 };
  return { personId, capabilityStatus: "revoked", generation: row.generation };
}

async function authorizeSpectator(db, battleId, token) {
  if (!token) return null;
  const tokenHash = await sha256hex(token);
  return db.prepare(
    `SELECT c.person_id,c.token_sha256,c.generation,v.vote_id
     FROM gameplay_battle_spectator_capabilities c
     JOIN gameplay_social_votes v ON v.battle_id=c.battle_id AND v.status='open'
     WHERE c.battle_id=? AND c.token_sha256=? AND c.status='active'`
  ).bind(battleId, tokenHash).first();
}

async function readBallot(db, voteId, personId) {
  return db.prepare(
    "SELECT choice FROM gameplay_social_ballots WHERE vote_id=? AND person_id=?"
  ).bind(voteId, personId).first();
}

function socialVotePolicy(env) {
  const quorum = Number(env.SOCIAL_VOTE_QUORUM);
  const durationMs = Number(env.SOCIAL_VOTE_DURATION_MS);
  if (!Number.isSafeInteger(quorum) || quorum < 3 || quorum > 101 || quorum % 2 !== 1 ||
      !Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > 604800000) {
    throw Error("SOCIAL_VOTE_POLICY_MISSING_OR_INVALID");
  }
  return { quorum, durationMs };
}

async function ensureSocialVoteDeadline(db, voteId, policy) {
  let row = await db.prepare(
    `SELECT vote_id,opened_at_ms,duration_ms,deadline_at_ms,quorum,status,closed_at_ms,
            human_count,npc_count,count_a,count_b,final_choice
     FROM gameplay_social_vote_deadlines WHERE vote_id=?`
  ).bind(voteId).first();
  if (!row) return { error: "SOCIAL_VOTE_NOT_FOUND", status: 404 };
  if (row.status === "unconfigured") {
    const ballots = await db.prepare(
      "SELECT COUNT(*) AS count FROM gameplay_social_ballots WHERE vote_id=?"
    ).bind(voteId).first();
    if (Number(ballots?.count) > policy.quorum) {
      return { error: "LEGACY_BALLOTS_EXCEED_CONFIGURED_QUORUM", status: 503 };
    }
    const deadlineAtMs = row.opened_at_ms + policy.durationMs;
    if (!Number.isSafeInteger(deadlineAtMs)) return { error: "SOCIAL_VOTE_DEADLINE_OVERFLOW", status: 503 };
    await db.prepare(
      `UPDATE gameplay_social_vote_deadlines
       SET duration_ms=?,deadline_at_ms=?,quorum=?,status='open'
       WHERE vote_id=? AND status='unconfigured'`
    ).bind(policy.durationMs, deadlineAtMs, policy.quorum, voteId).run();
    row = await db.prepare(
      `SELECT vote_id,opened_at_ms,duration_ms,deadline_at_ms,quorum,status,closed_at_ms,
              human_count,npc_count,count_a,count_b,final_choice
       FROM gameplay_social_vote_deadlines WHERE vote_id=?`
    ).bind(voteId).first();
  }
  if (row.status === "legacy_closed") return { error: "LEGACY_CLOSED_VOTE_HAS_NO_CHAT05B_RESULT", status: 503 };
  return row;
}

async function socialVoteCounts(db, voteId) {
  return db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM gameplay_social_ballots WHERE vote_id=?) AS human_count,
       (SELECT COUNT(*) FROM gameplay_social_npc_ballots WHERE vote_id=?) AS npc_count,
       (SELECT COUNT(*) FROM gameplay_social_ballots WHERE vote_id=? AND choice='A')+
       (SELECT COUNT(*) FROM gameplay_social_npc_ballots WHERE vote_id=? AND choice='A') AS count_a,
       (SELECT COUNT(*) FROM gameplay_social_ballots WHERE vote_id=? AND choice='B')+
       (SELECT COUNT(*) FROM gameplay_social_npc_ballots WHERE vote_id=? AND choice='B') AS count_b`
  ).bind(voteId, voteId, voteId, voteId, voteId, voteId).first();
}

async function deterministicFixtureChoice(voteId, slot) {
  const digest = await sha256hex("chat05b-deterministic-fixture-v1:" + voteId + ":" + slot);
  return (parseInt(digest.slice(0, 2), 16) & 1) === 0 ? "A" : "B";
}

async function closedVoteResult(db, voteId) {
  const row = await db.prepare(
    `SELECT vote_id,opened_at_ms,deadline_at_ms,quorum,status,closed_at_ms,
            human_count,npc_count,count_a,count_b,final_choice
     FROM gameplay_social_vote_deadlines WHERE vote_id=?`
  ).bind(voteId).first();
  if (!row) return { error: "SOCIAL_VOTE_NOT_FOUND", status: 404 };
  const counts = await socialVoteCounts(db, voteId);
  return {
    voteId: row.vote_id, voteStatus: row.status, openedAtMs: row.opened_at_ms,
    deadlineAtMs: row.deadline_at_ms, quorum: row.quorum,
    humanVotes: Number(counts.human_count), npcVotes: Number(counts.npc_count),
    countA: Number(counts.count_a), countB: Number(counts.count_b),
    finalChoice: row.final_choice, closedAtMs: row.closed_at_ms,
  };
}

async function closeSocialVoteIfDue(db, voteId, now, policy) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const session = await ensureSocialVoteDeadline(db, voteId, policy);
    if (session.error) return session;
    if (session.status === "closed") return closedVoteResult(db, voteId);
    if (now < session.deadline_at_ms) return { error: "VOTE_NOT_DUE", status: 409 };

    const counts = await socialVoteCounts(db, voteId);
    const humanCount = Number(counts.human_count), priorNpcCount = Number(counts.npc_count);
    const quorum = Number(session.quorum);
    if (humanCount + priorNpcCount > quorum) {
      const latest = await ensureSocialVoteDeadline(db, voteId, policy);
      if (!latest.error && latest.status === "closed") return closedVoteResult(db, voteId);
      return { error: "SOCIAL_VOTE_QUORUM_INVARIANT_BROKEN", status: 503 };
    }
    const existingSlots = await db.prepare(
      "SELECT fixture_slot FROM gameplay_social_npc_ballots WHERE vote_id=?"
    ).bind(voteId).all();
    const used = new Set((existingSlots.results || []).map(row => Number(row.fixture_slot)));
    const missing = quorum - humanCount - priorNpcCount;
    // Explicit ordinary disposable fixture only. Unregistered/live and legacy
    // votes retain the exact existing deterministic fixture path.
    const named = await planJointFixtureNamedNpcVotes(db,voteId,{quorum,missing,usedSlots:used,
      fallbackChoice:slot=>deterministicFixtureChoice(voteId,slot)});
    if(named?.error){
      const latest=await ensureSocialVoteDeadline(db,voteId,policy);
      if(!latest.error&&latest.status==="closed")return closedVoteResult(db,voteId);
      return {error:"ORDINARY_NAMED_FIXTURE_PLAN_UNAVAILABLE",status:503};
    }
    const fixtureRows = named?.rows || [];
    if(!named)for (let slot = 1; fixtureRows.length < missing && slot <= quorum; slot++) {
      if (used.has(slot)) continue;
      fixtureRows.push({ slot, choice: await deterministicFixtureChoice(voteId, slot) });
    }
    const allChoices = fixtureRows.map(row => row.choice);
    const a = Number(counts.count_a) + allChoices.filter(choice => choice === "A").length;
    const b = Number(counts.count_b) + allChoices.filter(choice => choice === "B").length;
    const winner = a > b ? "A" : b > a ? "B" : null;
    if (!winner || humanCount + priorNpcCount + fixtureRows.length !== quorum) {
      // A concurrent closer may have committed between our tally read and NPC
      // roster read. Return its durable result instead of a stale-snapshot FAIL.
      const latest = await ensureSocialVoteDeadline(db, voteId, policy);
      if (!latest.error && latest.status === "closed") return closedVoteResult(db, voteId);
      continue;
    }
    const inserts = fixtureRows.map(row => named ? db.prepare(
      `INSERT INTO gameplay_social_npc_ballots (vote_id,fixture_slot,fixture_version,choice,cast_at_ms,ordinary_npc_id,ordinary_judge_version)
       SELECT ?,?,?,?,?,?,? WHERE EXISTS (
         SELECT 1 FROM gameplay_social_vote_deadlines d
         WHERE d.vote_id=? AND d.status='open' AND d.deadline_at_ms<=?
       )`
    ).bind(voteId,row.slot,"chat05b-deterministic-fixture-v1",row.choice,now,row.npcId,"ordinary_style_v1",voteId,now) : db.prepare(
      `INSERT INTO gameplay_social_npc_ballots (vote_id,fixture_slot,fixture_version,choice,cast_at_ms)
       SELECT ?,?,?,?,? WHERE EXISTS (
         SELECT 1 FROM gameplay_social_vote_deadlines d
         WHERE d.vote_id=? AND d.status='open' AND d.deadline_at_ms<=?
       )`
    ).bind(voteId, row.slot, "chat05b-deterministic-fixture-v1", row.choice, now, voteId, now));
    const close = db.prepare(
      `UPDATE gameplay_social_vote_deadlines
       SET status='closed',closed_at_ms=?,human_count=?,npc_count=?,count_a=?,count_b=?,final_choice=?
       WHERE vote_id=? AND status='open' AND deadline_at_ms<=?`
    ).bind(now, humanCount, priorNpcCount + fixtureRows.length, a, b, winner, voteId, now);
    try {
      await runJointFixtureVoteClose(db,[...inserts,close],voteId,winner,named?.rows??null,now);
    } catch (_) {
      // Another closer may have committed first; return its immutable result.
      // Otherwise a racing human write or injected failure is retried from a
      // fresh snapshot after D1 has rolled the entire batch back.
      const latest = await ensureSocialVoteDeadline(db, voteId, policy);
      if (!latest.error && latest.status === "closed") return closedVoteResult(db, voteId);
      continue;
    }
    const result = await closedVoteResult(db, voteId);
    if (result.voteStatus === "closed") return result;
  }
  return { error: "SOCIAL_VOTE_CLOSE_RETRY_REQUIRED", status: 503 };
}

async function recoverExpiredSocialVotes(db, now, policy, limit = 100) {
  const rows = await db.prepare(
    `SELECT vote_id FROM gameplay_social_vote_deadlines
     WHERE status IN ('open','unconfigured') AND opened_at_ms+COALESCE(duration_ms,?)<=?
       AND (status='open' OR (SELECT COUNT(*) FROM gameplay_social_ballots b
                              WHERE b.vote_id=gameplay_social_vote_deadlines.vote_id)<=?)
     ORDER BY opened_at_ms,vote_id LIMIT ?`
  ).bind(policy.durationMs, now, policy.quorum, limit).all();
  for (const row of rows.results || []) {
    await closeSocialVoteIfDue(db, row.vote_id, now, policy);
  }
}

// R2 candidate-only: the trusted signed-create effect is the durable origin;
// the current owner pair is an additional scope fence, not provenance itself.
const SIGNED_PILOT_FINALIZE = Symbol("signed-pilot-finalize");
const signedPilotOriginSQL = `
  FROM gameplay_battles b
  JOIN gameplay_chat_battle_creates c ON c.battle_id=b.battle_id
  JOIN gameplay_owner_battle_pair p ON p.singleton=1 AND (
    (c.actor_id=p.a_person AND c.opponent_id=p.b_person) OR
    (c.actor_id=p.b_person AND c.opponent_id=p.a_person))
  JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=b.battle_id AND cat.sealed=1
  JOIN gameplay_battle_persons pa ON pa.battle_id=b.battle_id AND pa.side='A' AND pa.person_id=c.actor_id
  JOIN gameplay_battle_persons pb ON pb.battle_id=b.battle_id AND pb.side='B' AND pb.person_id=c.opponent_id
  WHERE json_extract(c.genesis_json,'$.battleId')=b.battle_id
    AND json_extract(c.genesis_json,'$.participants.A.id')=c.actor_id
    AND json_extract(c.genesis_json,'$.participants.B.id')=c.opponent_id
    AND json_extract(b.state_json,'$.battleId')=b.battle_id
    AND json_extract(b.state_json,'$.participants.A.id')=c.actor_id
    AND json_extract(b.state_json,'$.participants.B.id')=c.opponent_id
`;

// Separate ordinary scope; the existing pilot origin and owner fence remain unchanged.
const ordinarySignedOriginSQL = `
  FROM gameplay_battles b
  JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id
  JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=b.battle_id
  JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=b.battle_id AND cat.sealed=1
  JOIN gameplay_battle_persons pa ON pa.battle_id=b.battle_id AND pa.side='A' AND pa.person_id=c.actor_id
  JOIN gameplay_battle_persons pb ON pb.battle_id=b.battle_id AND pb.side='B' AND pb.person_id=c.opponent_id
  WHERE json_extract(c.genesis_json,'$.battleId')=b.battle_id
    AND json_extract(c.genesis_json,'$.participants.A.id')=c.actor_id
    AND json_extract(c.genesis_json,'$.participants.B.id')=c.opponent_id
    AND json_extract(b.state_json,'$.battleId')=b.battle_id
    AND json_extract(b.state_json,'$.participants.A.id')=c.actor_id
    AND json_extract(b.state_json,'$.participants.B.id')=c.opponent_id
`;

// Explicit mixed typed ordinary fixture origin: one signed citizen A and
// one authenticated-by-server NPC ready receipt B. No membership or bearer
// is synthesized for B and the legacy origin remains unchanged.
const ordinaryTypedNpcOriginSQL = `
 FROM gameplay_battles b
 JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id
 JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=b.battle_id AND c.opponent_id IS NULL
 JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=b.battle_id AND cat.sealed=1
 JOIN gameplay_battle_persons pa ON pa.battle_id=b.battle_id AND pa.side='A' AND pa.person_id=c.actor_id
 JOIN gameplay_battle_text_commits npc ON npc.battle_id=b.battle_id AND npc.side='B' AND npc.ordinary_npc_id=c.npc_opponent_id
 WHERE npc.signed_session_id IS NULL AND npc.signed_nonce IS NULL
 AND NOT EXISTS (SELECT 1 FROM gameplay_battle_persons pb WHERE pb.battle_id=b.battle_id AND pb.side='B')
 AND json_extract(c.genesis_json,'$.participants.A.id')=c.actor_id
 AND json_extract(c.genesis_json,'$.participants.B.id')=c.npc_opponent_id
 AND json_extract(b.state_json,'$.participants.A.id')=c.actor_id
 AND json_extract(b.state_json,'$.participants.B.id')=c.npc_opponent_id
 AND json_extract(b.state_json,'$.participants.B.role')='crowd'
`;

// One native finalization algorithm for an already-established game origin.
async function finalizeNoVoteFromOrigin(db, id, now, originSQL) {
  if (!Number.isSafeInteger(now) || now < 0) return false;
  const commandId = "system:finalize:" + id;
  for (let attempt = 0; attempt < MAX_COMMAND_RETRIES; attempt++) {
    const row = await db.prepare(`SELECT b.version,b.state_json,b.updated_at_ms ${originSQL} AND b.battle_id=?`).bind(id).first();
    if (!row || now < row.updated_at_ms) return false;
    const restored = lifecycle.restore(row.state_json);
    if (!restored.ok || restored.state.version !== row.version) throw Error("CORRUPT_BATTLE");
    const state = restored.state;
    if (state.socialVoteTrigger !== "NONE" || state.socialOutcome !== "NONE" ||
        !["A_WIN", "B_WIN"].includes(state.mechanicalOutcome)) return false;
    const fingerprint = canonical({actor: "system", type: "finalize", recognizedOutcome: state.mechanicalOutcome});
    const prior = await storedReceipt(db, id, commandId);
    if (prior) return prior.fingerprint === fingerprint && prior.code === "FINALIZED" && state.phase === "final" && state.recognizedOutcome === state.mechanicalOutcome;
    if (state.phase !== "revealed" || state.recognizedOutcome !== "PENDING") return false;
    const vote = await db.prepare("SELECT 1 AS present FROM gameplay_social_votes WHERE battle_id=?").bind(id).first();
    if (vote) return false;
    const result = lifecycle.execute(state, {commandId, expectedVersion: state.version, type: "finalize", actorId: "system", recognizedOutcome: state.mechanicalOutcome}, now);
    if (!result.ok) return false;
    try {
      await insertTransition(db, state, result, commandId, fingerprint, now);
      return true;
    } catch (error) {
      if (!String(error).includes("VERSION_CONFLICT") && !String(error).includes("COMMAND_ID_REUSE")) throw error;
    }
  }
  return false;
}

function finalizeSignedNoVote(db,id,now){
  return finalizeNoVoteFromOrigin(db,id,now,signedPilotOriginSQL);
}
function finalizeOrdinaryNoVote(db,id,now){
  if(!hasScopedOrdinaryFixture(db))return false;
  return finalizeNoVoteFromOrigin(db,id,now,ordinarySignedOriginSQL);
}
async function recoverOrdinaryNoVotes(db,now,allowTypedOrdinaryNpc=false){
  if(!hasScopedOrdinaryFixture(db))return;
  const origins=allowTypedOrdinaryNpc===true?[ordinarySignedOriginSQL,ordinaryTypedNpcOriginSQL]:[ordinarySignedOriginSQL];
  for(const origin of origins){
    const rows=await db.prepare(`SELECT b.battle_id ${origin}
      AND b.phase='revealed' AND json_extract(b.state_json,'$.socialVoteTrigger')='NONE'
      AND json_extract(b.state_json,'$.socialOutcome')='NONE'
      AND json_extract(b.state_json,'$.recognizedOutcome')='PENDING'
      ORDER BY b.updated_at_ms,b.battle_id LIMIT 100`).all();
    for(const row of rows.results||[]){
      try{await finalizeNoVoteFromOrigin(db,row.battle_id,now,origin);}
      catch(_){ /* next existing scheduled recovery retries */ }
    }
  }
}

// The explicit isolated ordinary owner has no generic administrator token.
// Recover its own already typed native NPC encounter only; legacy scheduling
// and configured admin policy remain unchanged.
async function recoverOrdinaryTypedNpcRounds(db,now,policy,allowVote){
  if(!hasScopedOrdinaryFixture(db))return;
  const rows=await db.prepare(`SELECT b.battle_id,b.phase ${ordinaryTypedNpcOriginSQL}
    AND (b.phase='committed' OR (b.phase IN ('created','waiting') AND json_extract(b.state_json,'$.deadlineAt')<=?))
    ORDER BY b.updated_at_ms,b.battle_id LIMIT 100`).bind(now).all();
  for(const row of rows.results||[]){
    try{
      if(row.phase==='committed')await applySystem(db,row.battle_id,'reveal',()=>policy,allowVote===true);
      else await applySystem(db,row.battle_id,'expire');
    }catch(_){ /* next existing scoped recovery retries */ }
  }
}

// Recovery for the current signed pilot only. Older replays (including a
// previous zero-ballot draw) and unrelated battles retain their stored state.
async function recoverCurrentSignedBattle(db, now, policy) {
  const current = await db.prepare(
    `SELECT b.battle_id AS battleId,b.phase,json_extract(b.state_json,'$.deadlineAt') AS deadlineAt
     FROM gameplay_owner_battle_pair p
     JOIN gameplay_chat_battle_creates c ON
       (c.actor_id=p.a_person AND c.opponent_id=p.b_person) OR
       (c.actor_id=p.b_person AND c.opponent_id=p.a_person)
     JOIN gameplay_battles b ON b.battle_id=c.battle_id
     WHERE p.singleton=1
     ORDER BY c.created_at_ms DESC,c.battle_id DESC LIMIT 1`
  ).first();
  if (!current) return;
  if (current.phase === "committed") {
    try { await applySystem(db, current.battleId, "reveal", () => policy); }
    catch (_) { /* retry the current reveal later */ }
  } else if (["created", "waiting"].includes(current.phase) &&
      Number.isSafeInteger(current.deadlineAt) && current.deadlineAt <= now) {
    // Use the existing canonical timeout transition for the current pilot.
    try { await applySystem(db, current.battleId, "expire"); }
    catch (_) { /* next approved recovery pass retries */ }
  }
  // Recover the current signed pilot only. Older replay/history battles
  // retain their stored state, as required by the existing lifecycle contract.
  if (["committed", "revealed"].includes(current.phase)) {
    try { await finalizeSignedNoVote(db, current.battleId, now); }
    catch (_) { /* retry current completion on a later recovery pass */ }
  }
  const due = await db.prepare(
    `SELECT d.vote_id AS voteId FROM gameplay_social_votes v
     JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id
     WHERE v.battle_id=? AND d.status='open' AND d.deadline_at_ms<=?`
  ).bind(current.battleId, now).first();
  if (due) await closeSocialVoteIfDue(db, due.voteId, now, policy);
}

async function castSocialBallot(db, battleId, auth, token, choice) {
  const existing = await readBallot(db, auth.vote_id, auth.person_id);
  if (existing) return existing.choice === choice
    ? { voteId: auth.vote_id, choice, replayed: true }
    : { error: "BALLOT_IMMUTABLE", status: 409 };
  try {
    await db.prepare(
      `INSERT INTO gameplay_cast_social_vote
       (battle_id,vote_id,token_sha256,expected_generation,choice,trusted_now_ms)
       VALUES (?,?,?,?,?,?)`
    ).bind(battleId, auth.vote_id, auth.token_sha256, auth.generation, choice, Date.now()).run();
    return { voteId: auth.vote_id, choice, replayed: false };
  } catch (error) {
    // A concurrent retry may have won the unique (voteId, personId) insert.
    // Reauthorize after the failed insert so a concurrent revoke fails closed.
    const current = await authorizeSpectator(db, battleId, token);
    if (!current || current.person_id !== auth.person_id ||
        current.vote_id !== auth.vote_id || current.generation !== auth.generation) {
      return { error: "UNAUTHORIZED", status: 401 };
    }
    const winner = await readBallot(db, auth.vote_id, auth.person_id);
    if (winner) return winner.choice === choice
      ? { voteId: auth.vote_id, choice, replayed: true }
      : { error: "BALLOT_IMMUTABLE", status: 409 };
    if (String(error).includes("INVALID_SPECTATOR_CAPABILITY")) {
      return { error: "UNAUTHORIZED", status: 401 };
    }
    throw error;
  }
}

async function storedCreation(db, idempotencyHash) {
  return db.prepare(
    `SELECT idempotency_key_sha256,request_fingerprint_sha256,battle_id,deadline_at_ms,
            lifecycle_state,recovery_key_version,recovery_nonce_base64url,
            capabilities_ciphertext_base64url,original_a_token_sha256,
            original_a_generation,original_b_token_sha256,original_b_generation
     FROM gameplay_battle_creations WHERE idempotency_key_sha256=?`
  ).bind(idempotencyHash).first();
}

async function recoverCreation(row, fingerprint, idempotencyHash, env) {
  if (row.request_fingerprint_sha256 !== null && row.request_fingerprint_sha256 !== fingerprint) {
    return { error: "IDEMPOTENCY_KEY_REUSE", status: 409 };
  }
  if (row.lifecycle_state !== "RECOVERABLE") {
    return { error: "CREATION_RECOVERY_CLOSED", status: 410 };
  }
  // One SQL snapshot proves that recovery remains open and that both original
  // capability digests and generations are still active. A subsequent revoke
  // may race delivery, but its SQL update also invalidates these credentials.
  const eligible = await env.DB.prepare(
    `SELECT a.participant_id AS participant_a_id,
            b.participant_id AS participant_b_id
     FROM gameplay_battle_creations r
     JOIN gameplay_battle_capabilities a ON a.battle_id=r.battle_id AND a.side='A'
     JOIN gameplay_battle_capabilities b ON b.battle_id=r.battle_id AND b.side='B'
     WHERE r.idempotency_key_sha256=? AND r.lifecycle_state='RECOVERABLE'
       AND r.request_fingerprint_sha256=?
       AND a.status='active' AND a.token_sha256=r.original_a_token_sha256
       AND a.generation=r.original_a_generation
       AND b.status='active' AND b.token_sha256=r.original_b_token_sha256
       AND b.generation=r.original_b_generation`
  ).bind(idempotencyHash, fingerprint).first();
  if (!eligible) return { error: "CREATION_RECOVERY_CLOSED", status: 410 };
  const keyring = recoveryKeyring(env);
  const aad = canonical({
    purpose: "chat03b2-battle-create-v1", idempotencyHash, fingerprint,
    battleId: row.battle_id, deadlineAt: row.deadline_at_ms,
    keyVersion: row.recovery_key_version,
  });
  const recovered = await decryptCapabilities(row, keyring, aad);
  if (recovered.deadlineAt !== row.deadline_at_ms) throw Error("CREATE_RECOVERY_RECORD_INVALID");
  if (eligible.participant_a_id !== recovered.capabilities.A.participantId ||
      eligible.participant_b_id !== recovered.capabilities.B.participantId ||
      await sha256hex(recovered.capabilities.A.token) !== row.original_a_token_sha256 ||
      await sha256hex(recovered.capabilities.B.token) !== row.original_b_token_sha256) {
    throw Error("CREATE_RECOVERY_RECORD_INVALID");
  }
  return { battleId: row.battle_id, ...recovered, status: 200 };
}

async function createBattle(db, body, env, idempotencyKey) {
  if (!exactKeys(body, ["participants", "personIds"])) return { error: "INVALID_CREATE", status: 400 };
  const ps = body.participants;
  const personIds = body.personIds;
  if (!ps || !participantValid(ps.A) || !participantValid(ps.B) ||
      !exactKeys(ps, ["A", "B"]) || ps.A.id === ps.B.id) {
    return { error: "INVALID_PARTICIPANTS", status: 400 };
  }
  if (!personIds || !exactKeys(personIds, ["A", "B"]) ||
      !validPersonId(personIds.A) || !validPersonId(personIds.B) ||
      personIds.A === personIds.B) return { error: "INVALID_PERSON_BINDINGS", status: 400 };
  const registered = await db.prepare(
    "SELECT COUNT(*) AS count FROM gameplay_persons WHERE person_id IN (?,?)"
  ).bind(personIds.A, personIds.B).first();
  if (registered?.count !== 2) return { error: "PERSON_NOT_FOUND", status: 409 };
  const idempotencyHash = await sha256hex("chat03b2:create-battle:v1:" + idempotencyKey);
  const fingerprint = await sha256hex(canonical({ participants: ps, personIds }));
  const prior = await storedCreation(db, idempotencyHash);
  if (prior) return recoverCreation(prior, fingerprint, idempotencyHash, env);
  const now = Date.now();
  const deadline = now + config(env);
  if (!Number.isSafeInteger(deadline)) return { error: "INVALID_DEADLINE", status: 500 };
  const id = crypto.randomUUID();
  const created = lifecycle.createBattle({
    battleId: id, participants: ps, createdAt: now, deadlineAt: deadline,
  });
  if (!created.ok) return { error: "INVALID_CREATE", status: 400 };
  const a = newCapability(), b = newCapability();
  const digestA = await sha256hex(a), digestB = await sha256hex(b);
  const generation = 1;
  const { keys, currentVersion } = recoveryKeyring(env);
  const aad = canonical({
    purpose: "chat03b2-battle-create-v1", idempotencyHash, fingerprint,
    battleId: id, deadlineAt: deadline, keyVersion: currentVersion,
  });
  const encrypted = await encryptCapabilities({
    deadlineAt: deadline,
    capabilities: {
      A: { participantId: ps.A.id, token: a },
      B: { participantId: ps.B.id, token: b },
    },
  }, currentVersion, keys[currentVersion], aad);
  const writes = [
    db.prepare(
      "INSERT INTO gameplay_create_battle (battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)"
    ).bind(id, JSON.stringify(created.state), JSON.stringify(created.state.events[0]), now),
    db.prepare(
      "INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)"
    ).bind(id, "A", personIds.A),
    db.prepare(
      "INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)"
    ).bind(id, "B", personIds.B),
    db.prepare(
      `INSERT INTO gameplay_battle_capabilities
       (battle_id,side,participant_id,token_sha256,created_at_ms,status,generation)
       VALUES (?,?,?,?,?,'active',?)`
    ).bind(id, "A", ps.A.id, digestA, now, generation),
    db.prepare(
      `INSERT INTO gameplay_battle_capabilities
       (battle_id,side,participant_id,token_sha256,created_at_ms,status,generation)
       VALUES (?,?,?,?,?,'active',?)`
    ).bind(id, "B", ps.B.id, digestB, now, generation),
    db.prepare(
      `INSERT INTO gameplay_battle_creations
       (idempotency_key_sha256,request_fingerprint_sha256,battle_id,deadline_at_ms,
        lifecycle_state,recovery_key_version,recovery_nonce_base64url,
        capabilities_ciphertext_base64url,original_a_token_sha256,original_a_generation,
        original_b_token_sha256,original_b_generation,created_at_ms)
       VALUES (?,?,?,?, 'RECOVERABLE',?,?,?,?,?,?,?,?)`
    ).bind(idempotencyHash, fingerprint, id, deadline, encrypted.keyVersion,
      encrypted.nonce, encrypted.ciphertext, digestA, generation, digestB, generation, now),
  ];
  // The unique idempotency hash arbitrates concurrent creates. D1 batch is
  // one transaction, so a losing request cannot leave a second genesis.
  try {
    await db.batch(writes);
  } catch (error) {
    const winner = await storedCreation(db, idempotencyHash);
    if (winner) return recoverCreation(winner, fingerprint, idempotencyHash, env);
    throw error;
  }
  return { battleId: id, deadlineAt: deadline, capabilities: {
    A: { participantId: ps.A.id, token: a },
    B: { participantId: ps.B.id, token: b },
  }, status: 201 };
}

async function mutateCapability(db, battleId, side, operation, expectedGeneration) {
  if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 1 ||
      expectedGeneration >= 9007199254740991) {
    return { error: "INVALID_EXPECTED_GENERATION", status: 400 };
  }
  const current = await db.prepare(
    `SELECT participant_id,status,generation FROM gameplay_battle_capabilities
     WHERE battle_id=? AND side=?`
  ).bind(battleId, side).first();
  if (!current) return { error: "BATTLE_OR_CAPABILITY_NOT_FOUND", status: 404 };
  if (current.generation !== expectedGeneration) return { error: "STALE_GENERATION", status: 409 };
  if (operation === "revoke" && current.status !== "active") {
    return { error: "CAPABILITY_NOT_ACTIVE", status: 409 };
  }

  // A replacement response is the sole disclosure of its fresh bearer token.
  // If that response is lost, never replay the POST: inspect the current
  // generation through trusted D1 administration, then intentionally replace
  // again at that generation to invalidate the unknown token and receive a
  // different one. The endpoint never stores or recovers plaintext tokens.
  const replacementToken = operation === "replace" ? newCapability() : null;
  const replacementDigest = replacementToken ? await sha256hex(replacementToken) : null;
  const result = operation === "revoke"
    ? await db.prepare(
      `UPDATE gameplay_battle_capabilities
       SET status='revoked',generation=generation+1
       WHERE battle_id=? AND side=? AND status='active' AND generation=?
       RETURNING generation`
    ).bind(battleId, side, expectedGeneration).all()
    : await db.prepare(
      `UPDATE gameplay_battle_capabilities
       SET status='active',token_sha256=?,generation=generation+1
       WHERE battle_id=? AND side=? AND status=? AND generation=?
         AND token_sha256<>?
       RETURNING generation`
    ).bind(replacementDigest, battleId, side, current.status, expectedGeneration,
      replacementDigest).all();

  if (result.results?.length !== 1 || result.results[0].generation !== expectedGeneration + 1) {
    return { error: "STALE_GENERATION", status: 409 };
  }
  return operation === "replace"
    ? { generation: expectedGeneration + 1, token: replacementToken, status: 200 }
    : { generation: expectedGeneration + 1, status: 200 };
}

async function applySystem(db, id, type, readVotePolicy = null, allowTypedOrdinaryNpcVote = false) {
  const commandId = "system:" + type + ":" + id;
  const fingerprint = canonical({ actor: "system", type });
  for (let attempt = 0; attempt < MAX_COMMAND_RETRIES; attempt++) {
    const prior = await storedReceipt(db, id, commandId);
    if (prior) return true;
    const state = await load(db, id);
    if (!state) return false;
    if (type === "reveal" && state.phase !== "committed") return false;
    if (type === "expire" && (!["created", "waiting"].includes(state.phase) || Date.now() < state.deadlineAt)) return false;
    const now = Date.now();
    const baseCommand = {
      commandId, expectedVersion: state.version, type, actorId: "system",
    };
    let result = lifecycle.execute(state, baseCommand, now);
    if (!result.ok) return false;
    let socialVoteTrigger = "NONE";
    if (type === "reveal") {
      const catalog = await db.prepare(
        "SELECT 1 AS present FROM gameplay_battle_text_catalogs WHERE battle_id=? AND sealed=1"
      ).bind(id).first();
      let authoredEdit = false;
      if (catalog) {
        const textRows = await db.prepare(
          "SELECT COUNT(*) AS count, MAX(attack_words_edited + defense_words_edited) AS has_edit FROM gameplay_battle_text_commits WHERE battle_id=?"
        ).bind(id).first();
        if (textRows?.count !== 2) throw Error("TEXT_REVEAL_INCOMPLETE");
        authoredEdit = Number(textRows.has_edit) > 0;
      }
      if (result.state.mechanicalOutcome === "DRAW") {
        socialVoteTrigger = authoredEdit ? "BOTH" : "DRAW";
      } else {
        socialVoteTrigger = authoredEdit ? "AUTHORED_TEXT" : "NONE";
      }
      result = lifecycle.execute(state, { ...baseCommand, socialVoteTrigger }, now);
      if (!result.ok) return false;
    }
    try {
      // Old battles without trusted people still follow their existing reveal
      // path. Text catalogs are only accepted for bound participant pairs.
      const bindingCount = type === "reveal" && socialVoteTrigger !== "NONE"
        ? await db.prepare("SELECT COUNT(*) AS count FROM gameplay_battle_persons WHERE battle_id=?").bind(id).first()
        : null;
      const typedNpcVote = allowTypedOrdinaryNpcVote === true && bindingCount?.count === 1 && hasScopedOrdinaryFixture(db)
        && !!(await db.prepare(`SELECT 1 present ${ordinaryTypedNpcOriginSQL} AND b.battle_id=?`).bind(id).first());
      if (type === "reveal" && socialVoteTrigger !== "NONE" && (bindingCount?.count === 2 || typedNpcVote)) {
        const voteId = await deriveSocialVoteId(id);
        const writes = [
          transitionStatement(db, state, result, commandId, fingerprint, now),
          db.prepare(
            `INSERT INTO gameplay_social_votes
             (vote_id,battle_id,trigger_reason,status,created_at_ms)
             VALUES (?,?,?,'open',?)`
          ).bind(voteId, id, socialVoteTrigger, now),
        ];
        if (readVotePolicy) {
          const { durationMs, quorum } = readVotePolicy();
          const deadlineAt = now + durationMs;
          if (!Number.isSafeInteger(deadlineAt)) throw Error("SOCIAL_VOTE_DEADLINE_OVERFLOW");
          writes.push(db.prepare(
            `INSERT INTO gameplay_social_vote_deadlines
             (vote_id,opened_at_ms,duration_ms,deadline_at_ms,quorum,status)
             VALUES (?,?,?,?,?,'open')`
          ).bind(voteId, now, durationMs, deadlineAt, quorum));
        }
        await db.batch(writes);
      } else {
        // Reveal remains valid for legacy unbound battles; no person identity
        // is inferred from a participant capability or browser payload.
        await insertTransition(db, state, result, commandId, fingerprint, now);
      }
      return true;
    } catch (error) {
      if (!String(error).includes("VERSION_CONFLICT")) throw error;
    }
  }
  return false;
}
async function commit(db, id, authorized, body, readVotePolicy = null) {
  if (!exactKeys(body, ["commandId", "selection", "textIntent"]) ||
      typeof body.commandId !== "string" || !/^[A-Za-z0-9:_-]{4,100}$/.test(body.commandId) ||
      !body.selection || typeof body.selection !== "object" || Array.isArray(body.selection)) {
    return { error: "INVALID_COMMAND", status: 400 };
  }
  const textResult = await prepareTextIntent(db, id, authorized.side, body);
  if (textResult.error) return textResult;
  const textIntent = textResult.value;
  // Per-player command namespace: two clients may independently generate
  // the same local id. Never let A claim, collide with, or probe B's receipt.
  const scopedCommandId = authorized.side + ":" + body.commandId;
  const fingerprintInput = { side: authorized.side, commandId: body.commandId, selection: body.selection };
  if (textIntent) fingerprintInput.textIntent = body.textIntent;
  const fingerprint = canonical(fingerprintInput);
  for (let attempt = 0; attempt < MAX_COMMAND_RETRIES; attempt++) {
    const prior = await storedParticipantReceipt(db, id, scopedCommandId, authorized);
    if (prior) {
      // The receipt lookup and response view are separate reads. Revalidate at
      // the state read that supplies the replay response, before inspecting its
      // fingerprint or disclosing the stored receipt.
      const current = await loadAuthorized(db, id, authorized);
      if (!current) return { error: "UNAUTHORIZED", status: 401 };
      if (prior.fingerprint !== fingerprint) return { error: "COMMAND_ID_REUSE", status: 409 };
      return {
        code: prior.code, replayed: true, eventIds: JSON.parse(prior.event_ids_json),
        version: prior.recorded_version,
        view: await participantView(db, current, authorized.participant_id),
      };
    }
    // Recheck the complete capability tuple in the same read that supplies
    // state used for command outcomes such as ALREADY_COMMITTED.
    const state = await loadAuthorized(db, id, authorized);
    if (!state) return { error: "UNAUTHORIZED", status: 401 };
    if (state.participants[authorized.side]?.id !== authorized.participant_id) {
      return { error: "INVALID_CAPABILITY", status: 403 };
    }
    // A confirmed choice is immutable. Fresh command IDs cannot turn an
    // already-committed intent into a state transition or durable receipt.
    // If two first-commit requests race, the loser retries after the SQL CAS
    // conflict and reaches this guard against the winning snapshot.
    if (Object.prototype.hasOwnProperty.call(state.commits, authorized.side)) {
      const expectedRole = state.participants[authorized.side].role;
      const requestedSelection = normalizeSelection(body.selection, expectedRole);
      if (!requestedSelection) return { error: "INVALID_SELECTION", status: 409 };
      const committedSelection = normalizeSelection(state.commits[authorized.side].selection, expectedRole);
      return {
        error: committedSelection && canonical(requestedSelection) === canonical(committedSelection)
          ? "ALREADY_COMMITTED" : "COMMIT_IMMUTABLE",
        status: 409,
      };
    }
    const now = Date.now();
    const command = {
      type: "commit", commandId: scopedCommandId, expectedVersion: state.version,
      actorId: authorized.participant_id, participantId: authorized.participant_id,
      selection: body.selection,
    };
    const result = lifecycle.execute(state, command, now);
    if (!result.ok) return { error: result.error, status: 409 };
    try {
      if (textIntent) await textTransitionStatement(db, state, result, command.commandId, fingerprint, now, authorized, textIntent).run();
      else await insertParticipantTransition(db, state, result, command.commandId, fingerprint, now, authorized);
      // Disclosure requires both commits; automatically reveal without trusting
      // client/system credentials. Cron also retries if interrupted here.
      if (result.state.phase === "committed") {
        try { await applySystem(db, id, "reveal", readVotePolicy); } catch (_) { /* recover via cron */ }
      }
      // The participant write fence already linearized this transition. Keep
      // its durable success response if revocation lands before HTTP delivery;
      // an in-flight response cannot be reliably cancelled after that commit.
      const latest = await load(db, id);
      return { code: result.code, replayed: false, eventIds: result.eventIds,
        version: result.state.version,
        view: await participantView(db, latest, authorized.participant_id) };
    } catch (error) {
      if (String(error).includes("TEXT_COMMIT_REQUIRED")) return { error: "TEXT_INTENT_REQUIRED", status: 409 };
      if (String(error).includes("INVALID_CAPABILITY")) {
        return { error: "INVALID_CAPABILITY", status: 403 };
      }
      if (!String(error).includes("VERSION_CONFLICT")) throw error;
      // Retry against the latest authoritative snapshot, re-evaluating
      // the intent under the same original request fingerprint.
    }
  }
  return { error: "CONFLICT_RETRY_EXHAUSTED", status: 409 };
}

const INVITED_ENTRY_PATHS = new Set(["/v1/invited/registration/start", "/v1/invited/registration", "/v1/invited/login", "/v1/invited/login/start"]);

const SIGNED_VOTE_HEADERS = ["session-id", "signature", "signature-nonce", "signature-timestamp"];
const VOTE_PATH = /^\/v1\/battles\/[a-f0-9-]{36}\/votes$/;

async function api(request, env, invitedEntry, signedVote, readFinalOutcome, voteClosure, signedChatBattle, readSignedChatBattle, signedChatCommit, signedChatStart) {
  const url = new URL(request.url);
  const { pathname } = url;
  const capabilityStatusMatch = /^\/v1\/admin\/battles\/([^/]+)\/capabilities\/([^/]+)\/status$/.exec(pathname);
  if (capabilityStatusMatch) {
    // Status readback is a separate server-to-server, read-only credential.
    // It never opts into browser CORS and does not require mutation authority.
    if (request.headers.has("origin") || request.method === "OPTIONS") {
      return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
    }
    if (request.method !== "GET") return encodeJSON({ error: "METHOD_NOT_ALLOWED" }, 405);
    const [, battleId, side] = capabilityStatusMatch;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(battleId) ||
        !["A", "B"].includes(side)) {
      return encodeJSON({ error: "NOT_FOUND" }, 404);
    }
    if (!operatorReadAuthorized(request, env)) return encodeJSON({ error: "UNAUTHORIZED" }, 401);
    if (!env.DB) throw new Error("GAMEPLAY_CONFIG_MISSING");
    const capability = await env.DB.prepare(
      `SELECT generation,status FROM gameplay_battle_capabilities
       WHERE battle_id=? AND side=?`
    ).bind(battleId, side).first();
    if (!capability) return encodeJSON({ error: "NOT_FOUND" }, 404);
    return encodeJSON({ generation: capability.generation, status: capability.status });
  }

  // The configured invitation adapter owns verification and session issuance.
  // These three exact paths use the same DB and browser origin, not legacy admin credentials.
  if (invitedEntry !== null && INVITED_ENTRY_PATHS.has(pathname)) {
    if (!env.DB || typeof env.ALLOWED_ORIGIN !== "string" || !env.ALLOWED_ORIGIN) {
      return encodeJSON({ error: "INVITED_ENTRY_CONFIGURATION_UNAVAILABLE" }, 503);
    }
    const entryOrigin = request.headers.get("origin");
    if (entryOrigin && entryOrigin !== env.ALLOWED_ORIGIN) {
      return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
    }
    return await invitedEntry(request, env);
  }
  // Signed spectator routes have their own server-side authentication and vote policy.
  // Legacy battle/admin configuration still gates every route not handled here.
  const origin = request.headers.get("origin");
  const signedSpectatorRead = (pathname === "/v1/battles" && url.search === "?scope=public")
    || /^\/v1\/battles\/[a-f0-9-]{36}$/u.test(pathname);
  const startPath = (pathname === "/v1/me" && !url.search)
    || (pathname === "/v1/players" && url.search === "?scope=challengeable")
    || (pathname === "/v1/battles" && url.search === "?scope=mine");
  const chatStart = signedChatStart !== null && startPath &&
    (request.method === "GET" || (request.method === "OPTIONS" &&
      request.headers.get("Access-Control-Request-Method")==="GET"));
  const chatCreate = pathname === "/v1/battles" && !url.search &&
    (request.method === "POST" ||
      (request.method === "OPTIONS" && request.headers.get("Access-Control-Request-Method") === "POST"));
  const chatDetail = request.method === "GET" && !url.search &&
    /^\/v1\/battles\/([a-f0-9-]{36})$/u.exec(pathname);
  if (readSignedChatBattle && chatDetail &&
      SIGNED_VOTE_HEADERS.some(name => request.headers.has(name))) {
    if (origin && origin !== env.ALLOWED_ORIGIN) return encodeJSON({error:"ORIGIN_FORBIDDEN"},403);
    const own = await readSignedChatBattle(request, chatDetail[1]);
    if (own) return encodeJSON(own,200,origin);
  }
  const commitMatch = !url.search && (request.method === "POST" ||
    (request.method === "OPTIONS" && request.headers.get("Access-Control-Request-Method") === "POST")) &&
    /^\/v1\/battles\/([a-f0-9-]{36})\/commit$/u.exec(pathname);
  const chatCommit = commitMatch && signedChatCommit !== null &&
    (request.method === "OPTIONS" || SIGNED_VOTE_HEADERS.some(name => request.headers.has(name)));
  const signedHandler = chatStart ? signedChatStart : chatCreate ? signedChatBattle
    : chatCommit ? req => signedChatCommit(req,commitMatch[1]) : signedVote;
  if (signedHandler !== null && (chatStart || chatCreate || chatCommit || VOTE_PATH.test(pathname) || signedSpectatorRead)) {
    const requestedMethod = request.headers.get("Access-Control-Request-Method");
    if (request.method === "OPTIONS" && origin &&
        (requestedMethod === "GET" || (requestedMethod === "POST" && (chatCreate || chatCommit || VOTE_PATH.test(pathname))))) {
      const requested = (request.headers.get("Access-Control-Request-Headers") ?? "")
        .toLowerCase().split(",").map(name => name.trim());
      if (requested.some(name => SIGNED_VOTE_HEADERS.includes(name))) {
        if (origin !== env.ALLOWED_ORIGIN) return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
        if (!requested.every(name => name === "content-type" || SIGNED_VOTE_HEADERS.includes(name))) {
          return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403, origin);
        }
        return new Response(null, { status: 204, headers: {
          "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": requestedMethod,
          "Access-Control-Allow-Headers": ["Content-Type", ...SIGNED_VOTE_HEADERS].join(", "),
          "Cache-Control": "no-store", "Vary": "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
        } });
      }
    }
    if ((request.method === "GET" || (request.method === "POST" && (chatCreate || chatCommit || VOTE_PATH.test(pathname))))
        && (chatStart || chatCreate || chatCommit || SIGNED_VOTE_HEADERS.some(name => request.headers.has(name)))) {
      if (origin && origin !== env.ALLOWED_ORIGIN) {
        return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
      }
      const result = await signedHandler(request, env);
      if (!(result instanceof Response)) return encodeJSON({ error: "COMMIT_REJECTED" }, 503, origin);
      if (!origin) return result;
      const headers = new Headers(result.headers);
      headers.set("Access-Control-Allow-Origin", origin);
      headers.append("Vary", "Origin");
      return new Response(result.body, { status: result.status, headers });
    }
  }
  config(env);
  const textOffersMatch = /^\/v1\/admin\/battles\/([a-f0-9-]{36})\/text-offers$/.exec(pathname);
  if (textOffersMatch) {
    if (request.headers.has("origin") || request.method === "OPTIONS") return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
    if (request.method !== "POST") return encodeJSON({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!adminAuthorized(request, env)) return encodeJSON({ error: "UNAUTHORIZED" }, 401);
    const result = await pinTextOffers(env.DB, textOffersMatch[1], await parseBody(request));
    const { status, ...payload } = result;
    return encodeJSON(payload, status || 200, null);
  }
  const personRegistryMatch = pathname === "/v1/admin/persons";
  const spectatorMatch = /^\/v1\/admin\/battles\/([a-f0-9-]{36})\/spectators\/([A-Za-z0-9_-]{8,64})\/capability(?:\/(revoke|status))?$/.exec(pathname);
  if (personRegistryMatch || spectatorMatch) {
    if (request.headers.has("origin") || request.method === "OPTIONS") {
      return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
    }
    if (!adminAuthorized(request, env)) return encodeJSON({ error: "UNAUTHORIZED" }, 401);
    if (personRegistryMatch) {
      if (request.method !== "POST") return encodeJSON({ error: "METHOD_NOT_ALLOWED" }, 405);
      const body = await parseBody(request);
      const key = request.headers.get("idempotency-key") || "";
      if (!exactKeys(body, []) || !/^[A-Za-z0-9_-]{32,128}$/.test(key)) {
        return encodeJSON({ error: "INVALID_PERSON_REGISTRATION" }, 400);
      }
      const result = await registerPerson(env.DB, key);
      const { status, ...payload } = result;
      return encodeJSON(payload, status, null);
    }
    const [, battleId, personId, operation] = spectatorMatch;
    if (!operation && request.method === "POST") {
      const body = await parseBody(request);
      if (!exactKeys(body, ["expectedGeneration"]) ||
          !Number.isSafeInteger(body.expectedGeneration) || body.expectedGeneration < 0) {
        return encodeJSON({ error: "INVALID_SPECTATOR_CAPABILITY_REQUEST" }, 400);
      }
      const result = await issueSpectatorCapability(env.DB, battleId, personId, body.expectedGeneration);
      const { status, ...payload } = result;
      return encodeJSON(payload, status || 200, null);
    }
    if (operation === "revoke" && request.method === "POST") {
      const body = await parseBody(request);
      if (!exactKeys(body, ["expectedGeneration"]) ||
          !Number.isSafeInteger(body.expectedGeneration) || body.expectedGeneration < 1) {
        return encodeJSON({ error: "INVALID_EXPECTED_GENERATION" }, 400);
      }
      const result = await revokeSpectatorCapability(env.DB, battleId, personId, body.expectedGeneration);
      const { status, ...payload } = result;
      return encodeJSON(payload, status || 200, null);
    }
    if (operation === "status" && request.method === "GET") {
      const row = await env.DB.prepare(
        "SELECT generation,status AS capabilityStatus FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?"
      ).bind(battleId, personId).first();
      return row ? encodeJSON(row, 200, null) : encodeJSON({ error: "NOT_FOUND" }, 404, null);
    }
    return encodeJSON({ error: "METHOD_NOT_ALLOWED" }, 405, null);
  }
  if (origin && (typeof env.ALLOWED_ORIGIN !== "string" || origin !== env.ALLOWED_ORIGIN)) {
    return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
  }
  const operatorMatch = /^\/v1\/admin\/battles\/([a-f0-9-]{36})\/capabilities\/([AB])\/(revoke|replace)$/.exec(pathname);
  if (operatorMatch) {
    // These server-to-server controls never opt into browser CORS, including
    // preflight from the otherwise allowed gameplay origin.
    if (request.headers.has("origin") || request.method === "OPTIONS") {
      return encodeJSON({ error: "ORIGIN_FORBIDDEN" }, 403);
    }
    if (request.method !== "POST") return encodeJSON({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!adminAuthorized(request, env)) return encodeJSON({ error: "UNAUTHORIZED" }, 401);
    const body = await parseBody(request);
    if (!exactKeys(body, ["expectedGeneration"]) ||
        !Number.isSafeInteger(body.expectedGeneration) || body.expectedGeneration < 1) {
      return encodeJSON({ error: "INVALID_EXPECTED_GENERATION" }, 400);
    }
    const [, battleId, side, operation] = operatorMatch;
    const result = await mutateCapability(env.DB, battleId, side, operation, body.expectedGeneration);
    const { status, ...payload } = result;
    return encodeJSON(payload, status, null);
  }
  if (request.method === "OPTIONS") return encodeJSON({ ok: true }, 200, origin);
  if (pathname === "/v1/admin/battles" && request.method === "POST") {
    if (!adminAuthorized(request, env)) return encodeJSON({ error: "UNAUTHORIZED" }, 401, origin);
    const body = await parseBody(request);
    const idempotencyKey = request.headers.get("idempotency-key") || "";
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(idempotencyKey)) {
      return encodeJSON({ error: "INVALID_IDEMPOTENCY_KEY" }, 400, origin);
    }
    const result = await createBattle(env.DB, body, env, idempotencyKey);
    const { status, ...payload } = result;
    return encodeJSON(payload, status || 200, origin);
  }
  const match = /^\/v1\/battles\/([a-f0-9-]{36})(?:\/(commit|votes))?$/.exec(pathname);
  if (!match) return encodeJSON({ error: "NOT_FOUND" }, 404, origin);
  const id = match[1];
  if (match[2] === "votes" && request.method === "POST") {
    const spectator = await authorizeSpectator(env.DB, id, bearer(request));
    if (!spectator) return encodeJSON({ error: "UNAUTHORIZED" }, 401, origin);
    const body = await parseBody(request);
    if (!exactKeys(body, ["choice"]) || !["A", "B"].includes(body.choice)) {
      return encodeJSON({ error: "INVALID_BALLOT" }, 400, origin);
    }
    const result = await castSocialBallot(env.DB, id, spectator, bearer(request), body.choice);
    const { status, ...payload } = result;
    return encodeJSON(payload, status || 200, origin);
  }
  const auth = await authorizePlayer(env.DB, id, bearer(request));
  if (!auth) return encodeJSON({ error: "UNAUTHORIZED" }, 401, origin);
  if (match[2] === "commit" && request.method === "POST") {
    const result = await commit(env.DB, id, auth, await parseBody(request),
      voteClosure?.db === env.DB ? () => socialVotePolicy(env) : null);
    const { status, ...payload } = result;
    return encodeJSON(payload, status || 200, origin);
  }
  if (!match[2] && request.method === "GET") {
    const state = await loadAuthorized(env.DB, id, auth);
    if (!state) return encodeJSON({ error: "UNAUTHORIZED" }, 401, origin);
    const view = await participantView(env.DB, state, auth.participant_id);
    const readOutcome = readFinalOutcome ?? (voteClosure?.db === env.DB
      ? ({ battleId, version }) => env.DB.prepare(
        `SELECT battle_id AS battleId,battle_version AS version,'final' AS phase,
                recognized_outcome AS recognizedOutcome,social_outcome AS socialOutcome
         FROM gameplay_closed_draw_recognition WHERE battle_id=? AND battle_version=?`
      ).bind(battleId, version).first()
      : null);
    return encodeJSON(await applySavedParticipantOutcome(view, readOutcome), 200, origin);
  }
  return encodeJSON({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
}

// Only a trusted server composition may opt in; the default Worker stays off.
export function createGameplayWorker({ invitedEntry = null, signedVote = null, readFinalOutcome = null, voteClosure = null, signedChatBattle = null, readSignedChatBattle = null, signedChatCommit = null, signedChatStart = null } = {}) {
  if (voteClosure !== null && (!voteClosure.db || typeof voteClosure.now !== "function")) {
    throw new TypeError("Vote closure needs the trusted gameplay binding and clock");
  }
  if (readFinalOutcome !== null && typeof readFinalOutcome !== "function") {
    throw new TypeError("Final outcome must have a trusted server-side reader");
  }
  if (invitedEntry !== null && typeof invitedEntry !== "function") {
    throw new TypeError("Invited entry must be a trusted request handler");
  }
  if (signedVote !== null && typeof signedVote !== "function") {
    throw new TypeError("Signed vote must be a trusted request handler");
  }
  if (signedChatBattle !== null && typeof signedChatBattle !== "function") {
    throw new TypeError("Signed battle creation must have a trusted request handler");
  }
  return {
    async fetch(request, env) {
      try {
        return await api(request, env, invitedEntry, signedVote, readFinalOutcome, voteClosure, signedChatBattle, readSignedChatBattle, signedChatCommit, signedChatStart);
      } catch (error) {
        const message = String(error?.message || "");
        const input = message.includes("BODY_TOO_LARGE") ? 413
          : message.includes("INVALID_BODY") || error instanceof SyntaxError ? 400 : 500;
        // No stack, SQL, secret or internal private state in client responses.
        return encodeJSON({ error: input === 500 ? "SERVER_ERROR" : "BAD_REQUEST" }, input);
      }
    },
    async scheduled(_event, env) {
      if (voteClosure?.pilotOnly === true) {
        if (env.DB !== voteClosure.db) return;
        try {
          const now = voteClosure.now();
          if (Number.isSafeInteger(now) && now >= 0) {
            await recoverCurrentSignedBattle(env.DB, now, socialVotePolicy(env));
          }
        } catch (_) { /* next approved run may retry */ }
        return;
      }
      try {
        config(env);
        const rows = await env.DB.prepare(
          `SELECT battle_id,phase,state_json
           FROM gameplay_battles
           WHERE phase = 'committed'
              OR (phase IN ('created','waiting')
                  AND json_extract(state_json,'$.deadlineAt') <= ?)
           ORDER BY CASE WHEN phase = 'committed' THEN 0 ELSE 1 END,
                    updated_at_ms
           LIMIT 100`
        ).bind(Date.now()).all();
        for (const row of rows.results || []) {
          try {
            if (row.phase === "committed") await applySystem(env.DB, row.battle_id, "reveal",
              voteClosure?.db === env.DB ? () => socialVotePolicy(env) : null,
              voteClosure?.db === env.DB && voteClosure.allowTypedOrdinaryNpcVote === true);
            else if (JSON.parse(row.state_json).deadlineAt <= Date.now()) {
              await applySystem(env.DB, row.battle_id, "expire");
            }
          } catch (_) { /* next cron pass retries; no secret logging */ }
        }
      } catch (_) { /* fail closed; do not expose game state */ }
      if (voteClosure !== null && env.DB === voteClosure.db) {
        try {
          const now = voteClosure.now();
          if (!Number.isSafeInteger(now) || now < 0) return;
          const policy=socialVotePolicy(env);
          if(voteClosure.allowTypedOrdinaryNpc===true)await recoverOrdinaryTypedNpcRounds(env.DB,now,policy,voteClosure.allowTypedOrdinaryNpcVote===true);
          await recoverExpiredSocialVotes(env.DB, now, policy);
          await recoverOrdinaryNoVotes(env.DB,now,voteClosure.allowTypedOrdinaryNpc===true);
        } catch (_) { /* no fallback policy; next approved run may retry */ }
      }
    },
  };
}

// This is the same default Worker entry. Existing installations remain
// unchanged until the trusted runtime explicitly enables signed votes and
// supplies the already-authorized gameplay database and signing policy.
export function createConfiguredGameplayWorker(now = () => Date.now(), invitedEntry = null) {
  const unchanged = createGameplayWorker({ invitedEntry });
  function select(env) {
    if (env?.SIGNED_SPECTATOR_VOTES !== "enabled") return unchanged;
    socialVotePolicy(env);
    const signedVote = createSignedSpectatorVoteHandler({
      db: env.DB,
      expectedDestinationOrigin: env.SIGNED_VOTE_API_ORIGIN,
      approvedSettings: {
        maxClockSkewMs: Number(env.SIGNED_VOTE_MAX_CLOCK_SKEW_MS),
        maxBodyBytes: Number(env.SIGNED_VOTE_MAX_BODY_BYTES),
      },
      requireVoteWindow: true,
      now,
    });
    return createGameplayWorker({ invitedEntry, signedVote, voteClosure: { db: env.DB, now } });
  }
  return {
    async fetch(request, env) {
      let worker;
      try { worker = select(env); }
      catch { return encodeJSON({ error: "VOTE_CONFIGURATION_UNAVAILABLE" }, 503); }
      return worker.fetch(request, env);
    },
    async scheduled(event, env) {
      let worker;
      try { worker = select(env); }
      catch { return; }
      await worker.scheduled(event, env);
    },
  };
}

// The existing native catalog writer, shared by the isolated ordinary draft
// and legacy signed creation. The actual default Worker remains unchanged.
export function prepareNativeChatCatalogForWorker(env, playerLine = null, {allowTypedOrdinaryNpc=false}={}) {
  const catalog = playerLine === null ? null : buildOrdinaryBattleCatalog(playerLine);
  return async function ensureCatalog(battleId) {
    if (!catalog) return true;
    const sealed = async () => env.DB.prepare(
      "SELECT catalog_version FROM gameplay_battle_text_catalogs WHERE battle_id=? AND sealed=1"
    ).bind(battleId).first();
    const existing = await sealed();
    if (existing) return existing.catalog_version === catalog.catalogVersion;
    await pinTextOffers(env.DB, battleId, catalog, allowTypedOrdinaryNpc===true);
    return (await sealed())?.catalog_version === catalog.catalogVersion;
  };
}

// Prepared composition only. The default production worker is unchanged until
// both fighters can use the signed battle and the existing schema is approved.
export function prepareSignedChatBattleForWorker(env, now = () => Date.now(), playerLine = null) {
  return createSignedChatBattleHandler({
    ensureCatalog: prepareNativeChatCatalogForWorker(env, playerLine),
    db: env.DB,
    expectedDestinationOrigin: env.SIGNED_VOTE_API_ORIGIN,
    approvedSettings: {
      maxClockSkewMs: Number(env.SIGNED_VOTE_MAX_CLOCK_SKEW_MS),
      maxBodyBytes: Number(env.SIGNED_VOTE_MAX_BODY_BYTES),
    },
    now,
    buildGenesis({participants, createdAt}) {
      if (!participantValid(participants.A) || !participantValid(participants.B)) return null;
      const created = lifecycle.createBattle({
        battleId: crypto.randomUUID(), participants, createdAt,
        deadlineAt: createdAt + gameplayCommitWindowMs(env),
      });
      return created.ok ? created.state : null;
    },
  });
}

async function ranklessParticipantProjection(db,row,actor,view) {
  // Only the explicit ordinary draft reader carries this marker and the
  // actual saved ordinary profile names. Never borrow an old pilot pair.
  if(row.ordinary_profile===1 && typeof row.self_name==="string" && typeof row.opponent_name==="string")
    return {...view,selfSide:row.side,participantNames:{self:row.self_name,opponent:row.opponent_name},...(row.npc_incoming===1?{npcInitiated:true}:{})};
  const pair=await readFirstBattlePair(db,actor);
  if(!pair || pair.opponentId!==view.participants.opponent) return view;
  return {...view,selfSide:row.side,participantNames:{self:pair.selfName,opponent:pair.opponentName}};
}

export function prepareSignedChatBattleReadForWorker(env, now = () => Date.now(), loadBattle = undefined) {
  return createSignedChatBattleRead({
    db: env.DB, now, expectedDestinationOrigin: env.SIGNED_VOTE_API_ORIGIN, loadBattle,
    approvedSettings: {
      maxClockSkewMs: Number(env.SIGNED_VOTE_MAX_CLOCK_SKEW_MS),
      maxBodyBytes: Number(env.SIGNED_VOTE_MAX_BODY_BYTES),
    },
    async project(row, actorId) {
      const restored = lifecycle.restore(row.state_json);
      if (!restored.ok || restored.state.version !== row.version) throw Error("CORRUPT_BATTLE");
      const view = await ranklessParticipantProjection(env.DB,row,actorId,await participantView(env.DB,restored.state,actorId));
      return applySavedParticipantOutcome(view, ({battleId,version}) => env.DB.prepare(
        `SELECT battle_id AS battleId,battle_version AS version,'final' AS phase,
                recognized_outcome AS recognizedOutcome,social_outcome AS socialOutcome
         FROM gameplay_closed_draw_recognition WHERE battle_id=? AND battle_version=?`
      ).bind(battleId,version).first());
    },
  });
}

export function prepareSignedChatCommitForWorker(env, now=()=>Date.now(), votePolicy=null, pilotScope=null, loadBattle=undefined, {allowTypedOrdinaryNpc=false,allowTypedOrdinaryNpcVote=false}={}) {
  return createSignedChatBattleCommit({
    db:env.DB,now,expectedDestinationOrigin:env.SIGNED_VOTE_API_ORIGIN,loadBattle,
    approvedSettings:{maxClockSkewMs:Number(env.SIGNED_VOTE_MAX_CLOCK_SKEW_MS),
      maxBodyBytes:Number(env.SIGNED_VOTE_MAX_BODY_BYTES)},
    readBody:parseBody,
    async prepareMove(db,battleId,snap,actor,body,ts) {
      if(!exactObjectKeys(body,["commandId","selection","textIntent"]) ||
         typeof body.commandId!=="string" || !/^[A-Za-z0-9:_-]{4,100}$/.test(body.commandId)) {
        return {error:"INVALID_COMMAND",status:400};
      }
      const restored=lifecycle.restore(snap.state_json);
      if(!restored.ok || restored.state.version!==snap.version) throw Error("CORRUPT_BATTLE");
      const state=restored.state;
      if(state.participants[snap.side]?.id!==actor) return {error:"NOT_FOUND",status:404};
      // Existing pilot remains yellow-only. The separate ordinary draft
      // uses the color pinned in its own already admitted battle.
      const savedColor=snap.ordinary_profile===1 ? (state.participants[snap.side].ordinaryColor ?? "y") : "y";
      if(!["y","o","r"].includes(savedColor) || body.selection?.attackColor!==savedColor || body.selection?.defenseColor!==savedColor) {
        return {error:"INVALID_SELECTION",status:409};
      }
      const text=await prepareTextIntent(db,battleId,snap.side,body);
      if(text.error) return text;
      if(!text.value) return {error:"TEXT_INTENT_REQUIRED",status:409};
      const commandId=snap.side+":"+body.commandId;
      const fingerprint=canonical({side:snap.side,commandId:body.commandId,selection:body.selection,textIntent:body.textIntent});
      const prior=await storedReceipt(db,battleId,commandId);
      if(prior) return prior.fingerprint===fingerprint
        ? {replayed:true,receipt:{code:prior.code,eventIds:JSON.parse(prior.event_ids_json),version:prior.recorded_version}}
        : {error:"COMMAND_ID_REUSE",status:409};
      if(Object.hasOwn(state.commits,snap.side)) return {error:"ALREADY_COMMITTED",status:409};
      const move=lifecycle.execute(state,{type:"commit",commandId,expectedVersion:state.version,
        actorId:actor,participantId:actor,selection:body.selection},ts);
      if(!move.ok) return {error:move.error,status:409};
      const events=move.state.events.filter(e=>move.eventIds.includes(e.eventId));
      if(events.length!==move.eventIds.length) throw Error("EVENT_SOURCE_MISMATCH");
      return {commandId,fingerprint,events,state:move.state,now:ts,textIntent:text.value,
        receipt:{code:move.code,eventIds:move.eventIds,version:move.state.version}};
    },
    async project(row,actor) {
      const restored=lifecycle.restore(row.state_json);
      if(!restored.ok || restored.state.version!==row.version) throw Error("CORRUPT_BATTLE");
      return ranklessParticipantProjection(env.DB,row,actor,await participantView(env.DB,restored.state,actor));
    },
    async reveal(battleId) {
      try {
        await applySystem(env.DB,battleId,"reveal",votePolicy,allowTypedOrdinaryNpcVote===true);
        if (pilotScope === SIGNED_PILOT_FINALIZE) await finalizeSignedNoVote(env.DB,battleId,now());
        else {const finalized=await finalizeOrdinaryNoVote(env.DB,battleId,now());
         if(!finalized&&allowTypedOrdinaryNpc===true&&hasScopedOrdinaryFixture(env.DB))await finalizeNoVoteFromOrigin(env.DB,battleId,now(),ordinaryTypedNpcOriginSQL);}
      } catch (_) { /* existing current-pilot recovery owns reveal and finalization */ }
    },
  });
}

// Explicit composition for the approved single first fight. Keeping the
// default unchanged prevents a code merge from changing the live game.
export function prepareRanklessFirstBattleWorker(env,playerLine,now=()=>Date.now()) {
  if(typeof playerLine!=="function") throw new TypeError("Existing game lines required");
  const usePolicy=()=>socialVotePolicy(env);
  usePolicy();
  const options={db:env.DB,expectedDestinationOrigin:env.SIGNED_VOTE_API_ORIGIN,
    approvedSettings:{maxClockSkewMs:Number(env.SIGNED_VOTE_MAX_CLOCK_SKEW_MS),
      maxBodyBytes:Number(env.SIGNED_VOTE_MAX_BODY_BYTES)},now};
  return createGameplayWorker({
    signedVote:createSignedSpectatorVoteHandler({...options,requireVoteWindow:true}),
    signedChatStart:prepareRanklessFirstBattleStart(options),
    signedChatBattle:prepareSignedChatBattleForWorker(env,now,playerLine),
    readSignedChatBattle:prepareSignedChatBattleReadForWorker(env,now),
    signedChatCommit:prepareSignedChatCommitForWorker(env,now,usePolicy,SIGNED_PILOT_FINALIZE),
    voteClosure:{db:env.DB,now,pilotOnly:true},
  });
}

export default createConfiguredGameplayWorker();
