// Strict, reusable validators for the K2 public spectator wire shapes.
// This checks DTO shape and state consistency only; it does not authorize reads,
// establish ballot ownership, or prove that a server emitted an authorized view.

const PROJECTION_KEYS = [
  "schemaVersion", "battleId", "projectionVersion", "rulesVersion", "phase",
  "participantNames", "dialogue", "mechanicalOutcome", "vote",
  "socialOutcome", "recognizedOutcome", "finalScore", "narrative",
];
const OUTCOMES = ["A_WIN", "B_WIN", "DRAW"];
const PHASES = ["waiting", "revealed", "final", "expired"];
const VOTE_STATES = ["none", "open", "closed"];
const COLORS = ["y", "o", "r", "k"];

function issue(issues, code, path) {
  issues.push({ code, path });
}

function readRecord(input, path, required, optional, issues) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    issue(issues, "EXPECTED_OBJECT", path);
    return null;
  }
  let proto;
  let keys;
  let descriptors;
  try {
    proto = Object.getPrototypeOf(input);
    keys = Reflect.ownKeys(input);
    descriptors = Object.getOwnPropertyDescriptors(input);
  } catch {
    issue(issues, "UNREADABLE_OBJECT", path);
    return null;
  }
  if (proto !== Object.prototype && proto !== null) issue(issues, "NON_PLAIN_OBJECT", path);
  const allowed = new Set([...required, ...optional]);
  const values = Object.create(null);
  for (const key of keys) {
    if (typeof key !== "string") {
      issue(issues, "SYMBOL_PROPERTY", path);
      continue;
    }
    if (!allowed.has(key)) {
      issue(issues, "ADDITIONAL_PROPERTY", path + "." + key);
      continue;
    }
    const descriptor = descriptors[key];
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
      issue(issues, "NON_DATA_PROPERTY", path + "." + key);
      continue;
    }
    values[key] = descriptor.value;
  }
  for (const key of required) {
    if (!Object.hasOwn(values, key)) issue(issues, "MISSING_PROPERTY", path + "." + key);
  }
  return values;
}

function readArray(input, path, issues) {
  if (!Array.isArray(input)) {
    issue(issues, "EXPECTED_ARRAY", path);
    return null;
  }
  let proto;
  let keys;
  let descriptors;
  try {
    proto = Object.getPrototypeOf(input);
    keys = Reflect.ownKeys(input);
    descriptors = Object.getOwnPropertyDescriptors(input);
  } catch {
    issue(issues, "UNREADABLE_ARRAY", path);
    return null;
  }
  if (proto !== Array.prototype) issue(issues, "NON_PLAIN_ARRAY", path);
  const values = [];
  if (!Object.hasOwn(descriptors, "length") || keys.length !== input.length + 1) {
    issue(issues, "ARRAY_EXTRA_PROPERTY", path);
  }
  for (let i = 0; i < input.length; i++) {
    const key = String(i);
    const descriptor = descriptors[key];
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
      issue(issues, "ARRAY_HOLE_OR_ACCESSOR", path + "[" + i + "]");
      values.push(undefined);
    } else {
      values.push(descriptor.value);
    }
  }
  for (const key of keys) {
    if (key === "length") continue;
    if (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= input.length) {
      issue(issues, "ARRAY_EXTRA_PROPERTY", path);
    }
  }
  return values;
}

function requireString(value, path, issues, nonempty = false) {
  if (typeof value !== "string" || (nonempty && value.length === 0)) issue(issues, "EXPECTED_STRING", path);
}
function requireEnum(value, values, path, issues) {
  if (!values.includes(value)) issue(issues, "INVALID_ENUM", path);
}
function requireInteger(value, path, issues) {
  if (!Number.isSafeInteger(value) || value < 0) issue(issues, "EXPECTED_NONNEGATIVE_INTEGER", path);
}
function requireBoolean(value, path, issues) {
  if (typeof value !== "boolean") issue(issues, "EXPECTED_BOOLEAN", path);
}
function absent(value, key, path, issues) {
  if (Object.hasOwn(value, key)) issue(issues, "FIELD_NOT_ALLOWED_IN_STATE", path + "." + key);
}
function present(value, key, path, issues) {
  if (!Object.hasOwn(value, key)) issue(issues, "MISSING_PROPERTY", path + "." + key);
}

