// Idempotent downstream effect-key ledger for F5.
// V126 acknowledged that checkpoint restore can re-emit the same effectKey from oracle.commit()
// returning NEW_KNOWLEDGE again (since the restored oracle no longer has the knowledge row).
// This ledger sits downstream of the oracle and deduplicates by effectKey, ensuring the
// relationship-effect is applied exactly once regardless of how many times NEW_KNOWLEDGE arrives.
//
// EL revision: adds exportState() / createEffectLedger(savedState) so the dedup set survives
// a process restart or ledger recreation. Without export/restore, createEffectLedger() always
// starts with an empty Map — the same effectKey returns APPLIED again after recreation,
// violating the at-most-once claim across checkpoint restores.
//
// Not anti-rollback: a caller who restores from an earlier exported snapshot loses entries
// that were applied after that snapshot. No external persistence or D1 guarantee is provided.
// This is a synthetic offline model only — no production economy tables.

const LEDGER_VERSION = 'chat07b-effect-ledger/v1';

export function importLedgerState(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('INVALID_LEDGER_STATE');
  if (raw.version !== LEDGER_VERSION) throw new TypeError('LEDGER_VERSION_MISMATCH');
  if (!Array.isArray(raw.entries)) throw new TypeError('INVALID_LEDGER_ENTRIES');
  const map = new Map();
  for (const entry of raw.entries) {
    if (entry === null || typeof entry !== 'object') throw new TypeError('INVALID_LEDGER_ENTRY');
    if (typeof entry.effectKey !== 'string' || entry.effectKey.length === 0) throw new TypeError('INVALID_ENTRY_EFFECT_KEY');
    if (typeof entry.knowledgeKey !== 'string' || entry.knowledgeKey.length === 0) throw new TypeError('INVALID_ENTRY_KNOWLEDGE_KEY');
    if (map.has(entry.effectKey)) throw new TypeError('DUPLICATE_ENTRY_IN_IMPORT');
    map.set(entry.effectKey, { effectKey: entry.effectKey, knowledgeKey: entry.knowledgeKey, appliedAt: entry.appliedAt });
  }
  return map;
}

export function createEffectLedger(savedState = null) {
  const applied = savedState !== null ? importLedgerState(savedState) : new Map();

  function apply({ effectKey, knowledgeKey }) {
    if (typeof effectKey !== 'string' || effectKey.length === 0) throw Error('INVALID_EFFECT_KEY');
    if (typeof knowledgeKey !== 'string' || knowledgeKey.length === 0) throw Error('INVALID_KNOWLEDGE_KEY');
    const existing = applied.get(effectKey);
    if (existing) {
      return { status: 'DUPLICATE_SKIPPED', reason: 'ALREADY_APPLIED', effectKey, knowledgeKey: existing.knowledgeKey };
    }
    const record = { effectKey, knowledgeKey, appliedAt: Date.now() };
    applied.set(effectKey, record);
    return { status: 'APPLIED', reason: 'FIRST_APPLICATION', effectKey, knowledgeKey };
  }

  function has(effectKey) {
    return applied.has(effectKey);
  }

  function stats() {
    return { appliedCount: applied.size };
  }

  // Returns a plain-JSON snapshot of the current dedup set.
  // Create a new ledger from it via createEffectLedger(exportState()).
  // Not anti-rollback: restoring from an earlier snapshot loses later entries.
  function exportState() {
    return {
      version: LEDGER_VERSION,
      entries: Array.from(applied.values()).map(e => ({ effectKey: e.effectKey, knowledgeKey: e.knowledgeKey, appliedAt: e.appliedAt })),
    };
  }

  return Object.freeze({ apply, has, stats, exportState });
}
