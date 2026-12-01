import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { canonicalJson, evaluateRoster, toPublicResult, JudgeInputError } from '../../chat06-judge-fixtures/judge.mjs';

const authorityState = new WeakMap();
const RECORD_KEYS = ['battleId', 'eventId', 'version', 'status', 'finalizedAt', 'snapshotAt', 'input', 'judgeSnapshots', 'permittedKnowledgeByJudge'];
const TICKET_KEYS = ['schemaVersion', 'issuerId', 'ticketId'];

export class IssuerAdapterError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'IssuerAdapterError';
    this.code = code;
  }
}

function fail(code, message) { throw new IssuerAdapterError(code, message); }
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function exactKeys(value, allowed, path, code = 'MALFORMED_INPUT') {
  if (!isPlainObject(value)) fail(code, `${path} must be a plain object`);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !allowed.includes(key)) fail(code, `${path} contains an unsupported field`);
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) fail(code, `${path} must contain enumerable data fields only`);
  }
}
function requiredString(value, label) {
  if (typeof value !== 'string' || value.length === 0) fail('MALFORMED_INPUT', `${label} must be a non-empty string`);
}
function positiveVersion(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail('MALFORMED_INPUT', `${label} must be a positive safe integer`);
}
function timestamp(value, label) {
  requiredString(value, label);
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value) fail('MALFORMED_INPUT', `${label} must be a canonical UTC timestamp`);
  return parsed;
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
function cloneJson(value, label) {
  try {
    const encoded = canonicalJson(value);
    return JSON.parse(encoded);
  } catch (error) {
    fail('MALFORMED_INPUT', `${label} must be JSON data (${error.message})`);
  }
}
function recordKey(battleId, eventId, version) { return canonicalJson([battleId, eventId, version]); }
function currentKey(battleId, eventId) { return canonicalJson([battleId, eventId]); }
function hmac(secret, value) { return createHmac('sha256', secret).update(value, 'utf8').digest('hex'); }
function sha256(value) { return createHash('sha256').update(value, 'utf8').digest('hex'); }

function normalizeRecord(raw) {
  exactKeys(raw, RECORD_KEYS, 'authority record', 'INVALID_AUTHORITY_RECORD');
  for (const key of ['battleId', 'eventId', 'status']) requiredString(raw[key], `authority record.${key}`);
  positiveVersion(raw.version, 'authority record.version');
  if (raw.status !== 'FINAL') fail('AUTHORITY_NOT_FINAL', 'only an authority-confirmed FINAL snapshot is accepted');
  const finalizedMs = timestamp(raw.finalizedAt, 'authority record.finalizedAt');
  const snapshotMs = timestamp(raw.snapshotAt, 'authority record.snapshotAt');
  if (snapshotMs > finalizedMs) fail('INVALID_AUTHORITY_RECORD', 'snapshotAt cannot be later than finalizedAt');
  const input = cloneJson(raw.input, 'authority record.input');
  if (input.battleId !== raw.battleId) fail('BATTLE_BINDING_MISMATCH', 'evaluator input battleId does not match the authority record');
  if (!Array.isArray(raw.judgeSnapshots) || raw.judgeSnapshots.length === 0) fail('INVALID_AUTHORITY_RECORD', 'judgeSnapshots must contain at least one authorized roster entry');
  const judgeSnapshots = cloneJson(raw.judgeSnapshots, 'authority record.judgeSnapshots');
  const permitted = cloneJson(raw.permittedKnowledgeByJudge, 'authority record.permittedKnowledgeByJudge');
  if (!isPlainObject(permitted)) fail('INVALID_AUTHORITY_RECORD', 'permittedKnowledgeByJudge must be a plain object');
  const judgeIds = judgeSnapshots.map((snapshot) => snapshot?.judgeId);
  if (judgeIds.some(id => typeof id !== 'string' || !id) || new Set(judgeIds).size !== judgeIds.length) {
    fail('INVALID_AUTHORITY_RECORD', 'authorized judge IDs must be unique non-empty strings');
  }
  const permittedIds = Object.keys(permitted).sort();
  if (canonicalJson(permittedIds) !== canonicalJson([...judgeIds].sort())) {
    fail('INVALID_AUTHORITY_RECORD', 'permitted knowledge must have exactly one entry for every authorized judge');
  }
  for (const snapshot of judgeSnapshots) {
    if (snapshot.snapshotAt !== raw.snapshotAt) fail('SNAPSHOT_TIME_MISMATCH', `judge ${snapshot.judgeId} does not bind to the finalized snapshot time`);
    const authorizedKnowledge = permitted[snapshot.judgeId];
    if (!Array.isArray(authorizedKnowledge)) fail('INVALID_AUTHORITY_RECORD', `permitted knowledge for ${snapshot.judgeId} must be an array`);
    const actual = snapshot.knownFacts;
    if (!Array.isArray(actual) || canonicalJson(actual) !== canonicalJson(authorizedKnowledge)) {
      fail('UNAUTHORIZED_KNOWLEDGE', `judge ${snapshot.judgeId} knowledge differs from its permitted authority projection`);
    }
    const knownIds = new Set();
    for (const fact of authorizedKnowledge) {
      exactKeys(fact, ['claimId', 'provenance', 'availableAt'], `permitted knowledge.${snapshot.judgeId}`, 'INVALID_AUTHORITY_RECORD');
      requiredString(fact.claimId, 'permitted knowledge.claimId');
      requiredString(fact.provenance, 'permitted knowledge.provenance');
      if (knownIds.has(fact.claimId)) fail('INVALID_AUTHORITY_RECORD', 'permitted knowledge contains duplicate claim IDs');
      knownIds.add(fact.claimId);
      if (timestamp(fact.availableAt, 'permitted knowledge.availableAt') > snapshotMs) {
        fail('FUTURE_AUTHORITY_KNOWLEDGE', 'permitted knowledge was unavailable at the bound snapshot time');
      }
    }
  }
  const frozen = deepFreeze({
    battleId: raw.battleId,
    eventId: raw.eventId,
    version: raw.version,
    status: raw.status,
    finalizedAt: raw.finalizedAt,
    snapshotAt: raw.snapshotAt,
    input,
    judgeSnapshots,
    permittedKnowledgeByJudge: permitted,
  });
  const snapshotDigest = sha256(canonicalJson(frozen));
  return deepFreeze({ record: frozen, snapshotDigest });
}