function validateNames(value, path, issues) {
  const names = readRecord(value, path, ["A", "B"], [], issues);
  if (!names) return;
  requireString(names.A, path + ".A", issues);
  requireString(names.B, path + ".B", issues);
}
function validateDialogue(value, path, issues) {
  const sides = readRecord(value, path, ["A", "B"], [], issues);
  if (!sides) return;
  for (const side of ["A", "B"]) {
    const channels = readRecord(sides[side], path + "." + side, ["attack", "defense"], [], issues);
    if (!channels) continue;
    for (const channel of ["attack", "defense"]) {
      const itemPath = path + "." + side + "." + channel;
      const item = readRecord(channels[channel], itemPath, ["text", "color"], [], issues);
      if (!item) continue;
      requireString(item.text, itemPath + ".text", issues);
      requireEnum(item.color, COLORS, itemPath + ".color", issues);
    }
  }
}
function validateFinalScore(value, path, issues) {
  const score = readRecord(value, path, ["A", "B", "total"], [], issues);
  if (!score) return score;
  let safeIntegers = true;
  for (const key of ["A", "B", "total"]) {
    requireInteger(score[key], path + "." + key, issues);
    if (!Number.isSafeInteger(score[key]) || score[key] < 0) safeIntegers = false;
  }
  if (!safeIntegers) return score;
  const sum = score.A + score.B;
  if (!Number.isSafeInteger(sum)) {
    issue(issues, "UNSAFE_FINAL_SCORE_SUM", path);
  } else if (sum !== score.total) {
    issue(issues, "FINAL_SCORE_TOTAL_MISMATCH", path + ".total");
  }
  return score;
}

function validateVoteFinalConsistency(dto, score, issues) {
  if (!score || !["A", "B", "total"].every((key) =>
    Number.isSafeInteger(score[key]) && score[key] >= 0)) return;
  const sum = score.A + score.B;
  if (!Number.isSafeInteger(sum) || sum !== score.total) return;

  if (score.A === score.B) {
    issue(issues, "FINAL_SCORE_NO_MAJORITY", "$.finalScore");
    return;
  }
  const supportedSide = score.A > score.B ? "A" : "B";
  const expectedSupport = supportedSide + "_SUPPORT";
  if (dto.socialOutcome !== expectedSupport) {
    issue(issues, "SOCIAL_OUTCOME_SCORE_MISMATCH", "$.socialOutcome");
  }
  if (dto.mechanicalOutcome === "DRAW") {
    const expectedRecognized = supportedSide + "_WIN";
    if (dto.recognizedOutcome !== expectedRecognized) {
      issue(issues, "DRAW_RECOGNIZED_OUTCOME_MISMATCH", "$.recognizedOutcome");
    }
  }
}

