import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const webSource = fs.readFileSync("AsyncScene/Web/conflict/conflict-core.js", "utf8");
const docsSource = fs.readFileSync("docs/conflict/conflict-core.js", "utf8");

function loadNotifyCopViolation(source, UI) {
  const startMarker = "  function notifyCopViolation(opponentId, penalty){";
  const endMarker = "\n  }\n\n  // Toxic instant hit:";
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, "notifyCopViolation source is present");
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, "notifyCopViolation ends at the expected boundary");
  const functionSource = source.slice(start, end + "\n  }".length);
  const Game = {
    UI,
    NPC: {
      normalizeCopLine(line) {
        return line.startsWith("Вы попытались") ? "PRIVATE_MARKER" : "PUBLIC_NOTICE";
      },
    },
  };
  return vm.runInNewContext(`(${functionSource.trim()})`, {
    Game,
    getName: () => "Fixture Cop",
  });
}

test("docs and web conflict-core mirrors stay byte-identical", () => {
  assert.equal(webSource, docsSource);
});

test("missing private transport drops only the synthetic private line and keeps the public notice", () => {
  const calls = [];
  const UI = {
    pushChat(message) {
      calls.push({route: "public", message});
    },
  };

  loadNotifyCopViolation(webSource, UI)("opponent-1", 5);

  assert.deepEqual(calls.map(call => call.route), ["public"]);
  assert.equal(calls[0].message.text, "PUBLIC_NOTICE");
  assert.equal(calls.some(call => call.message.text === "PRIVATE_MARKER"), false);
});

test("available private transport receives the marker while public chat receives only its notice", () => {
  const calls = [];
  const UI = {
    pushDM(message) {
      calls.push({route: "private", message});
    },
    pushChat(message) {
      calls.push({route: "public", message});
    },
  };

  loadNotifyCopViolation(webSource, UI)("opponent-1", 5);

  assert.deepEqual(calls.map(call => call.route), ["private", "public"]);
  assert.equal(calls[0].message.text, "PRIVATE_MARKER");
  assert.equal(calls[0].message.fromId, "opponent-1");
  assert.equal(calls[1].message.text, "PUBLIC_NOTICE");
  assert.equal(calls.some(call => call.route === "public" && call.message.text === "PRIVATE_MARKER"), false);
});
