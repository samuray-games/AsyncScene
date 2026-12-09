import assert from "node:assert/strict";
import test from "node:test";
import { projectSharedFinalOutcome } from "./shared-final-outcome-projection.mjs";

function fighterView(self, recognizedOutcome = "PENDING", phase = "final", version = 8) {
  return {
    battleId: "battle-42",
    version,
    phase,
    participants: { self, opponent: self === "fighter-A" ? "fighter-B" : "fighter-A" },
    selfSide: self === "fighter-A" ? "A" : "B",
    relativeLabel: self === "fighter-A" ? "Победа A" : "Поражение B",
    recognizedOutcome,
  };
}

function persistedFinal(recognizedOutcome, overrides = {}) {
  return {
    battleId: "battle-42",
    version: 8,
    phase: "final",
    recognizedOutcome,
    ...overrides,
  };
}

test("both fighter views take the same persisted outcome while retaining viewer fields", () => {
  const authoritative = persistedFinal("A_WIN");
  const viewA = fighterView("fighter-A");
  const viewB = fighterView("fighter-B");
  const projectedA = projectSharedFinalOutcome(viewA, authoritative);
  const projectedB = projectSharedFinalOutcome(viewB, authoritative);

  assert.equal(projectedA.recognizedOutcome, "A_WIN");
  assert.equal(projectedB.recognizedOutcome, "A_WIN");
  assert.deepEqual(projectedA.participants, viewA.participants);
  assert.deepEqual(projectedB.participants, viewB.participants);
  assert.equal(projectedA.selfSide, "A");
  assert.equal(projectedB.selfSide, "B");
  assert.equal(projectedA.relativeLabel, "Победа A");
  assert.equal(projectedB.relativeLabel, "Поражение B");
  assert.equal(viewA.recognizedOutcome, "PENDING");
  assert.equal(viewB.recognizedOutcome, "PENDING");
});

test("ignores a result for another battle or version", () => {
  const view = fighterView("fighter-A");
  assert.strictEqual(
    projectSharedFinalOutcome(view, persistedFinal("B_WIN", { battleId: "battle-other" })),
    view,
  );
  assert.strictEqual(
    projectSharedFinalOutcome(view, persistedFinal("B_WIN", { version: 7 })),
    view,
  );
});

test("does not project unless both inputs use the existing final-phase contract", () => {
  const view = fighterView("fighter-A");
  assert.strictEqual(
    projectSharedFinalOutcome(view, persistedFinal("DRAW", { phase: "revealed" })),
    view,
  );
  const unrevealedView = fighterView("fighter-A", "PENDING", "revealed");
  assert.strictEqual(
    projectSharedFinalOutcome(unrevealedView, persistedFinal("DRAW")),
    unrevealedView,
  );
  assert.strictEqual(
    projectSharedFinalOutcome(view, { battleId: "battle-42", version: 8, phase: "final", finalChoice: "A" }),
    view,
  );
  assert.strictEqual(
    projectSharedFinalOutcome(view, persistedFinal("PENDING")),
    view,
  );
});

test("honors DRAW only when the authoritative final projection explicitly declares DRAW", () => {
  const view = fighterView("fighter-B", "B_WIN");
  const projected = projectSharedFinalOutcome(view, persistedFinal("DRAW"));
  assert.equal(projected.recognizedOutcome, "DRAW");
  assert.equal(projected.selfSide, "B");
  assert.equal(projectSharedFinalOutcome(view, {
    battleId: "battle-42",
    version: 8,
    phase: "final",
    finalChoice: "A",
    countA: 4,
    countB: 4,
  }), view);
});

test("leaves already-matching views untouched", () => {
  const view = fighterView("fighter-A", "DRAW");
  assert.strictEqual(projectSharedFinalOutcome(view, persistedFinal("DRAW")), view);
});