/**
 * Synthetic test harness only. Its WeakMap-backed authority and in-memory
 * HMAC key are not production authentication credentials or a persistence layer.
 */
export function createSyntheticTestAuthority({ issuerId, secret, records }) {
  requiredString(issuerId, 'issuerId');
  if (typeof secret !== 'string' || secret.length < 16) fail('INVALID_TEST_AUTHORITY', 'a synthetic-only secret of at least 16 characters is required');
  if (!Array.isArray(records)) fail('INVALID_TEST_AUTHORITY', 'records must be an array');
  const state = { issuerId, secret, records: new Map(), current: new Map(), issuedTickets: new Map() };
  for (const raw of records) {
    const normalized = normalizeRecord(raw);
    const { record, snapshotDigest } = normalized;
    const key = recordKey(record.battleId, record.eventId, record.version);
    const current = currentKey(record.battleId, record.eventId);
    if (state.records.has(key) || state.current.has(current)) fail('DUPLICATE_AUTHORITY_RECORD', 'one current FINAL record per battle/event is permitted in this model');
    state.records.set(key, normalized);
    state.current.set(current, key);
  }
  const authority = Object.freeze({
    issueTicketForTest(binding) {
      exactKeys(binding, ['battleId', 'eventId', 'version'], 'synthetic issue binding');
      const { battleId, eventId, version } = binding;
      const key = recordKey(battleId, eventId, version);
      if (state.current.get(currentKey(battleId, eventId)) !== key) fail('STALE_AUTHORITY', 'a ticket can only be issued for the current finalized snapshot');
      const normalized = state.records.get(key);
      if (!normalized) fail('AUTHORITY_NOT_FOUND', 'no trusted synthetic FINAL record matches the issue request');
      const record = normalized.record;
      const claims = {
        schemaVersion: 1,
        issuerId: state.issuerId,
        ticketId: randomBytes(16).toString('hex'),
      };
      const signature = hmac(state.secret, canonicalJson(claims));
      state.issuedTickets.set(claims.ticketId, { key, snapshotDigest: normalized.snapshotDigest });
      return JSON.stringify({ ...claims, signature });
    },
    replaceCurrentRecordForTest(raw) {
      const normalized = normalizeRecord(raw);
      const { record, snapshotDigest } = normalized;
      const key = recordKey(record.battleId, record.eventId, record.version);
      const current = currentKey(record.battleId, record.eventId);
      state.records.set(key, normalized);
      state.current.set(current, key);
      return snapshotDigest;
    },
  });
  authorityState.set(authority, state);
  return authority;
}

