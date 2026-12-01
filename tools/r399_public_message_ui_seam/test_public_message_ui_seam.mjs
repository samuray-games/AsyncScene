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

// author must not be fabricated: reject empty authorDisplayName
check(adaptMessage(validMessage({ authorDisplayName: '' })).ok === false, 'empty authorDisplayName rejected');
check(adaptMessage(validMessage({ authorDisplayName: '  ' })).ok === false, 'whitespace-only authorDisplayName rejected');

// authorActorId must be present and non-empty (server identity, not fabricated by client)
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

// tie-breaking: same timestamp, sort by messageId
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

// empty input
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

// inherited prototype fields are not own properties — must be rejected
const inheritedMsg = Object.create({ messageId: 'msg_1' });
Object.assign(inheritedMsg, validMessage());
delete inheritedMsg.messageId;
check(adaptMessage(inheritedMsg).ok === false, 'inherited messageId not accepted as own property');

// unknown message field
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

// escapeHtml matches the renderer's escapeText exactly for all five special chars
for (const [char, expected] of [['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'], ["'", '&#39;']]) {
  check(escapeHtml(char) === expected, `escapeHtml encodes ${char} as ${expected}`);
}

// --- 8. No fabricated author or authority ---

process.stdout.write('\n# 8 — No fabricated author or authority\n');

// authorActorId is required (server identity)
check(adaptMessage(validMessage({ authorActorId: '' })).ok === false, 'blank authorActorId rejected');
check(adaptMessage(validMessage({ authorActorId: '  ' })).ok === false, 'whitespace authorActorId rejected');
// conversationId is required (server scope)
check(adaptMessage(validMessage({ conversationId: '' })).ok === false, 'blank conversationId rejected');
// schemaVersion must be server-issued value (1)
check(adaptMessage(validMessage({ schemaVersion: 0 })).ok === false, 'schemaVersion 0 rejected');

// item.author is exactly authorDisplayName (not authorActorId or any fabricated value)
const rAuth = adaptMessage(validMessage({ authorDisplayName: 'Сервер · имя', authorActorId: 'actor_42' }));
check(rAuth.ok === true && rAuth.item.author === 'Сервер · имя',
  'item.author is the exact server-supplied authorDisplayName');
check(rAuth.item.author !== 'actor_42', 'item.author is not the internal authorActorId');

// no extra authorship fields in item
const itemKeys = Object.keys(rAuth.item);
check(!itemKeys.includes('authorActorId'), 'item does not expose internal authorActorId');
check(!itemKeys.includes('conversationId'), 'item does not expose conversationId');
check(!itemKeys.includes('schemaVersion'), 'item does not expose schemaVersion');
check(!itemKeys.includes('channel'), 'item does not expose channel');

// rejected messages in buildTimeline are separated from valid items
const mixed = [
  validMessage({ messageId: 'msg_ok' }),
  validMessage({ channel: 'private', messageId: 'msg_private' }),
  validMessage({ messageId: 'msg_ok2', createdAtServer: '2026-10-31T11:00:00Z', revision: 2 }),
];
const tlMixed = buildTimeline(mixed);
check(tlMixed.items.length === 2, 'private message excluded from timeline items');
check(tlMixed.rejected.length === 1, 'private message collected in rejected');
check(tlMixed.rejected[0].raw.messageId === 'msg_private', 'rejected item identifies the refused message');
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

process.stdout.write('\nPUBLIC_MESSAGE_UI_SEAM_PASS\n');
