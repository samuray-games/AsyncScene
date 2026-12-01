/**
 * R399-04.1 / R400 — Public message UI seam adapter.
 *
 * Connects the public message contract (messaging-server PR462@5b42ca72)
 * to the general chat renderer item format (tools PR453@e55eaedb).
 *
 * Contract snapshot: functions are inlined because messaging-server/src/message-contract.mjs
 * is not on main at this baseline. The snapshot is a partial functional snapshot with
 * documented renames and adaptations — not byte-exact verbatim. The pinned source is
 * authoritative: 5b42ca728fbe709f7eb57b2e4bbee642f65fa22f
 *
 * Documented divergences from the pinned source:
 *   - result() → contractResult()   (rename to avoid shadowing)
 *   - issue()  → contractIssue()    (rename to avoid shadowing)
 *   - Only validation helpers included; createPublicMessage, validatePublicMessageRequest,
 *     canonicalizePublicMessageOperation and validateMessageAcknowledgement are omitted.
 *   - validatePublicMessageShape (below) is new: derived from the message-object validation
 *     block inside validateMessageAcknowledgement in the pinned source, extracted as a
 *     standalone function for adapter use.
 *
 * This module has no transport, authentication, storage, delivery, deduplication, or send
 * logic. All identity and timestamps must be server-supplied; none are fabricated here.
 */

export const ADAPTER_SCHEMA_VERSION = 1;
export const DEFAULT_PAGE_SIZE = 8;
export const CONTRACT_PIN = '5b42ca728fbe709f7eb57b2e4bbee642f65fa22f';

// --- Partial contract snapshot from messaging-server/src/message-contract.mjs ---
// Pinned source: PR462 HEAD 5b42ca728fbe709f7eb57b2e4bbee642f65fa22f
// Functions renamed as documented above. Logic is structurally identical.

const MESSAGE_SCHEMA_VERSION = 1;

const MESSAGE_KEYS = new Set([
  'messageId', 'schemaVersion', 'conversationId', 'channel', 'authorActorId',
  'authorDisplayName', 'kind', 'content', 'createdAtServer', 'revision', 'state',
]);

const TEXT_KEYS = new Set(['text']);
const MAX_MESSAGE_TEXT_LENGTH = 2000;

function contractResult(ok, errors = []) {
  return Object.freeze({ ok, errors: Object.freeze(errors) });
}

function contractIssue(code, field, message) {
  return { code, field, message };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isValidServerTimestamp(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
  if (!match || match[0] !== value) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1]
    && hour <= 23 && minute <= 59 && second <= 59;
}

function unknownFields(value, allowed, prefix = '') {
  return Object.keys(value).filter((key) => !allowed.has(key)).map((key) =>
    contractIssue('UNKNOWN_FIELD', prefix ? `${prefix}.${key}` : key, 'Field is not allowed.'));
}

function validatePublicTextMessage(value, fieldPrefix = 'content') {
  if (!isRecord(value)) {
    return contractResult(false, [contractIssue('INVALID_OBJECT', 'content', 'Expected an object.')]);
  }
  const errors = unknownFields(value, TEXT_KEYS, fieldPrefix);
  if (!hasOwn(value, 'text')) {
    errors.push(contractIssue('MISSING_FIELD', `${fieldPrefix}.text`, 'Field must be an own property.'));
  }
  if (typeof value.text !== 'string') {
    errors.push(contractIssue('INVALID_TEXT', `${fieldPrefix}.text`, 'Text must be a string.'));
  } else {
    if (value.text.trim().length === 0) {
      errors.push(contractIssue('EMPTY_TEXT', `${fieldPrefix}.text`, 'Text must not be empty.'));
    }
    if (value.text.length > MAX_MESSAGE_TEXT_LENGTH) {
      errors.push(contractIssue('TEXT_TOO_LONG', `${fieldPrefix}.text`,
        `Text must not exceed ${MAX_MESSAGE_TEXT_LENGTH} UTF-16 code units.`));
    }
  }
  return contractResult(errors.length === 0, errors);
}

// Derived from the inner message-object validation in validateMessageAcknowledgement (PR462).
function validatePublicMessageShape(value) {
  if (!isRecord(value)) {
    return contractResult(false, [contractIssue('INVALID_OBJECT', 'message', 'Expected an object.')]);
  }
  const errors = unknownFields(value, MESSAGE_KEYS, 'message');
  for (const field of MESSAGE_KEYS) {
    if (!hasOwn(value, field)) {
      errors.push(contractIssue('MISSING_FIELD', `message.${field}`, 'Field must be an own property.'));
    }
  }
  for (const field of ['messageId', 'conversationId', 'authorActorId', 'authorDisplayName']) {
    if (typeof value[field] !== 'string' || !value[field].trim()) {
      errors.push(contractIssue('INVALID_MESSAGE', `message.${field}`, 'Expected a non-empty string.'));
    }
  }
  if (!isValidServerTimestamp(value.createdAtServer)) {
    errors.push(contractIssue('INVALID_MESSAGE', 'message.createdAtServer', 'Expected a valid UTC timestamp.'));
  }
  if (value.schemaVersion !== MESSAGE_SCHEMA_VERSION) {
    errors.push(contractIssue('INVALID_MESSAGE', 'message.schemaVersion', 'Unsupported schema version.'));
  }
  if (value.channel !== 'public' || value.kind !== 'text' || value.state !== 'active') {
    errors.push(contractIssue('REJECTED_MESSAGE', 'message', 'Expected an active public text message.'));
  }
  if (!Number.isSafeInteger(value.revision) || value.revision < 1) {
    errors.push(contractIssue('INVALID_MESSAGE', 'message.revision', 'Expected a positive safe integer.'));
  }
  if (!isRecord(value.content)) {
    errors.push(contractIssue('INVALID_MESSAGE', 'message.content', 'Expected content object.'));
  } else {
    errors.push(...validatePublicTextMessage(value.content, 'message.content').errors);
  }
  return contractResult(errors.length === 0, errors);
}

