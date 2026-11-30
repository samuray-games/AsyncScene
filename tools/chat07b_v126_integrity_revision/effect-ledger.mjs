// Idempotent downstream effect-key ledger for F5.
// V126 acknowledged that checkpoint restore can re-emit the same effectKey from oracle.commit()
// returning NEW_KNOWLEDGE again (since the restored oracle no longer has the knowledge row).
// This ledger sits downstream of the oracle and deduplicates by effectKey, ensuring the
// relationship-effect is applied exactly once regardless of how many times NEW_KNOWLEDGE arrives.
// This is a synthetic offline model only — no production economy tables.

export function createEffectLedger() {
  const applied = new Map(); // effectKey -> { effectKey, knowledgeKey, appliedAt }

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

  return Object.freeze({ apply, has, stats });
}
