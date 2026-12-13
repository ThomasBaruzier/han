import assert from "node:assert/strict";
import { normalizeBank } from "../src/bank.js";
import {
  createPracticeItem, presentPractice, questionForItem, recordAnswer
} from "../src/learning.js";
import {
  createState, examItemSignature, exportState, importState, loadState, saveState
} from "../src/storage.js";

const bank = normalizeBank({
  lex: {
    school: ["학교", "school"],
    library: ["도서관", "library"],
    book: ["책", "book"],
    home: ["집", "home"],
    park: ["공원", "park"]
  },
  rules: {},
  passages: {},
  readings: {},
  groups: [{
    template: "vocabulary",
    category: "places",
    direction: "en-ko",
    items: { aa001: ["school", "library", "book", "home", "park"] }
  }]
});

const start = 1_700_000_000_000;
const state = createState(bank);
assert.equal(state.version, 7);

const item = createPracticeItem(bank, state.learning, "aa001", {
  random: () => 0.5
});
const shown = presentPractice(bank, state.learning, item, { now: start });
state.learning = recordAnswer(bank, shown.learning, shown.item, item.key, {
  now: start + 1000
});

const question = bank.byId.get(item.id);
const frozen = { id: item.id, key: item.key, options: item.options };
frozen.signature = examItemSignature(question, frozen);

state.exam = {
  mode: "syllabus",
  revision: bank.revision,
  scope: state.preferences,
  startedAt: start + 5000,
  completedAt: null,
  index: 0,
  items: [frozen],
  responses: [],
  revealedAt: {}
};

state.lastExam = {
  ...structuredClone(state.exam),
  revision: "han-bank-6-7d534485017bb153",
  startedAt: start + 2000,
  completedAt: start + 4000,
  responses: [{ answer: null, at: start + 3000 }],
  revealedAt: { aa001: start + 4500 }
};

assert.deepEqual(importState(exportState(state), bank), state);

const changedPool = structuredClone(state);
const historical = changedPool.lastExam.items[0];
const index = historical.options.findIndex(option => option !== historical.key);
historical.options[index] = "서점";
historical.signature = examItemSignature(question, historical);

const restored = importState(exportState(changedPool), bank);
assert.deepEqual(restored, changedPool);
assert.deepEqual(questionForItem(bank, historical).options, historical.options);

const unsigned = structuredClone(state);
delete unsigned.exam.items[0].signature;
assert.deepEqual(importState(exportState(unsigned), bank), state);

delete historical.signature;
assert.throws(() => importState(exportState(changedPool), bank), /verified/);

const storageKey = "han:progress:v4";
let stored;
globalThis.localStorage = {
  getItem(key) {
    assert.equal(key, storageKey);
    return stored;
  },
  setItem(key, text) {
    assert.equal(key, storageKey);
    stored = text;
  }
};

for (const keys of [["exam"], ["lastExam"], ["exam", "lastExam"]]) {
  const broken = structuredClone(state);
  const expected = structuredClone(state);

  for (const key of keys) {
    broken[key].items[0].signature = "changed";
    expected[key] = null;
  }

  const text = exportState(broken);
  assert.throws(() => importState(text, bank), error => {
    assert.deepEqual(error.recovery.state, expected);
    assert.equal(error.recovery.omitted.length, keys.length);
    return true;
  });

  stored = text;
  const loaded = loadState(bank);
  assert.deepEqual(loaded.state, createState(bank));
  assert.deepEqual(loaded.recovery.state, expected);
  assert.equal(loaded.originalText, text);
  assert.ok(loaded.warning);
  assert.equal((await saveState(loaded.state)).status, "failed");
  assert.equal(stored, text);

  stored = "another tab";
  const conflict = await saveState(expected, { replace: "recover" });
  assert.equal(conflict.status, "failed");
  assert.equal(stored, "another tab");

  stored = text;
  const { recovery } = loadState(bank);
  const result = await saveState(recovery.state, { replace: "recover" });
  assert.equal(result.status, "saved");
  assert.deepEqual(loadState(bank).state, expected);
}

const broken = structuredClone(state);
broken.exam.items[0].signature = "changed";

for (const invalid of [
  { ...broken, version: 6 },
  { ...broken, preferences: { ...broken.preferences, lessons: [99] } },
  { ...broken, learning: { ...broken.learning, turn: 0 } },
  { ...broken, learning: { ...broken.learning, cues: { unknown: 42 } } }
]) {
  const text = exportState(invalid);
  stored = text;
  assert.throws(() => importState(text, bank), error => !error.recovery);

  const loaded = loadState(bank);
  assert.equal(loaded.recovery, null);
  assert.equal(loaded.originalText, text);
  assert.equal((await saveState(loaded.state)).status, "failed");
  assert.equal(stored, text);
}

console.log("Exam recovery checks passed.");