// --- Seam adapter ---

function extractTimeHHMM(createdAtServer) {
  const m = /T(\d{2}):(\d{2})/.exec(createdAtServer);
  return m ? `${m[1]}:${m[2]}` : '??:??';
}

/**
 * Escapes HTML special chars for safe insertion into DOM innerHTML.
 * Identical in behavior to escapeText in tools/chat04_1_general_chat.js (PR453).
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

/**
 * Validates and adapts one server message to a renderer item.
 * Input: shaped public message in PR462 contract format.
 * Returns { ok: true, item } or { ok: false, errors }.
 *
 * item.publishedOrder is set from raw.revision; buildTimeline overwrites it
 * with the global chronological position for multi-message timelines.
 */
export function adaptMessage(raw) {
  const validation = validatePublicMessageShape(raw);
  if (!validation.ok) return { ok: false, errors: validation.errors };

  const item = Object.freeze({
    kind: 'text',
    entityId: raw.messageId,
    author: raw.authorDisplayName,
    time: extractTimeHHMM(raw.createdAtServer),
    text: raw.content.text,
    publishedOrder: raw.revision,
    seam: true,
  });

  return { ok: true, item };
}

/**
 * Validates, sorts, and paginates an array of raw server messages.
 *
 * All valid messages must share the same conversationId. Mixed-conversation
 * input is rejected to prevent silently merging unrelated timelines.
 *
 * Messages are sorted chronologically using Date.parse() (numeric milliseconds),
 * which correctly orders both whole-second and fractional-second UTC timestamps.
 * Tie-breaking by messageId is deterministic.
 *
 * publishedOrder is re-assigned as a 1-based global position after sorting.
 *
 * Invalid messages are collected in rejected[]. Rejected entries expose only
 * the error list and a safe messageId reference — not the raw payload.
 *
 * @param {unknown[]} rawMessages
 * @param {{ page?: number, pageSize?: number }} opts
 */
export function buildTimeline(rawMessages, { page = 0, pageSize = DEFAULT_PAGE_SIZE } = {}) {
  if (!Array.isArray(rawMessages)) {
    return {
      ok: false, items: [], rejected: [], total: 0, page: 0, pageSize, pageCount: 0,
      errors: [{ code: 'INVALID_INPUT', message: 'rawMessages must be an array.' }],
    };
  }
  if (!Number.isSafeInteger(page) || page < 0) {
    return {
      ok: false, items: [], rejected: [], total: 0, page: 0, pageSize, pageCount: 0,
      errors: [{ code: 'INVALID_PAGE', message: 'page must be a non-negative integer.' }],
    };
  }
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    return {
      ok: false, items: [], rejected: [], total: 0, page: 0, pageSize, pageCount: 0,
      errors: [{ code: 'INVALID_PAGE_SIZE', message: 'pageSize must be a positive integer.' }],
    };
  }

  const results = rawMessages.map((raw) => ({ raw, result: adaptMessage(raw) }));
  const valid = results.filter(({ result }) => result.ok).map(({ raw, result }) => ({ raw, item: result.item }));

  // Rejected entries: errors + safe messageId reference only. Raw payload is not returned
  // because it may contain private-channel content or other sensitive fields.
  const rejected = results
    .filter(({ result }) => !result.ok)
    .map(({ raw, result }) => {
      const ref = isRecord(raw) && typeof raw.messageId === 'string' && raw.messageId.trim()
        ? raw.messageId : undefined;
      return Object.freeze({ errors: result.errors, ...(ref !== undefined ? { messageId: ref } : {}) });
    });

  // Guard: reject mixed-conversation input to prevent silent timeline merging.
  const conversationIds = new Set(valid.map(({ raw }) => raw.conversationId));
  if (conversationIds.size > 1) {
    return {
      ok: false, items: [], rejected, total: 0, page: 0, pageSize, pageCount: 0,
      errors: [{ code: 'MIXED_CONVERSATION', message: 'All messages must share the same conversationId.' }],
    };
  }

  // Chronological sort: Date.parse() gives correct numeric ms comparison regardless of
  // whether the timestamp has fractional seconds (e.g. '10:00:00Z' vs '10:00:00.000Z'
  // represent the same moment but compare differently lexicographically).
  valid.sort((a, b) => {
    const tA = Date.parse(a.raw.createdAtServer);
    const tB = Date.parse(b.raw.createdAtServer);
    if (tA !== tB) return tA - tB;
    const idA = a.raw.messageId;
    const idB = b.raw.messageId;
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });

  const sorted = valid.map(({ item }, i) => Object.freeze({ ...item, publishedOrder: i + 1 }));

  const total = sorted.length;
  const pageCount = total === 0 ? 0 : Math.ceil(total / pageSize);
  const start = page * pageSize;
  const pageItems = sorted.slice(start, start + pageSize);

  return { ok: true, items: pageItems, rejected, total, page, pageSize, pageCount };
}