function validateSpectatorProjection(value, options = {}) {
  const issues = [];
  try {
    const dto = readRecord(value, "$", [
      "schemaVersion", "battleId", "projectionVersion", "rulesVersion",
      "phase", "participantNames", "vote",
    ], [
      "dialogue", "mechanicalOutcome", "socialOutcome", "recognizedOutcome",
      "finalScore", "narrative",
    ], issues);
    if (!dto) return { ok: false, state: null, issues };
    if (dto.schemaVersion !== 2) issue(issues, "WRONG_SCHEMA_VERSION", "$.schemaVersion");
    requireString(dto.battleId, "$.battleId", issues, true);
    if (options.expectedBattleId !== undefined && dto.battleId !== options.expectedBattleId) {
      issue(issues, "BATTLE_ID_MISMATCH", "$.battleId");
    }
    requireInteger(dto.projectionVersion, "$.projectionVersion", issues);
    if (dto.rulesVersion !== "tactical_v1") issue(issues, "WRONG_RULES_VERSION", "$.rulesVersion");
    requireEnum(dto.phase, PHASES, "$.phase", issues);
    validateNames(dto.participantNames, "$.participantNames", issues);

    const vote = readRecord(dto.vote, "$.vote", ["status", "eligible"], ["deadlineAt", "myBallot"], issues);
    if (vote) {
      requireEnum(vote.status, VOTE_STATES, "$.vote.status", issues);
      requireBoolean(vote.eligible, "$.vote.eligible", issues);
      if (Object.hasOwn(vote, "deadlineAt")) requireInteger(vote.deadlineAt, "$.vote.deadlineAt", issues);
      if (Object.hasOwn(vote, "myBallot")) requireEnum(vote.myBallot, ["A", "B"], "$.vote.myBallot", issues);
      if (Object.hasOwn(vote, "myBallot") && vote.eligible === true) {
        issue(issues, "ELIGIBLE_WITH_OWN_BALLOT", "$.vote");
      }
      if (vote.status !== "open" && vote.eligible !== false) {
        issue(issues, "INELIGIBLE_STATE_MARKED_ELIGIBLE", "$.vote.eligible");
      }
      if (vote.status === "none" && Object.hasOwn(vote, "deadlineAt")) {
        issue(issues, "DEADLINE_WITHOUT_OPEN_OR_CLOSED_VOTE", "$.vote.deadlineAt");
      }
    }

    if (Object.hasOwn(dto, "dialogue")) validateDialogue(dto.dialogue, "$.dialogue", issues);
    if (Object.hasOwn(dto, "mechanicalOutcome")) requireEnum(dto.mechanicalOutcome, OUTCOMES, "$.mechanicalOutcome", issues);
    if (Object.hasOwn(dto, "socialOutcome")) requireEnum(dto.socialOutcome, ["NONE", "A_SUPPORT", "B_SUPPORT"], "$.socialOutcome", issues);
    if (Object.hasOwn(dto, "recognizedOutcome")) requireEnum(dto.recognizedOutcome, OUTCOMES, "$.recognizedOutcome", issues);
    let normalizedFinalScore = null;
    if (Object.hasOwn(dto, "finalScore")) {
      normalizedFinalScore = validateFinalScore(dto.finalScore, "$.finalScore", issues);
    }
    if (Object.hasOwn(dto, "narrative")) requireString(dto.narrative, "$.narrative", issues);

    let state = null;
    if (vote) {
      const phase = dto.phase;
      if (phase === "waiting") {
        state = "waiting";
        if (vote.status !== "none" || vote.eligible !== false) issue(issues, "INVALID_STATE_COMBINATION", "$");
        absent(vote, "deadlineAt", "$.vote", issues);
        absent(vote, "myBallot", "$.vote", issues);
        for (const key of ["dialogue", "mechanicalOutcome", "socialOutcome", "recognizedOutcome", "finalScore", "narrative"]) absent(dto, key, "$", issues);
      } else if (phase === "expired") {
        state = "expired";
        if (vote.status !== "none" || vote.eligible !== false) issue(issues, "INVALID_STATE_COMBINATION", "$");
        absent(vote, "deadlineAt", "$.vote", issues);
        absent(vote, "myBallot", "$.vote", issues);
        for (const key of ["dialogue", "mechanicalOutcome", "socialOutcome", "recognizedOutcome", "finalScore", "narrative"]) absent(dto, key, "$", issues);
      } else if (phase === "revealed") {
        present(dto, "dialogue", "$", issues);
        present(dto, "mechanicalOutcome", "$", issues);
        for (const key of ["socialOutcome", "recognizedOutcome", "finalScore", "narrative"]) absent(dto, key, "$", issues);
        if (vote.status === "none") {
          state = "revealed-none-wire-equivalent";
          if (vote.eligible !== false) issue(issues, "INVALID_STATE_COMBINATION", "$");
          absent(vote, "deadlineAt", "$.vote", issues);
          // myBallot can be present for an existing 05A voter. The wire shape
          // cannot distinguish no trigger from a missing 05B sidecar.
        } else if (vote.status === "open") {
          state = "vote-open";
        } else if (vote.status === "closed") {
          state = "closed-awaiting-finalization";
          if (vote.eligible !== false) issue(issues, "INVALID_STATE_COMBINATION", "$");
        }
      } else if (phase === "final") {
        present(dto, "dialogue", "$", issues);
        present(dto, "mechanicalOutcome", "$", issues);
        if (vote.status === "none") {
          state = "no-vote-final";
          if (vote.eligible !== false) issue(issues, "INVALID_STATE_COMBINATION", "$");
          present(dto, "socialOutcome", "$", issues);
          present(dto, "recognizedOutcome", "$", issues);
          if (dto.socialOutcome !== "NONE") issue(issues, "INVALID_NO_VOTE_OUTCOME", "$.socialOutcome");
          if (dto.mechanicalOutcome === "DRAW") issue(issues, "DRAW_REQUIRES_VOTE_TRIGGER", "$.mechanicalOutcome");
          if (dto.recognizedOutcome !== dto.mechanicalOutcome) issue(issues, "NO_VOTE_OUTCOME_MISMATCH", "$.recognizedOutcome");
          absent(dto, "finalScore", "$", issues);
          absent(vote, "deadlineAt", "$.vote", issues);
          absent(vote, "myBallot", "$.vote", issues);
        } else if (vote.status === "closed") {
          state = "vote-final";
          if (vote.eligible !== false) issue(issues, "INVALID_STATE_COMBINATION", "$");
          present(dto, "socialOutcome", "$", issues);
          present(dto, "recognizedOutcome", "$", issues);
          present(dto, "finalScore", "$", issues);
          if (!["A_SUPPORT", "B_SUPPORT"].includes(dto.socialOutcome)) issue(issues, "INVALID_VOTE_FINAL_OUTCOME", "$.socialOutcome");
          validateVoteFinalConsistency(dto, normalizedFinalScore, issues);
        } else {
          state = "invalid-final-open";
          issue(issues, "INVALID_STATE_COMBINATION", "$.vote.status");
        }
      }
    }
    return { ok: issues.length === 0, state: issues.length === 0 ? state : null, issues };
  } catch {
    return { ok: false, state: null, issues: [{ code: "UNREADABLE_INPUT", path: "$" }] };
  }
}

