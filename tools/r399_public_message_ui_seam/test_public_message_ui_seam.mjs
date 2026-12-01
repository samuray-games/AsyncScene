/**
 * R399-04.1 / R400 test suite for the public message UI seam adapter.
 *
 * Assertion count note: this file uses check() helper calls, not node:test subtests.
 * Each check() is one assertion. R399 delivered 90 assertions; the report incorrectly
 * claimed 63. R400 adds regressions for timestamp precision, conversation binding,
 * rejected redaction, and renderer compatibility. Run with:
 *   node tools/r399_public_message_ui_seam/test_public_message_ui_seam.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  adaptMessage, buildTimeline, escapeHtml,
  ADAPTER_SCHEMA_VERSION, DEFAULT_PAGE_SIZE, CONTRACT_PIN,
} from './public_message_timeline_adapter.mjs';

const check = (condition, label) => {
  assert.ok(condition, label);
  process.stdout.write(`PASS ${label}\n`);
};

// --- Helpers ---

const validMessage = (overrides = {}) => Object.assign({
  messageId: 'msg_server_001',
  schemaVersion: 1,
  conversationId: 'public-main',
  channel: 'public',
  authorActorId: 'actor_stable_01',
  authorDisplayName: 'Мира',
  kind: 'text',
  content: { text: 'Привет, мир!' },
  createdAtServer: '2026-10-31T10:00:00.000Z',
  revision: 1,
  state: 'active',
}, overrides);

// --- 1. Valid public message ---

process.stdout.write('\n# 1 — Valid public message\n');

const r1 = adaptMessage(validMessage());
check(r1.ok === true, 'adaptMessage accepts a valid public text message');
check(r1.item.kind === 'text', 'item.kind is text');
check(r1.item.entityId === 'msg_server_001', 'item.entityId matches messageId');
check(r1.item.text === 'Привет, мир!', 'item.text preserves the message text');
check(typeof r1.item.publishedOrder === 'number', 'item.publishedOrder is a number');
check(r1.item.seam === true, 'item.seam marks seam-adapted origin');

// --- 2. Server-supplied identity and timestamp ---

process.stdout.write('\n# 2 — Server-supplied identity and timestamp\n');

const r2 = adaptMessage(validMessage({
  authorActorId: 'actor_server_xyz',
  authorDisplayName: 'Юна · игрок',
  createdAtServer: '2026-11-15T14:37:22.456Z',
  messageId: 'msg_srv_42',
}));
check(r2.ok === true, 'valid message with server-supplied identity is accepted');
check(r2.item.author === 'Юна · игрок', 'item.author comes from server-supplied authorDisplayName');
check(r2.item.time === '14:37', 'item.time is HH:MM extracted from createdAtServer');
check(r2.item.entityId === 'msg_srv_42', 'item.entityId is the server-issued messageId');

check(adaptMessage(validMessage({ authorDisplayName: '' })).ok === false, 'empty authorDisplayName rejected');
check(adaptMessage(validMessage({ authorDisplayName: '  ' })).ok === false, 'whitespace-only authorDisplayName rejected');
check(adaptMessage(validMessage({ authorActorId: '' })).ok === false, 'empty authorActorId rejected');

// --- 3. Chronological rendering ---

process.stdout.write('\n# 3 — Chronological rendering\n');

const msgs3 = [
  validMessage({ messageId: 'msg_c', createdAtServer: '2026-10-31T12:00:00Z', revision: 3 }),
  validMessage({ messageId: 'msg_a', createdAtServer: '2026-10-31T10:00:00Z', revision: 1 }),
  validMessage({ messageId: 'msg_b', createdAtServer: '2026-10-31T11:00:00Z', revision: 2 }),
];
const tl3 = buildTimeline(msgs3);
check(tl3.ok === true, 'buildTimeline accepts valid messages');
check(tl3.items.length === 3, 'all three messages in timeline');
check(tl3.items[0].entityId === 'msg_a', 'first item is earliest by timestamp');
check(tl3.items[1].entityId === 'msg_b', 'second item is middle timestamp');
check(tl3.items[2].entityId === 'msg_c', 'third item is latest timestamp');
check(tl3.items[0].publishedOrder === 1 && tl3.items[2].publishedOrder === 3,
  'publishedOrder reflects chronological position');

const msgs3t = [
  validMessage({ messageId: 'msg_z', createdAtServer: '2026-10-31T10:00:00Z', revision: 1 }),
  validMessage({ messageId: 'msg_a', createdAtServer: '2026-10-31T10:00:00Z', revision: 1 }),
];
const tl3t = buildTimeline(msgs3t);
check(tl3t.items[0].entityId === 'msg_a' && tl3t.items[1].entityId === 'msg_z',
  'same-timestamp messages are tie-broken by messageId');

// --- 4. Pagination compatibility ---

process.stdout.write('\n# 4 — Pagination compatibility\n');

const msgs4 = Array.from({ length: 20 }, (_, i) => validMessage({
  messageId: `msg_${String(i).padStart(3, '0')}`,
  createdAtServer: `2026-10-31T${String(10 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z`,
  revision: i + 1,
}));
const tl4p0 = buildTimeline(msgs4, { page: 0, pageSize: 8 });
check(tl4p0.ok === true && tl4p0.items.length === 8, 'page 0 returns 8 items');
check(tl4p0.total === 20 && tl4p0.pageCount === 3, 'total and pageCount are correct');
const tl4p1 = buildTimeline(msgs4, { page: 1, pageSize: 8 });
check(tl4p1.items.length === 8, 'page 1 returns 8 items');
check(tl4p0.items[0].entityId !== tl4p1.items[0].entityId, 'pages do not overlap');
const tl4p2 = buildTimeline(msgs4, { page: 2, pageSize: 8 });
check(tl4p2.items.length === 4, 'last page returns remaining 4 items');
check(DEFAULT_PAGE_SIZE === 8, 'DEFAULT_PAGE_SIZE matches renderer PAGE_SIZE');

const tlEmpty = buildTimeline([]);
check(tlEmpty.ok === true && tlEmpty.items.length === 0 && tlEmpty.total === 0, 'empty input is a valid empty timeline');

// --- 5. Malformed message rejection ---

process.stdout.write('\n# 5 — Malformed message rejection\n');

check(adaptMessage(null).ok === false, 'null rejected');
check(adaptMessage('string').ok === false, 'string rejected');
check(adaptMessage([]).ok === false, 'array rejected');
check(adaptMessage({}).ok === false, 'empty object rejected (all fields missing)');
check(adaptMessage(validMessage({ messageId: '' })).ok === false, 'empty messageId rejected');
check(adaptMessage(validMessage({ schemaVersion: 2 })).ok === false, 'unsupported schemaVersion rejected');
check(adaptMessage(validMessage({ revision: 0 })).ok === false, 'revision=0 rejected');
check(adaptMessage(validMessage({ revision: -1 })).ok === false, 'negative revision rejected');
check(adaptMessage(validMessage({ content: { text: '' } })).ok === false, 'empty text rejected');
check(adaptMessage(validMessage({ content: { text: ' ' } })).ok === false, 'whitespace-only text rejected');
check(adaptMessage(validMessage({ content: { text: 'x'.repeat(2001) } })).ok === false, 'oversized text rejected');
check(adaptMessage(validMessage({ content: { text: 'ok', extra: 1 } })).ok === false, 'unknown content field rejected');

const inheritedMsg = Object.create({ messageId: 'msg_1' });
Object.assign(inheritedMsg, validMessage());
delete inheritedMsg.messageId;
check(adaptMessage(inheritedMsg).ok === false, 'inherited messageId not accepted as own property');

check(adaptMessage(validMessage({ battleId: 'battle_1' })).ok === false, 'unknown field battleId rejected');

// --- 6. Unsupported / private message rejection ---

process.stdout.write('\n# 6 — Unsupported / private message rejection\n');

check(adaptMessage(validMessage({ channel: 'private' })).ok === false, 'private channel rejected');
check(adaptMessage(validMessage({ channel: 'dm' })).ok === false, 'dm channel rejected');
check(adaptMessage(validMessage({ channel: 'system' })).ok === false, 'system channel rejected');
check(adaptMessage(validMessage({ kind: 'system' })).ok === false, 'system kind rejected');
check(adaptMessage(validMessage({ kind: 'sticker' })).ok === false, 'sticker kind rejected');
check(adaptMessage(validMessage({ kind: 'image' })).ok === false, 'image kind rejected');
check(adaptMessage(validMessage({ state: 'deleted' })).ok === false, 'deleted state rejected');
check(adaptMessage(validMessage({ state: 'pending' })).ok === false, 'pending state rejected');
check(adaptMessage(validMessage({ state: 'hidden' })).ok === false, 'hidden state rejected');

// --- 7. Safe text rendering (no HTML injection) ---

process.stdout.write('\n# 7 — Safe text rendering (no HTML injection)\n');

const htmlPayload = '<img src=x onerror=alert(1)>';
const rHtml = adaptMessage(validMessage({ content: { text: htmlPayload } }));
check(rHtml.ok === true, 'message with HTML chars in text is accepted by adapter');
check(rHtml.item.text === htmlPayload, 'adapter passes raw text unchanged (renderer escapes before DOM insertion)');
check(!rHtml.item.text.includes('&lt;'), 'adapter does not pre-escape (escaping is the renderer responsibility)');

const escaped = escapeHtml(htmlPayload);
check(escaped === '&lt;img src=x onerror=alert(1)&gt;', 'escapeHtml neutralises angle brackets');
check(!escaped.includes('<img'), 'escapeHtml removes raw <img tag');
check(escaped.includes('&lt;img'), 'escapeHtml encodes < so tag cannot be parsed by browser');
check(escaped.includes('onerror=alert(1)'), 'escapeHtml preserves onerror text as literal characters (non-executable in encoded context)');

const scriptTag = '<script>window.location="https://evil.example/"</script>';
const escapedScript = escapeHtml(scriptTag);
check(!escapedScript.includes('<script'), 'escapeHtml removes <script tag');
check(escapedScript.includes('&lt;script'), 'escapeHtml encodes < in script tag');

for (const [char, expected] of [['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'], ["'", '&#39;']]) {
  check(escapeHtml(char) === expected, `escapeHtml encodes ${char} as ${expected}`);
}

// --- 8. No fabricated author or authority ---

process.stdout.write('\n# 8 — No fabricated author or authority\n');

check(adaptMessage(validMessage({ authorActorId: '' })).ok === false, 'blank authorActorId rejected');
check(adaptMessage(validMessage({ authorActorId: '  ' })).ok === false, 'whitespace authorActorId rejected');
check(adaptMessage(validMessage({ conversationId: '' })).ok === false, 'blank conversationId rejected');
check(adaptMessage(validMessage({ schemaVersion: 0 })).ok === false, 'schemaVersion 0 rejected');

const rAuth = adaptMessage(validMessage({ authorDisplayName: 'Сервер · имя', authorActorId: 'actor_42' }));
check(rAuth.ok === true && rAuth.item.author === 'Сервер · имя',
  'item.author is the exact server-supplied authorDisplayName');
check(rAuth.item.author !== 'actor_42', 'item.author is not the internal authorActorId');

const itemKeys = Object.keys(rAuth.item);
check(!itemKeys.includes('authorActorId'), 'item does not expose internal authorActorId');
check(!itemKeys.includes('conversationId'), 'item does not expose conversationId');
check(!itemKeys.includes('schemaVersion'), 'item does not expose schemaVersion');
check(!itemKeys.includes('channel'), 'item does not expose channel');

const mixed = [
  validMessage({ messageId: 'msg_ok' }),
  validMessage({ channel: 'private', messageId: 'msg_private' }),
  validMessage({ messageId: 'msg_ok2', createdAtServer: '2026-10-31T11:00:00Z', revision: 2 }),
];
const tlMixed = buildTimeline(mixed);
check(tlMixed.items.length === 2, 'private message excluded from timeline items');
check(tlMixed.rejected.length === 1, 'private message collected in rejected');
check(tlMixed.rejected[0].messageId === 'msg_private', 'rejected entry identifies the refused message');
check(tlMixed.items.every((item) => !itemKeys.includes('channel')), 'valid items do not expose channel');

// --- 9. Disabled sending ---

process.stdout.write('\n# 9 — Disabled sending\n');

const previewHtml = fs.readFileSync(
  new URL('./seam_preview.html', import.meta.url), 'utf8');
check(/<textarea[^>]*\bdisabled\b/.test(previewHtml), 'seam preview: composer textarea is disabled');
check(/<button[^>]*\bdisabled\b[^>]*>.*?Отправить/.test(previewHtml),
  'seam preview: send button is disabled');
check(!/<form[^>]*action/.test(previewHtml), 'seam preview: no form submit action');
check(previewHtml.includes('только для чтения') || previewHtml.includes('недоступна'),
  'seam preview: disabled state has an explanatory label');
check(previewHtml.includes('ADAPTER') || previewHtml.includes('adapter') || previewHtml.includes('адаптер'),
  'seam preview: labels itself as adapter-only (renderer not directly wired)');
check(previewHtml.includes('не подключён') || previewHtml.includes('не используется') || previewHtml.includes('not wired'),
  'seam preview: acknowledges renderer is not directly wired');

// --- Module integrity ---

process.stdout.write('\n# Module integrity\n');

check(ADAPTER_SCHEMA_VERSION === 1, 'ADAPTER_SCHEMA_VERSION is 1');
check(CONTRACT_PIN === '5b42ca728fbe709f7eb57b2e4bbee642f65fa22f', 'CONTRACT_PIN matches pinned PR462 HEAD');

const SOURCE = fs.readFileSync(
  new URL('./public_message_timeline_adapter.mjs', import.meta.url), 'utf8');
check(SOURCE.includes("CONTRACT_PIN = '5b42ca728fbe709f7eb57b2e4bbee642f65fa22f'"), 'contract pin is in adapter source');
check(!SOURCE.includes('fetch('), 'adapter has no fetch() call');
check(!SOURCE.includes('XMLHttpRequest'), 'adapter has no XHR');
check(!SOURCE.includes('WebSocket'), 'adapter has no WebSocket');
check(!SOURCE.includes('localStorage'), 'adapter has no localStorage');
check(!SOURCE.includes('sessionStorage'), 'adapter has no sessionStorage');
check(SOURCE.includes('Date.parse('), 'adapter uses Date.parse() for numeric timestamp sort');
check(SOURCE.includes('MIXED_CONVERSATION'), 'adapter guards against mixed-conversation input');

// Renderer compatibility: item shape must match fields the renderer fixture format expects.
// (Renderer source: tools/chat04_1_general_chat.js PR453@e55eaedb; not wired directly
//  because the IIFE requires specific live DOM elements not available in a module context.)
const rendererExpectedFields = ['kind', 'entityId', 'author', 'time', 'text', 'publishedOrder'];
const rCompat = adaptMessage(validMessage());
check(rCompat.ok === true, 'valid message adapts for renderer compatibility check');
check(rendererExpectedFields.every((f) => f in rCompat.item),
  'adapted item has all renderer-expected fields (kind, entityId, author, time, text, publishedOrder)');
check(typeof rCompat.item.publishedOrder === 'number',
  'publishedOrder is numeric (renderer uses numeric sort: a.publishedOrder - b.publishedOrder)');

// --- 10. R400 regressions ---

process.stdout.write('\n# 10 — R400 regressions\n');

// 10a. Timestamp precision: lexicographic sort bug
// '2026-10-31T10:00:00Z' and '2026-10-31T10:00:00.000Z' represent the same moment but
// compare differently lexicographically ('Z'=90 > '.'=46). Date.parse() fixes this.
process.stdout.write('\n## 10a — Timestamp precision (R400 regression)\n');

const msgWhole = validMessage({ messageId: 'msg_whole', createdAtServer: '2026-10-31T10:00:00Z', revision: 1 });
const msgFrac = validMessage({ messageId: 'msg_frac', createdAtServer: '2026-10-31T10:00:00.000Z', revision: 1 });
const tlPrec = buildTimeline([msgWhole, msgFrac]);
check(tlPrec.ok === true && tlPrec.items.length === 2, 'whole-second and fractional-second same-time both accepted');
// Same moment → tie-break by messageId: 'msg_frac' < 'msg_whole' lexicographically
check(tlPrec.items[0].entityId === 'msg_frac', 'fractional-second same-time sorts before whole-second by messageId tie-break');
check(tlPrec.items[1].entityId === 'msg_whole', 'whole-second same-time sorts after fractional-second by messageId tie-break');

// 999ms < next second (must not be inverted by lexicographic sort of the Z vs . suffix)
const msgNear = validMessage({ messageId: 'msg_999', createdAtServer: '2026-10-31T10:00:00.999Z', revision: 1 });
const msgNext = validMessage({ messageId: 'msg_next', createdAtServer: '2026-10-31T10:00:01Z', revision: 2 });
const tlNext = buildTimeline([msgNext, msgNear]);
check(tlNext.ok === true && tlNext.items.length === 2, 'fractional near-second messages accepted');
check(tlNext.items[0].entityId === 'msg_999', '999ms timestamp sorts before the next whole second');
check(tlNext.items[1].entityId === 'msg_next', 'next whole-second sorts after sub-second timestamp');

// 10b. Conversation binding
process.stdout.write('\n## 10b — Conversation binding (R400 regression)\n');

const msgConvA = validMessage({ messageId: 'msg_a', conversationId: 'public-main' });
const msgConvB = validMessage({
  messageId: 'msg_b', conversationId: 'public-other',
  createdAtServer: '2026-10-31T11:00:00Z', revision: 2,
});
const tlMixedConv = buildTimeline([msgConvA, msgConvB]);
check(tlMixedConv.ok === false, 'mixed conversationIds rejected by buildTimeline');
check(tlMixedConv.errors[0].code === 'MIXED_CONVERSATION', 'MIXED_CONVERSATION error code returned');
check(Array.isArray(tlMixedConv.items) && tlMixedConv.items.length === 0, 'mixed-conversation result has empty items');

// Invalid message in a single-conversation set does not trigger MIXED_CONVERSATION
const msgConvC = validMessage({
  messageId: 'msg_c', conversationId: 'public-main',
  createdAtServer: '2026-10-31T11:00:00Z', revision: 2,
});
const tlSameConv = buildTimeline([msgConvA, msgConvC]);
check(tlSameConv.ok === true, 'same conversationId accepted in buildTimeline');

// 10c. Rejected payload redaction
process.stdout.write('\n## 10c — Rejected payload redaction (R400 regression)\n');

const tlPrivateRedact = buildTimeline([
  validMessage({ messageId: 'msg_ok' }),
  validMessage({ channel: 'private', messageId: 'msg_priv', authorActorId: 'secret_actor_id' }),
]);
check(tlPrivateRedact.rejected.length === 1, 'private message collected in rejected (redaction test)');
const rejEntry = tlPrivateRedact.rejected[0];
check(!('raw' in rejEntry), 'rejected entry does not expose raw payload field');
check(!JSON.stringify(rejEntry).includes('secret_actor_id'), 'rejected entry does not expose private authorActorId');
check(!JSON.stringify(rejEntry).includes('private'), 'rejected entry does not expose the private channel value');
check(Array.isArray(rejEntry.errors), 'rejected entry has an errors array');
// messageId is the only safe reference that may be included
const allowedRejectedKeys = new Set(['errors', 'messageId']);
check(Object.keys(rejEntry).every((k) => allowedRejectedKeys.has(k)),
  'rejected entry has only errors and optional messageId');

process.stdout.write('\nPUBLIC_MESSAGE_UI_SEAM_PASS\n');