function parseAndVerifyTicket(serialized, state) {
  if (typeof serialized !== 'string' || serialized.length > 16_384) fail('MALFORMED_TICKET', 'ticket must be a bounded JSON string');
  let ticket;
  try { ticket = JSON.parse(serialized); } catch { fail('MALFORMED_TICKET', 'ticket is not valid JSON'); }
  exactKeys(ticket, [...TICKET_KEYS, 'signature'], 'ticket', 'MALFORMED_TICKET');
  if (ticket.schemaVersion !== 1 || ticket.issuerId !== state.issuerId) fail('UNTRUSTED_ISSUER', 'ticket issuer or schema is not authorized');
  for (const key of ['ticketId', 'signature']) requiredString(ticket[key], `ticket.${key}`);
  if (!/^[0-9a-f]{32}$/.test(ticket.ticketId) || !/^[0-9a-f]{64}$/.test(ticket.signature)) fail('MALFORMED_TICKET', 'ticket ID or signature has an invalid encoding');
  const { signature, ...claims } = ticket;
  const expected = Buffer.from(hmac(state.secret, canonicalJson(claims)), 'hex');
  const received = Buffer.from(signature, 'hex');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) fail('INVALID_TICKET_SIGNATURE', 'serialized ticket is not authenticated by the synthetic authority');
  return deepFreeze(claims);
}

function validateExpected(expected) {
  exactKeys(expected, ['battleId', 'eventId', 'version'], 'expected binding');
  requiredString(expected.battleId, 'expected.battleId');
  requiredString(expected.eventId, 'expected.eventId');
  positiveVersion(expected.version, 'expected.version');
}

export function createIssuerAdapter(authority, { minimumValidJudges } = {}) {
  const state = authorityState.get(authority);
  if (!state) fail('UNTRUSTED_AUTHORITY', 'adapter requires the module-created synthetic authority object');
  positiveVersion(minimumValidJudges, 'minimumValidJudges');
  const consumed = new Map();
  const adapter = Object.freeze({
    consumeFinalTicket(serializedTicket, expectedBinding) {
      validateExpected(expectedBinding);
      const claims = parseAndVerifyTicket(serializedTicket, state);
      const ticketAuthority = state.issuedTickets.get(claims.ticketId);
      if (!ticketAuthority) fail('UNKNOWN_TICKET', 'synthetic authority has no record for this opaque ticket');
      const normalized = state.records.get(ticketAuthority.key);
      if (!normalized || normalized.snapshotDigest !== ticketAuthority.snapshotDigest) fail('AUTHORITY_SNAPSHOT_MISMATCH', 'ticket does not bind to a trusted finalized snapshot');
      const record = normalized.record;
      if (record.battleId !== expectedBinding.battleId || record.eventId !== expectedBinding.eventId || record.version !== expectedBinding.version) {
        fail('CONTEXT_BINDING_MISMATCH', 'ticket does not match the exact requested battle, event, and version');
      }
      if (state.current.get(currentKey(record.battleId, record.eventId)) !== ticketAuthority.key) fail('STALE_AUTHORITY', 'ticket refers to a superseded finalized snapshot');
      if (record.status !== 'FINAL') {
        fail('AUTHORITY_SNAPSHOT_MISMATCH', 'ticket finality or snapshot time does not match trusted authority');
      }
      const prior = consumed.get(claims.ticketId);
      if (prior) {
        if (prior.snapshotDigest !== ticketAuthority.snapshotDigest) fail('REPLAY_CONFLICT', 'ticket ID was already consumed for different authority material');
        return deepFreeze({ ...prior.response, replayed: true });
      }
      let roster;
      try {
        roster = evaluateRoster(record.input, record.judgeSnapshots, { minimum: minimumValidJudges });
      } catch (error) {
        if (error instanceof JudgeInputError && error.code === 'INSUFFICIENT_JUDGE_ROSTER') fail('INSUFFICIENT_VALID_JUDGES', error.message);
        if (error instanceof JudgeInputError) fail('INVALID_AUTHORIZED_EVALUATION_INPUT', error.message);
        throw error;
      }
      const response = deepFreeze({
        authorized: true,
        battleId: record.battleId,
        eventId: record.eventId,
        version: record.version,
        finalizedAt: record.finalizedAt,
        snapshotAt: record.snapshotAt,
        evaluatorVersion: roster.votes[0].algorithmVersion,
        validJudgeCount: roster.votes.length,
        rejectedJudgeCount: roster.rejected.length,
        judgeResults: roster.votes.map(toPublicResult),
        replayed: false,
      });
      consumed.set(claims.ticketId, { snapshotDigest: ticketAuthority.snapshotDigest, response });
      return response;
    },
  });
  return adapter;
}