function validatePublicBattleList(value, options = {}) {
  const issues = [];
  try {
    const dto = readRecord(value, "$", ["battles"], ["nextCursor"], issues);
    if (!dto) return { ok: false, state: "list", issues };
    if (Object.hasOwn(dto, "nextCursor")) requireString(dto.nextCursor, "$.nextCursor", issues);
    const battles = readArray(dto.battles, "$.battles", issues);
    const expected = options.expectedBattleIds === undefined ? null : new Set(options.expectedBattleIds);
    const seen = new Set();
    if (battles) {
      for (let i = 0; i < battles.length; i++) {
        const path = "$.battles[" + i + "]";
        const item = readRecord(battles[i], path, ["battleId", "phase", "participantNames", "voteStatus"], [], issues);
        if (!item) continue;
        requireString(item.battleId, path + ".battleId", issues, true);
        if (expected && !expected.has(item.battleId)) issue(issues, "BATTLE_ID_NOT_EXPECTED", path + ".battleId");
        if (seen.has(item.battleId)) issue(issues, "DUPLICATE_BATTLE_ID", path + ".battleId");
        seen.add(item.battleId);
        requireEnum(item.phase, PHASES, path + ".phase", issues);
        requireEnum(item.voteStatus, VOTE_STATES, path + ".voteStatus", issues);
        validateNames(item.participantNames, path + ".participantNames", issues);
        const validPair =
          (item.phase === "waiting" && item.voteStatus === "none") ||
          (item.phase === "revealed" && VOTE_STATES.includes(item.voteStatus)) ||
          (item.phase === "final" && ["none", "closed"].includes(item.voteStatus)) ||
          (item.phase === "expired" && item.voteStatus === "none");
        if (!validPair) issue(issues, "INVALID_LIST_STATE_COMBINATION", path);
      }
    }
    return { ok: issues.length === 0, state: "list", issues };
  } catch {
    return { ok: false, state: "list", issues: [{ code: "UNREADABLE_INPUT", path: "$" }] };
  }
}

export { validateSpectatorProjection, validatePublicBattleList };

