import assert from "node:assert/strict";
import source from "../src/data.js";
import { normalizeBank, parseExplanation } from "../src/bank.js";
import {
  advanceExam, answerExam, createExam, examAvailability, examName,
  mistakeReviewIds, recordExamFeedback, scoreExam
} from "../src/exams.js";
import {
  createPracticeItem, createQuestionItem, eventTime, practiceComplete,
  presentPractice, questionForItem, recordAnswer, recordExposure,
  recordPresentation, selectQuestion, shuffle, summarize
} from "../src/learning.js";
import { TOPICS, allScope, defaultScope, scopeIndex } from "../src/scope.js";
import {
  HISTORY_LIMIT, MAX_BYTES, cancelPendingSaves, createState, examItemSignature,
  exportState, importState, loadState, saveState, watchStateChanges
} from "../src/storage.js";
import { auditCourse } from "./audit-course.mjs";

const DAY = 86_400_000;
const START = 1_700_000_000_000;
const MIDTERM = { lessons: [1, 2, 3], vocabulary: [], expansion: false };
const FINAL = { lessons: [4, 5, 6, 7], vocabulary: [], expansion: false };

function random(seed = 1) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

function fresh(bank) {
  return createState(bank).learning;
}

function roundTrip(bank, overrides = {}) {
  const state = { ...createState(bank), ...overrides };
  const text = exportState(state);

  assert.deepEqual(importState(text, bank), state);
  return Buffer.byteLength(text);
}

function present(bank, learning, id, now, options = {}) {
  const item = createPracticeItem(bank, learning, id, {
    scope: options.scope ?? allScope(bank, true),
    random: options.random ?? random(),
    recentChoices: options.recentChoices,
    source: options.source ?? "practice"
  });

  return presentPractice(bank, learning, item, {
    now,
    recentChoices: options.recentChoices
  });
}

function attempt(bank, learning, id, now, options = {}) {
  const scope = options.scope ?? allScope(bank, true);
  const shown = present(bank, learning, id, now, { ...options, scope });
  const answer = Object.hasOwn(options, "answer")
    ? options.answer : shown.item.key;

  return recordAnswer(bank, shown.learning, shown.item, answer, {
    now, scope, category: options.category ?? null
  });
}

function sequence(bank, ids, options = {}) {
  let learning = options.initial ?? fresh(bank);

  for (const entry of ids) {
    const [id, answer] = Array.isArray(entry) ? entry : [entry];
    const now = (options.now ?? START) + learning.turn * 1000;

    learning = attempt(bank, learning, id, now, {
      ...options,
      ...(answer === undefined ? {} : { answer })
    });
  }

  return learning;
}

function fixtureSource() {
  return {
    lex: {
      student: ["학생", "student"],
      school: ["학교", "school"],
      book: ["책", "book"],
      coffee: ["커피", "coffee"],
      home: ["집", "home"],
      milk: ["우유", "milk"]
    },
    rules: {
      foundation: {
        kind: "foundation",
        label: "Recognize written endings",
        template: "custom",
        teach: "Inspect the last syllable."
      },
      application: {
        label: "Apply a written ending",
        template: "custom",
        requires: ["foundation"],
        teach: "Check for a final consonant."
      }
    },
    passages: {},
    groups: [
      {
        template: "vocabulary",
        category: "words",
        direction: "en-ko",
        pool: ["student", "school", "book", "coffee", "home", "milk"],
        items: {
          aa001: "student",
          aa002: "school",
          aa003: "book",
          aa004: "coffee",
          aa005: "home",
          aa006: "milk"
        }
      },
      {
        rule: "foundation",
        category: "forms",
        items: {
          ff001: {
            prompt: "Which word ends with ㄱ?",
            choices: ["책", "학교", "학생", "집"]
          },
          ff002: {
            prompt: "Which word ends with ㅂ?",
            choices: ["집", "학교", "학생", "책"]
          }
        }
      },
      {
        rule: "application",
        category: "grammar",
        items: {
          gg001: {
            prompt: "Choose the topic marker: 학생(   )",
            choices: ["은", "는", "을", "를"]
          },
          gg002: {
            prompt: "Choose the topic marker: 집(   )",
            choices: ["은", "는", "을", "를"]
          },
          gg003: {
            prompt: "Choose the topic marker: 책(   )",
            choices: ["은", "는", "을", "를"]
          }
        }
      },
      {
        template: "custom",
        category: "words",
        kind: "context",
        requires: ["foundation"],
        items: {
          ii001: {
            prompt: "Choose the first example.",
            choices: ["First", "Second", "Third", "Fourth"]
          },
          ii002: {
            prompt: "Choose the second example.",
            choices: ["Second", "First", "Third", "Fourth"]
          }
        }
      }
    ],
    readings: {}
  };
}

function checkSchema() {
  function reject(edit, pattern) {
    const value = fixtureSource();
    edit(value);
    assert.throws(() => normalizeBank(value), pattern);
  }

  reject(value => {
    value.groups[0].items.aa001 = ["missing"];
  }, /unknown lexical/);

  reject(value => {
    value.groups[0].pool = ["student", "school", "book"];
  }, /four distinct/);

  reject(value => {
    value.groups[0].pool = "missing";
  }, /unknown pool/);

  reject(value => {
    value.groups[0].items.aa001 = ["student", "school", "student"];
  }, /duplicate/);

  reject(value => {
    value.groups[1].items.aa001 = value.groups[1].items.ff001;
  }, /duplicate question/);

  reject(value => {
    value.groups[1].items.ff002.example = "vocabulary:student:en-ko";
  }, /different primary targets/);

  reject(value => {
    value.groups[1].items.ff001.extra = true;
  }, /unknown field/);

  reject(value => {
    value.groups[1].items.ff001.choiceGloss = ["Only one"];
  }, /choiceGloss/);

  reject(value => {
    const item = value.groups[1].items.ff001;
    item.choiceLex = ["book", null, null, null];
    item.choiceGloss = ["Book", null, null, null];
  }, /both a lexical entry and a gloss/);

  reject(value => {
    value.groups[1].items.ff001.choiceRefs = {
      unknown: { feedback: { units: ["lex:book"] } }
    };
  }, /unknown option/);

  reject(value => {
    value.groups[1].items.ff001.presentation = { examples: ["unavailable"] };
  }, /unknown exposure example/);

  reject(value => {
    value.groups[1].items.ff001.feedback = { units: ["absent"] };
  }, /unknown or untested exposure/);

  reject(value => {
    value.groups[1].items.ff001.stimulus = {
      type: "clock", hour: 17, minute: 60
    };
  }, /clock time/);

  reject(value => {
    value.groups[1].items.ff001.stimulus = {
      type: "receipt", headings: ["A", "B"], rows: [["one"]]
    };
  }, /column count/);

  reject(value => {
    value.groups[1].items.ff001.stimulus = {
      type: "position", subject: "책", reference: "책", relation: "left"
    };
  }, /distinguishable/);

  reject(value => {
    value.rules.foundation.requires = ["application"];
  }, /cycle/);

  reject(value => {
    value.groups[1].tier = 3;
  }, /teaching route/);

  reject(value => {
    value.groups[0].items.aa001 = {
      data: ["student"], contrasts: ["student"]
    };
  }, /incorrect candidate/);

  reject(value => {
    value.groups[0].items.aa001 = {
      data: ["student"], contrasts: ["school", "school"]
    };
  }, /duplicate/);

  reject(value => {
    value.groups[0].items.aa001 = {
      data: ["student"], contrasts: ["school", "book", "home", "milk"]
    };
  }, /at most three/);

  reject(value => {
    value.groups[1].items.ff001.contrasts = ["우유"];
  }, /incorrect candidate/);

  reject(value => {
    value.groups[2].items.gg001.evidence = "unknown";
  }, /unknown evidence/);

  reject(value => {
    value.rules.application.evidence = ["first"];
  }, /at least two/);

  reject(value => {
    value.rules.application.evidence = ["first", "second"];
    value.groups[2].items.gg001.evidence = "first";
  }, /no examples for evidence/);

  reject(value => {
    value.rules.application.evidence = ["first", "second"];
    value.groups[2].items.gg001.evidence = "first";
    value.groups[2].items.gg002.evidence = "second";
    value.groups[2].items.gg002.tier = 3;
  }, /requires extra material/);

  reject(value => {
    value.readings.학교 = "hakkyo";
  }, /segment/);

  reject(value => {
    value.readings.커피 = {
      reading: "keo pi",
      contexts: { ff001: { text: "Not displayed here." } }
    };
  }, /does not display/);

  reject(value => {
    value.readings.학교 = {
      reading: "hak kkyo",
      contexts: {
        "ff001 ff002": { text: "First note." },
        ff001: { text: "Second note." }
      }
    };
  }, /duplicate context/);

  assert.throws(() => parseExplanation("==bad ++nesting++=="), /nested/);
  assert.throws(() => parseExplanation("++missing"), /not closed/);
  assert.throws(() => parseExplanation("~~~~"), /empty/);

  const [line] = parseExplanation("> ==이 층==++하고++ ==삼 층==에 있어요.");
  assert.ok(line.demonstration);
  assert.deepEqual(line.parts.map(part => part.kind), [
    "inspect", "add", "text", "inspect", "text"
  ]);

  const original = [1, 2, 3, 4];
  assert.deepEqual(shuffle(original, random(8)), shuffle(original, random(8)));
  assert.deepEqual(original, [1, 2, 3, 4]);
  assert.throws(() => shuffle(original, () => 1), /random source/);
}

function checkChoices(bank) {
  const learning = fresh(bank);
  const scope = allScope(bank, true);
  const { activeIds } = scopeIndex(bank, scope);
  const rng = random(41);

  for (const question of bank.questions) {
    const original = [...question.options];

    for (let sample = 0; sample < 4; sample += 1) {
      const options = { scope, activeIds, random: rng };
      const item = sample % 2
        ? createPracticeItem(bank, learning, question.id, options)
        : createQuestionItem(bank, question.id, options);

      assert.equal(item.options.length, 4, question.id);
      assert.equal(new Set(item.options).size, 4, question.id);
      assert.equal(item.key, question.answer, question.id);
      assert.ok(item.options.includes(item.key), question.id);
      assert.ok(item.options.every(option => original.includes(option)), question.id);

      const shown = recordPresentation(bank, learning, item, { now: START });
      const feedback = recordExposure(bank, shown, item, { now: START + 1 });

      assert.equal(feedback.turn, 0);
      assert.equal(feedback.examples[question.exampleId].attempts, 0);
      assert.equal(Object.keys(feedback.targets).length, 0);
      assert.ok(feedback.cues[question.exampleId] >= START);

      for (const option of item.options) {
        const id = question.optionLex[option];
        if (id) {
          assert.ok(feedback.exposures[`lex:${id}`] >= START, question.id);
        }
      }
    }

    assert.deepEqual(question.options, original, question.id);
  }

  assert.deepEqual(learning, fresh(bank));
}

function checkHiddenChoices(bank) {
  const question = bank.byId.get("vf009");
  const past = "conjugation:read:past";
  const without = question.options.filter(option => option !== "읽었어요");
  const hidden = {
    id: question.id, key: question.answer, options: without.slice(0, 4)
  };
  const visible = {
    ...hidden, options: [...hidden.options.slice(0, 3), "읽었어요"]
  };

  const first = attempt(bank, fresh(bank), "vf023", START);
  const options = { now: START + DAY };
  const a = recordPresentation(bank, first, hidden, options);
  const b = recordPresentation(bank, first, visible, options);

  assert.equal(a.cues[past], first.cues[past]);
  assert.ok(b.cues[past] > first.cues[past]);

  const independent = attempt(bank, a, "vf023", START + DAY + 100);
  const cued = attempt(bank, b, "vf023", START + DAY + 100);

  assert.equal(independent.history.at(-1).kind, "review");
  assert.notEqual(cued.history.at(-1).kind, "review");

  const reveal = answer => recordExposure(bank, first, visible, {
    ...options, result: true, answer
  });

  assert.equal(reveal(null).cues[past], first.cues[past]);
  assert.ok(reveal("읽었어요").cues[past] > first.cues[past]);

  const country = bank.byId.get("cp001");
  const feedback = recordExposure(bank, fresh(bank), {
    id: country.id,
    key: country.answer,
    options: country.options.slice(0, 4)
  }, options);

  for (const option of country.options.slice(4)) {
    const unit = `lex:${country.optionLex[option]}`;
    assert.equal(feedback.exposures[unit], undefined, `Hidden ${unit} refreshed.`);
  }

  const sleep = {
    id: "vf044", key: "잤어요", options: ["잤어요", "잤아요", "자었어요", "자다"]
  };
  const off = recordPresentation(bank, fresh(bank), sleep, options);
  const on = recordPresentation(bank, fresh(bank), {
    ...sleep, options: ["잤어요", "자요", "잤아요", "자다"]
  }, options);

  assert.equal(off.exposures["present.a-merge"], undefined);
  assert.equal(off.cues["conjugation:sleep:present"], undefined);
  assert.ok(on.exposures["present.a-merge"]);
  assert.ok(on.cues["conjugation:sleep:present"]);
}

function checkResultExposure(bank) {
  const question = bank.byId.get("gr030");
  const item = {
    id: question.id, key: question.answer, options: [...question.options]
  };

  const prompt = recordPresentation(bank, fresh(bank), item, {
    promptOnly: true, now: START
  });

  for (const id of ["lex:doctor", "identity.vowel", "identity.consonant"]) {
    assert.equal(prompt.exposures[id], undefined, `Collapsed result revealed ${id}.`);
  }

  for (const answer of [null, ...item.options]) {
    const result = recordExposure(bank, prompt, item, {
      now: START + 1000, result: true, answer
    });

    const doctor = answer?.includes("의사") ?? false;
    assert.equal(Boolean(result.exposures["lex:doctor"]), doctor);
    assert.equal(Boolean(result.exposures["identity.vowel"]), doctor);
    assert.ok(result.exposures["identity.consonant"]);
    assert.ok(result.exposures["lex:student"]);
    roundTrip(bank, { learning: result });
  }
}

function checkDistractorWeights() {
  const bank = normalizeBank(fixtureSource());
  const scope = allScope(bank);
  const { activeIds } = scopeIndex(bank, scope);
  const wrong = "학교";
  const base = {
    ...fresh(bank),
    exposures: Object.fromEntries([...bank.units.keys()].map(id => [id, START]))
  };

  const error = { questionId: "aa001", answer: wrong, correct: false, turn: 1 };
  const confused = { ...base, turn: 1, history: [error] };
  const repaired = {
    ...base,
    turn: 5,
    history: [
      error,
      ...[2, 3, 4, 5].map(turn => ({
        questionId: "aa001", answer: "학생", correct: true, turn
      }))
    ]
  };

  function frequency(learning, recentChoices) {
    const rng = random(121);
    const combinations = new Set();
    let count = 0;

    for (let i = 0; i < 1200; i += 1) {
      const item = createPracticeItem(bank, learning, "aa001", {
        scope, activeIds, recentChoices, random: rng
      });

      count += Number(item.options.includes(wrong));
      combinations.add([...item.options].sort().join("\0"));
    }

    assert.ok(combinations.size > 4, "Distractor sampling became predictable.");
    return count;
  }

  const normal = frequency(base);
  const biased = frequency(confused);
  const corrected = frequency(repaired);
  const rotated = frequency(base, new Map([["aa001", [wrong]]]));

  assert.ok(biased > normal + 100, "Recent confusion was not reinforced.");
  assert.ok(biased < 1200, "A past mistake became compulsory.");
  assert.ok(corrected < biased - 80, "Successful answers did not weaken the bias.");
  assert.ok(rotated < normal, "Recent alternatives were not rotated.");

  const recentChoices = new Map();
  const shown = present(bank, fresh(bank), "aa001", START, { recentChoices });

  assert.deepEqual(recentChoices.get("aa001"), shown.item.options);
  assert.notStrictEqual(recentChoices.get("aa001"), shown.item.options);

  const restricted = fixtureSource();
  restricted.groups[0].items.aa005 = { tier: 3, data: ["home"] };
  restricted.groups[0].items.aa006 = { tier: 3, data: ["milk"] };

  const limited = normalizeBank(restricted);
  for (let seed = 0; seed < 20; seed += 1) {
    const item = createQuestionItem(limited, "aa001", {
      scope: allScope(limited), random: random(seed)
    });
    assert.ok(!item.options.includes("집"));
    assert.ok(!item.options.includes("우유"));
  }

  restricted.groups[0].items.aa004 = { tier: 3, data: ["coffee"] };
  const scarce = normalizeBank(restricted);

  for (let seed = 0; seed < 20; seed += 1) {
    const item = createQuestionItem(scarce, "aa001", {
      scope: allScope(scarce), random: random(seed)
    });
    assert.ok(item.options.includes("학교"));
    assert.ok(item.options.includes("책"));
  }

  restricted.groups[0].items.aa001 = {
    data: ["student"], contrasts: ["milk"]
  };
  const required = normalizeBank(restricted);
  const item = createQuestionItem(required, "aa001", { random: random() });
  assert.deepEqual(new Set(item.options), new Set(["학생", "학교", "책", "우유"]));
}

function checkAcquisition() {
  const bank = normalizeBank(fixtureSource());
  const scope = allScope(bank);
  const id = "lex:student:en-ko";
  const first = attempt(bank, fresh(bank), "aa001", START);
  const immediate = attempt(bank, first, "aa001", START + 100);

  assert.equal(first.history.at(-1).kind, "first");
  assert.equal(first.targets[id].step, 1);
  assert.notEqual(immediate.targets[id].phase, "review");

  const learning = sequence(bank, ["aa002", "aa001"], { initial: first });
  const target = learning.targets[id];

  assert.equal(target.phase, "review");
  assert.equal(target.step, 2);
  assert.equal(target.attempts, 2);
  assert.equal(target.delayedAttempts, 0);
  assert.ok(target.dueAt > target.lastAttemptAt);

  const delayed = attempt(bank, learning, "aa001", target.dueAt + 100);
  assert.equal(delayed.history.at(-1).kind, "review");
  assert.equal(delayed.history.at(-1).cued, false);

  const remembered = attempt(
    bank, delayed, "aa001", delayed.targets[id].dueAt + 100
  );

  assert.equal(remembered.targets[id].delayedCorrect, 2);
  assert.ok(remembered.targets[id].longestDelay >= DAY);
  assert.equal(summarize(bank, remembered, { scope }).remembered, 1);

  const failed = attempt(
    bank, remembered, "aa001", eventTime(remembered, START) + 100,
    { scope, answer: null }
  );

  assert.equal(failed.targets[id].phase, "relearning");
  assert.equal(failed.targets[id].step, 0);
  assert.equal(failed.targets[id].stage, 0);
  assert.equal(failed.targets[id].dueAt, null);
  assert.equal(summarize(bank, failed, { scope }).remembered, 0);

  roundTrip(bank, { learning: remembered });
  roundTrip(bank, { learning: failed });
}

function checkTiming() {
  const bank = normalizeBank(fixtureSource());
  const scope = allScope(bank);
  const first = attempt(bank, fresh(bank), "aa001", START);
  const waiting = present(bank, first, "aa001", START + 100);

  const late = recordAnswer(
    bank, waiting.learning, waiting.item, waiting.item.key,
    { scope, now: START + DAY }
  );

  assert.notEqual(late.history.at(-1).kind, "review");

  const shown = present(bank, first, "aa001", START + DAY);
  const resumed = presentPractice(bank, shown.learning, shown.item, {
    now: START + DAY + 10
  });
  const answered = recordAnswer(
    bank, resumed.learning, resumed.item, resumed.item.key,
    { scope, now: START + DAY + 20 }
  );

  assert.equal(resumed.item.presentedAt, shown.item.presentedAt);
  assert.equal(answered.history.at(-1).kind, "review");
  assert.equal(answered.history.at(-1).cued, false);
  assert.strictEqual(
    recordAnswer(bank, answered, resumed.item, resumed.item.key, { scope }),
    answered
  );

  assert.throws(() => recordAnswer(
    bank, shown.learning, shown.item, "not displayed", { scope }
  ), /displayed/);

  assert.throws(() => recordAnswer(
    bank, shown.learning, { ...shown.item, recall: null }, shown.item.key, { scope }
  ), /recall/);

  assert.throws(() => recordAnswer(
    bank, shown.learning, shown.item, shown.item.key,
    { scope, category: TOPICS.forms }
  ), /scope/);

  const earlier = attempt(bank, answered, "aa002", START);

  assert.ok(earlier.history.at(-1).at > answered.history.at(-1).at);
  assert.throws(() => eventTime(earlier, -1), /timestamp/);
  roundTrip(bank, { learning: earlier });
}

function checkInterveningCue(bank, targetId, sourceId, option) {
  const scope = allScope(bank, true);
  const first = attempt(bank, fresh(bank), targetId, START, { scope });
  const question = bank.byId.get(sourceId);
  const options = [...new Set([
    question.answer, ...(option ? [option] : []), ...question.options
  ])].slice(0, 4);
  const item = { id: sourceId, options, key: question.answer };
  const now = START + DAY;

  const before = recordPresentation(bank, first, item, { now });
  const prompted = attempt(bank, before, targetId, now + 10, { scope });

  assert.equal(prompted.history.at(-1).cued, true, sourceId);
  assert.notEqual(prompted.history.at(-1).kind, "review", sourceId);

  const shown = present(bank, first, targetId, now, { scope });
  const intervening = recordPresentation(bank, shown.learning, item, { now });
  const resumed = presentPractice(bank, intervening, shown.item, { now: now + 20 });

  for (const [learning, current] of [
    [intervening, shown.item], [resumed.learning, resumed.item]
  ]) {
    const answered = recordAnswer(bank, learning, current, current.key, {
      scope, now: now + 30
    });

    assert.equal(current.presentedAt, shown.item.presentedAt);
    assert.equal(answered.history.at(-1).cued, true);
    assert.notEqual(answered.history.at(-1).kind, "review");
    roundTrip(bank, { learning: answered });
  }
}

function checkReadiness() {
  const data = fixtureSource();
  data.groups[2].category = "forms";

  const bank = normalizeBank(data);
  const initial = fresh(bank);
  const scope = allScope(bank);

  for (let seed = 1; seed <= 12; seed += 1) {
    const options = {
      scope, category: TOPICS.forms, now: START + 100, random: random(seed)
    };

    const first = selectQuestion(bank, initial, options);
    assert.equal(first.primaryTargetId, "foundation");

    const failed = attempt(bank, initial, first.id, START, { answer: null });
    const next = selectQuestion(bank, failed, options);

    assert.equal(next.primaryTargetId, "foundation");
    assert.notEqual(next.exampleId, first.exampleId);

    const passed = attempt(bank, initial, first.id, START);
    const application = selectQuestion(bank, passed, options);
    assert.equal(application.primaryTargetId, "application");
  }

  const isolated = normalizeBank(fixtureSource());
  const application = selectQuestion(isolated, fresh(isolated), {
    scope: allScope(isolated), category: TOPICS.grammar, now: START
  });

  assert.equal(application.primaryTargetId, "application");
}

function checkTransfer() {
  const bank = normalizeBank(fixtureSource());
  const first = sequence(bank, ["gg001", "aa001"]);
  const repeated = attempt(bank, first, "gg001", START + 2000);
  const varied = attempt(bank, first, "gg002", START + 2000);

  assert.notEqual(repeated.targets.application.phase, "review");
  assert.equal(varied.targets.application.phase, "review");

  let learning = sequence(bank, ["gg003", ["gg001", null], "aa002"], {
    initial: varied
  });

  const options = {
    scope: allScope(bank), category: TOPICS.grammar, now: START + 7000
  };
  const repair = selectQuestion(bank, learning, options);
  assert.equal(repair.id, "gg001");

  learning = sequence(bank, [repair.id, "aa003"], { initial: learning });
  const transfer = selectQuestion(bank, learning, {
    ...options, now: START + 9000
  });

  assert.notEqual(transfer.id, repair.id);
  assert.equal(transfer.primaryTargetId, repair.primaryTargetId);

  learning = attempt(bank, learning, transfer.id, START + 10_000);
  assert.equal(learning.targets.application.phase, "review");

  const delayed = selectQuestion(bank, learning, {
    ...options, now: learning.targets.application.dueAt + DAY
  });

  assert.notEqual(delayed.id, transfer.id);
  roundTrip(bank, { learning });
}

function checkLexicalTransfer() {
  const data = fixtureSource();
  data.groups = [data.groups[0]];
  data.rules = {};
  data.groups[0].items = {
    aa001: "student",
    aa002: {
      data: ["student"],
      example: "meaning:student:alternate",
      prompt: "Which word names someone enrolled in a course?"
    }
  };

  const bank = normalizeBank(data);
  const scope = allScope(bank);
  const learning = sequence(bank, ["aa001"]);

  for (let seed = 1; seed <= 10; seed += 1) {
    const next = selectQuestion(bank, learning, {
      scope, now: START + 1000, random: random(seed)
    });
    assert.equal(next.id, "aa002");
  }

  const acquired = sequence(bank, ["aa002"], { initial: learning });
  const record = acquired.targets["lex:student:en-ko"];

  assert.equal(record.phase, "review");

  const delayed = selectQuestion(bank, acquired, {
    scope, now: record.dueAt + DAY
  });
  assert.equal(delayed.id, "aa001");
}

function checkPacing() {
  const bank = normalizeBank(fixtureSource());

  function interval(initial) {
    const next = sequence(bank, ["aa006", "aa002", "aa006"], {
      initial, now: START + 100_000
    });
    const target = next.targets["lex:milk:en-ko"];
    assert.equal(target.phase, "review");
    return target.dueAt - target.lastAttemptAt;
  }

  const base = sequence(bank, ["aa001", "aa002", "aa001", "aa002"]);
  const filler = sequence(bank, Array(5).fill(["aa001", "aa002"]).flat(), {
    initial: base
  });

  assert.equal(interval(filler), interval(base), "Easy repeats changed the interval.");

  const lapse = attempt(bank, base, "aa001", START + 5000, { answer: null });
  assert.equal(lapse.history.at(-1).kind, "practice");
  assert.ok(interval(lapse) < interval(base));

  const first = attempt(bank, fresh(bank), "aa003", START);
  const id = "lex:book:en-ko";
  const scheduled = first.targets[id].nextTurn;

  assert.ok(scheduled - first.turn >= 2 && scheduled - first.turn <= 6);

  let learning = sequence(bank, Array(10).fill(["ff001", "ff002"]).flat(), {
    initial: first
  });
  assert.equal(learning.targets[id].nextTurn, scheduled);

  const options = { scope: allScope(bank), now: START + 30_000, random: random(7) };
  const coverage = selectQuestion(bank, learning, options);

  assert.ok(!learning.examples[coverage.exampleId]?.attempts);

  learning = attempt(bank, learning, coverage.id, options.now);
  assert.equal(selectQuestion(bank, learning, options).primaryTargetId, id);

  const distant = structuredClone(learning);
  distant.targets[id].nextTurn = learning.turn + 500;
  assert.equal(selectQuestion(bank, distant, options).primaryTargetId, id);
}

function runPractice(bank, initial, options) {
  const {
    scope, category = null, turns, answerFor = question => question.answer,
    now = START, seed = 17
  } = options;

  const rng = random(seed);
  const index = scopeIndex(bank, scope, category);
  const recentChoices = new Map();
  const trace = [];
  const seen = new Set([...index.examples].filter(id => {
    return initial.examples[id]?.attempts;
  }));

  let learning = initial;
  let gap = 0;
  let maximumGap = 0;

  for (let step = 0; step < turns; step += 1) {
    const at = now + step * 1000;
    const question = selectQuestion(bank, learning, {
      scope, category, now: at, random: rng
    });

    assert.ok(question, `Selection stopped at turn ${learning.turn}.`);
    assert.ok(index.activeIds.has(question.id), `Out of scope: ${question.id}.`);

    const record = learning.targets[question.primaryTargetId];
    const example = learning.examples[question.exampleId];

    if (seen.size < index.examples.size) {
      gap += 1;
      maximumGap = Math.max(maximumGap, gap);
      if (!seen.has(question.exampleId)) {
        seen.add(question.exampleId);
        gap = 0;
      }
    }

    learning = attempt(bank, learning, question.id, at, {
      scope, category, random: rng, recentChoices,
      answer: answerFor(question, learning, step)
    });

    trace.push({
      id: question.id,
      introduced: question.primaryTargetId !== null && !record?.attempts,
      acquired: record?.phase !== "review"
        && learning.targets[question.primaryTargetId]?.phase === "review",
      repair: Boolean(example?.failures),
      kind: learning.history.at(-1).kind
    });
  }

  roundTrip(bank, { learning, preferences: scope });
  return { learning, trace, maximumGap, attempted: seen.size };
}

function checkCoverageFairness() {
  for (const integration of [false, true]) {
    const data = fixtureSource();
    const group = integration ? data.groups.at(-1) : data.groups[0];

    if (integration) {
      delete group.requires;
      group.items.ii003 = {
        prompt: "Choose the third example.",
        choices: ["Third", "First", "Second", "Fourth"]
      };
    } else {
      group.items = Object.fromEntries(Object.entries(group.items).slice(0, 3));
    }

    data.groups = [group];
    data.rules = {};

    const bank = normalizeBank(data);
    const [first, second, unseen] = bank.questions;
    let learning = fresh(bank);

    for (let turn = 0; turn < HISTORY_LIMIT * 2; turn += 1) {
      const id = turn % 2 ? first.id : second.id;
      learning = attempt(bank, learning, id, START + turn * 100, {
        answer: null
      });
    }

    const result = runPractice(bank, learning, {
      scope: allScope(bank),
      turns: 8,
      now: START + 100_000,
      answerFor: () => null
    });

    assert.ok(result.learning.examples[unseen.exampleId]?.attempts > 0);
    assert.equal(result.learning.history.length, HISTORY_LIMIT);
    assert.ok(result.learning.history[0].turn > 1);
  }
}

function checkCompletion() {
  const bank = normalizeBank(fixtureSource());
  const scope = allScope(bank);
  const index = scopeIndex(bank, scope);
  let learning = fresh(bank);

  for (let round = 0; round < 2; round += 1) {
    for (const id of index.byTarget.keys()) {
      const target = bank.targets.get(id);
      const questionId = target.questionIds[round] ?? target.questionIds[0];
      learning = attempt(bank, learning, questionId, START + learning.turn * 100);
    }
  }

  const summary = () => summarize(bank, learning, { scope, now: START + 100_000 });

  assert.equal(summary().complete, true);
  assert.equal(practiceComplete(bank, learning, scope), false);
  assert.ok(summary().coverage.attempted < summary().coverage.total);

  learning = sequence(bank, ["gg003", ["ii001", null], "ii002"], {
    initial: learning
  });

  assert.equal(summary().complete, true);
  assert.equal(summary().coverage.unresolved, 1);
  assert.equal(summary().coverage.attempted, summary().coverage.total);
  assert.equal(practiceComplete(bank, learning, scope), false);

  learning = sequence(bank, ["ii001"], { initial: learning });

  assert.equal(summary().coverage.unresolved, 0);
  assert.equal(practiceComplete(bank, learning, scope), true);

  const continued = runPractice(bank, learning, {
    scope, turns: 30, now: START + 100_000
  });
  assert.equal(practiceComplete(bank, continued.learning, scope), true);
}

function checkSequences(bank) {
  const initial = fresh(bank);
  const strong = runPractice(bank, initial, { scope: MIDTERM, turns: 120 });

  const struggling = runPractice(bank, initial, {
    scope: MIDTERM,
    turns: 120,
    answerFor(question, learning) {
      return learning.examples[question.exampleId]?.attempts
        ? null : question.answer;
    }
  });

  const mixed = runPractice(bank, initial, {
    scope: defaultScope(bank),
    turns: 120,
    answerFor(question, learning) {
      const target = bank.targets.get(question.primaryTargetId);
      if (target?.kind === "lexical") {
        return question.answer;
      }
      return learning.examples[question.exampleId]?.failures
        ? question.answer : null;
    }
  });

  for (const [label, result] of [
    ["Midterm, correct", strong],
    ["Midterm, difficult confirmations", struggling],
    ["Final, mixed performance", mixed]
  ]) {
    const acquired = result.trace.filter(entry => entry.acquired).length;
    const repairs = result.trace.filter(entry => entry.repair).length;

    console.log(
      `${label}: ${result.attempted} examples, ${acquired} acquisitions, `
        + `${repairs} repairs, maximum coverage gap ${result.maximumGap}.`
    );

    assert.ok(result.maximumGap <= 8, `${label}: coverage stalled.`);
  }

  const opening = strong.trace.slice(0, 36).map(entry => bank.byId.get(entry.id));
  const lexical = opening.filter(question => {
    return bank.targets.get(question.primaryTargetId)?.kind === "lexical";
  });

  assert.ok(new Set(lexical.map(question => question.category)).size >= 3);
  assert.ok(opening.some(question => question.exerciseKind === "conjugation"));
  assert.ok(opening.some(question => {
    return bank.targets.get(question.primaryTargetId)?.kind === "grammar";
  }));

  const introduced = strong.trace.filter(entry => entry.introduced).length;
  const acquired = strong.trace.filter(entry => entry.acquired).length;

  assert.ok(acquired * 2 >= introduced, "Too many unfinished introductions.");
  assert.ok(struggling.trace.some(entry => entry.repair));
  assert.ok(mixed.trace.some(entry => entry.repair));

  const returned = runPractice(bank, strong.learning, {
    scope: MIDTERM, turns: 12, now: strong.learning.history.at(-1).at + 3 * DAY
  });
  assert.ok(returned.trace.some(entry => entry.kind === "review"));

  const long = runPractice(bank, initial, {
    scope: FINAL,
    turns: HISTORY_LIMIT * 2,
    answerFor: (question, learning, index) => {
      return index % 3 === 0 ? question.answer : null;
    }
  });

  assert.equal(long.learning.history.length, HISTORY_LIMIT);
  assert.ok(long.maximumGap <= 8, "Long-session coverage stalled.");

  const filtered = runPractice(bank, initial, {
    scope: FINAL, category: TOPICS.time, turns: 48
  });

  assert.ok(filtered.trace.every(entry => {
    return bank.byId.get(entry.id).category === TOPICS.time;
  }));
}

function checkSharedProgress(bank) {
  const expanded = allScope(bank, true);
  const handout = { lessons: [], vocabulary: [7], expansion: false };
  const learning = sequence(bank, ["ev049", "cp001", "ev049"], {
    scope: expanded
  });

  assert.equal(learning.targets["lex:hat:ko-en"].phase, "review");
  assert.equal(summarize(bank, learning, { scope: MIDTERM }).acquired, 0);
  assert.equal(summarize(bank, learning, { scope: FINAL }).acquired, 1);
  assert.equal(summarize(bank, learning, { scope: handout }).acquired, 1);
  assert.equal(summarize(bank, learning, { scope: handout }).grammar.total, 0);

  for (const scope of [MIDTERM, FINAL, handout, expanded]) {
    const summary = summarize(bank, learning, { scope });
    const sum = key => summary.categories.reduce((n, item) => n + item[key], 0);

    for (const key of ["total", "questions", "introduced", "acquired", "due"]) {
      assert.equal(sum(key), summary[key], `Topic totals disagree for ${key}.`);
    }

    assert.equal(summary.total, summary.lexical.total + summary.grammar.total);
    roundTrip(bank, { learning, preferences: scope });
  }

  const direction = sequence(bank, ["gr033"]);
  const earlier = { lessons: [], vocabulary: [3], expansion: false };
  const summary = summarize(bank, direction, { scope: earlier });
  const status = examAvailability(bank, direction, { scope: earlier });

  assert.equal(summary.lexical.introduced, 1);
  assert.equal(status.practised.introduced, summary.introduced);
  assert.equal(summary.acquired, 0);
  assert.equal(summary.coverage.attempted, 0);
  assert.equal(status.practised.ready, 0);
}

function checkExpansion() {
  const original = fixtureSource();
  delete original.groups[2].items.gg002;
  delete original.groups[2].items.gg003;

  const before = normalizeBank(original);
  const scope = allScope(before);
  const learning = sequence(before, ["gg001", "aa001", "gg001"]);

  assert.equal(learning.targets.application.phase, "review");

  const saved = exportState({
    ...createState(before), preferences: scope, learning
  });
  const after = normalizeBank(fixtureSource());
  const restored = importState(saved, after);

  assert.notEqual(before.revision, after.revision);
  assert.deepEqual(restored.learning, learning);

  const old = summarize(before, learning, { scope });
  const expanded = summarize(after, restored.learning, { scope });

  assert.equal(expanded.acquired, old.acquired);
  assert.equal(expanded.total, old.total);
  assert.equal(expanded.coverage.total, old.coverage.total + 2);
  assert.equal(expanded.coverage.attempted, old.coverage.attempted);

  const varied = runPractice(after, restored.learning, {
    scope, category: TOPICS.grammar, turns: 10, now: START + 5000
  });

  assert.ok(varied.trace.some(entry => entry.id === "gg002"));
  assert.ok(varied.trace.some(entry => entry.id === "gg003"));

  const addition = fixtureSource();
  addition.lex.teacher = ["선생님", "teacher"];
  addition.groups[0].items.aa007 = "teacher";

  const larger = normalizeBank(addition);
  const migrated = importState(saved, larger);
  const summary = summarize(larger, migrated.learning, { scope });

  assert.equal(summary.total, old.total + 1);
  assert.equal(summary.acquired, old.acquired);
  assert.ok(!migrated.learning.targets["lex:teacher:en-ko"]);
}

function completeExam(bank, learning, initial, answerFor, now = START) {
  let exam = initial;
  const frozen = structuredClone(exam.items);
  const scope = structuredClone(exam.scope);
  const turn = learning.turn;
  const targets = structuredClone(learning.targets);

  while (exam.completedAt === null) {
    const index = exam.index;
    const item = exam.items[index];
    now += 1000;

    learning = recordPresentation(bank, learning, item, { now });
    assert.strictEqual(advanceExam(exam, now), exam);

    const result = answerExam(
      bank, learning, exam, index, answerFor(item, index), { now }
    );

    learning = result.learning;
    exam = result.exam;

    assert.equal(exam.responses.length, index + 1);
    assert.strictEqual(answerExam(bank, learning, exam, index, null).exam, exam);

    if (index === 0) {
      roundTrip(bank, { learning, exam });
    }

    exam = advanceExam(exam, now);
  }

  assert.deepEqual(exam.items, frozen);
  assert.deepEqual(exam.scope, scope);
  assert.equal(learning.turn, turn);
  assert.deepEqual(learning.targets, targets);
  assert.strictEqual(advanceExam(exam, now), exam);

  roundTrip(bank, { learning, lastExam: exam });
  return { learning, exam };
}

function checkExams(bank) {
  const initial = fresh(bank);

  for (const mode of ["practised", "fresh"]) {
    assert.throws(() => createExam(bank, initial, { mode }), /not available/);
  }

  const scope = allScope(bank, true);
  const draft = createExam(bank, initial, { scope, now: START, random: random(17) });

  assert.throws(() => scoreExam(draft), /completed/);
  assert.throws(() => recordExamFeedback(
    bank, initial, draft, draft.items[0].id
  ), /Finish/);
  assert.throws(() => answerExam(bank, initial, draft, 0, "invalid"), /displayed/);

  const completed = completeExam(bank, initial, draft, (item, index) => {
    if (index % 3 === 0) {
      return item.key;
    }
    return index % 3 === 1 ? null : item.options.find(option => option !== item.key);
  });

  const score = scoreExam(completed.exam);
  assert.equal(score.total, 30);
  assert.equal(score.correct, 10);
  assert.equal(score.unknown, 10);
  assert.equal(score.incorrect, 10);
  assert.equal(score.missed.length, 20);

  const mistakes = mistakeReviewIds(bank, completed.exam);
  assert.deepEqual(mistakes, score.missed.map(item => item.id));

  const ids = ["tc601", "tc603", "tc604", "cp001", "mf101"];
  const repeated = {
    ...completed.exam,
    items: ids.map(id => createQuestionItem(bank, id)),
    responses: ids.map(() => ({ answer: null, at: START }))
  };
  assert.deepEqual(mistakeReviewIds(bank, repeated), ids);

  const missed = score.missed.find(item => {
    return bank.byId.get(item.id).primaryTargetId !== null;
  });
  assert.ok(missed);

  const feedback = recordExamFeedback(
    bank, completed.learning, completed.exam, missed.id, { now: START + DAY }
  );

  const targetId = bank.byId.get(missed.id).primaryTargetId;
  assert.equal(feedback.learning.targets[targetId].attempts, 0);
  assert.equal(feedback.learning.turn, 0);
  assert.ok(feedback.exam.revealedAt[missed.id] >= feedback.exam.completedAt);

  const practiced = attempt(
    bank, feedback.learning, missed.id, START + 2 * DAY,
    { source: "mistakes", scope }
  );

  assert.equal(practiced.history.at(-1).kind, "first");
  assert.equal(practiced.history.at(-1).source, "mistakes");
  assert.equal(practiced.targets[targetId].delayedAttempts, 0);

  roundTrip(bank, { learning: practiced, lastExam: feedback.exam });
  roundTrip(bank, { preferences: MIDTERM, exam: draft });

  const perfect = completeExam(bank, initial, draft, item => item.key);
  assert.equal(scoreExam(perfect.exam).correct, 30);
  assert.deepEqual(mistakeReviewIds(bank, perfect.exam), []);
}

function checkExamEligibility(bank) {
  const scope = MIDTERM;
  const index = scopeIndex(bank, scope);
  const units = new Set();
  const chosen = [];

  for (const question of index.questions) {
    if (question.exerciseKind !== "vocabulary" || question.stimulus) {
      continue;
    }

    const unit = bank.targets.get(question.primaryTargetId).unitId;
    if (!units.has(unit)) {
      units.add(unit);
      chosen.push(question.id);
    }
    if (chosen.length === 30) {
      break;
    }
  }

  assert.equal(chosen.length, 30);
  assert.ok(chosen.includes("cp001"));

  let learning = sequence(bank, chosen, { scope });
  const available = examAvailability(bank, learning, { scope });

  assert.equal(available.practised.available, true);
  assert.equal(available.practised.ready, 30);
  assert.equal(available.fresh.available, false);

  const practised = createExam(bank, learning, {
    mode: "practised", scope, now: START + DAY, random: random()
  });

  assert.ok(practised.items.every(item => {
    return learning.examples[bank.byId.get(item.id).exampleId]?.attempts > 0;
  }));

  learning = attempt(bank, learning, "cp001", START + 40_000, { scope });

  const status = examAvailability(bank, learning, { scope }).fresh;
  assert.equal(status.available, true);
  assert.ok(status.unseen >= 1);

  const exam = createExam(bank, learning, {
    mode: "fresh", scope, now: START + 50_000, random: random(94)
  });

  assert.equal(exam.items.length, status.count);
  assert.ok(exam.items.some(item => item.id === "mf101"));

  const unseen = exam.items.filter(item => {
    const id = bank.byId.get(item.id).exampleId;
    return !learning.examples[id]?.shown && learning.cues[id] === undefined;
  });

  assert.equal(exam.unseen, unseen.length);
  assert.equal(exam.unseen, status.unseen);
  assert.equal(examName(exam.mode, exam.unseen), "Fresh-example exam");

  for (const item of exam.items) {
    const target = bank.byId.get(item.id).primaryTargetId;
    assert.equal(learning.targets[target].phase, "review");
  }

  roundTrip(bank, { preferences: scope, learning, exam });

  const finished = completeExam(bank, learning, exam, () => null, START + DAY);
  const review = createExam(bank, finished.learning, {
    mode: "fresh", scope, now: START + 2 * DAY, random: random(95)
  });

  assert.equal(review.unseen, 0);
  assert.equal(examName(review.mode, review.unseen), "Varied review exam");
  roundTrip(bank, { learning: finished.learning, exam: review });
}

function checkSmallExams() {
  const data = fixtureSource();
  data.groups = [data.groups[0]];
  data.rules = {};

  const bank = normalizeBank(data);
  const scope = allScope(bank);
  const first = createExam(bank, fresh(bank), { scope, now: START });

  assert.equal(first.items.length, 6);

  const learning = sequence(bank, bank.questions.map(question => question.id));
  const status = examAvailability(bank, learning, { scope });

  assert.equal(status.practised.required, 6);
  assert.equal(status.practised.available, true);

  const exam = createExam(bank, learning, {
    mode: "practised", scope, random: random(37)
  });

  assert.equal(exam.items.length, 6);
  roundTrip(bank, { learning, exam });
}

function checkExamEdits() {
  const previous = fixtureSource();
  previous.groups[0].items.aa001 = {
    data: ["student"], pool: ["school", "book", "coffee"]
  };
  previous.passages.reading = "저는 학생이에요.";
  previous.groups[3].items.ii001.passage = "reading";
  previous.groups[3].items.ii002.stimulus = {
    type: "clock", hour: 8, minute: 30
  };

  const before = normalizeBank(previous);
  const scope = allScope(before);
  const learning = attempt(before, fresh(before), "aa001", START, {
    scope, answer: "학교"
  });

  const exam = createExam(before, learning, {
    scope, now: START + 1000, random: random(18)
  });
  const item = exam.items.find(entry => entry.id === "aa001");

  assert.ok(item.options.includes("학교"));

  const snapshot = { ...createState(before), learning, exam };
  const saved = exportState(snapshot);

  const changed = structuredClone(previous);
  changed.groups[0].items.aa001 = {
    data: ["student"], pool: ["home", "book", "coffee"],
    note: "An improved explanation."
  };

  const after = normalizeBank(changed);
  const restored = importState(saved, after);

  assert.ok(!after.byId.get("aa001").options.includes("학교"));
  assert.equal(restored.learning.history[0].answer, "학교");
  assert.equal(restored.learning.history[0].correct, false);
  assert.deepEqual(restored.exam.items, exam.items);
  assert.deepEqual(questionForItem(after, item).options, item.options);

  const result = completeExam(
    after, restored.learning, restored.exam,
    frozen => frozen.id === "aa001" ? "학교" : frozen.key,
    START + 2000
  );

  assert.equal(scoreExam(result.exam).incorrect, 1);

  const feedback = recordExamFeedback(
    after, result.learning, result.exam, "aa001", { now: START + DAY }
  );
  roundTrip(after, { learning: feedback.learning, lastExam: feedback.exam });

  const renamed = structuredClone(changed);
  renamed.lex.student[0] = "대학생";
  const latest = normalizeBank(renamed);
  const historical = importState(saved, latest);

  assert.equal(historical.learning.history[0].correct, false);
  assert.equal(questionForItem(latest, item).answer, "학생");
  assert.equal(questionForItem(latest, item).explanation, "");

  for (const edit of [
    value => {
      value.groups[0].items.aa001.prompt = "Choose a different word.";
    },
    value => {
      value.passages.reading = "저는 선생님이에요.";
    },
    value => {
      value.groups[3].items.ii002.stimulus.minute = 45;
    }
  ]) {
    const edited = structuredClone(previous);
    edit(edited);

    const bank = normalizeBank(edited);

    assert.throws(() => importState(saved, bank), error => {
      assert.match(error.message, /changed/);
      assert.deepEqual(error.recovery.state.learning, learning);
      assert.equal(error.recovery.state.exam, null);
      return true;
    });

    const practiceOnly = exportState({ ...snapshot, exam: null });
    assert.deepEqual(importState(practiceOnly, bank).learning, learning);
  }

  const unsigned = structuredClone(snapshot);
  for (const frozen of unsigned.exam.items) {
    delete frozen.signature;
  }

  const upgraded = importState(exportState(unsigned), before);
  assert.deepEqual(upgraded.exam, exam);
  assert.throws(() => importState(exportState(unsigned), after), /verified/);

  const tampered = structuredClone(snapshot);
  const altered = tampered.exam.items.find(entry => entry.id === "aa001");
  altered.options[altered.options.indexOf("학교")] = "집";

  assert.throws(() => importState(exportState(tampered), after), /changed/);

  for (const frozen of exam.items) {
    const question = before.byId.get(frozen.id);
    assert.equal(frozen.signature, examItemSignature(question, frozen));
  }
}

function checkExistingProgress(bank) {
  const scope = allScope(bank, true);
  const ids = [
    "cp001", "gr009", "mc306", "ca604", "sc602", "eu710",
    "cp001", "gr012", "mc306", "ta604", "sc603", "eu711",
    "rc701", "qc501", "tc603", "tc602", "rr701", "rd001"
  ];

  const learning = sequence(bank, ids, { scope });
  const state = { ...createState(bank), preferences: scope, learning };

  assert.equal(state.version, 7);
  assert.equal(learning.turn, ids.length);

  for (const [id, example, target] of [
    ["cp001", "vocabulary:korea:en-ko", "lex:korea:en-ko"],
    ["gr009", "completion:object.consonant:book", "object.consonant"],
    ["mc306", "meaning:come:here", "lex:come:ko-en"],
    ["ca604", "custom:ca604:ca604", "time.at"],
    ["sc602", "custom:sc602:sc602", "time.question"],
    ["eu710", "conjugation:hurt:past", "past.eu"],
    ["rc701", "custom:rc701:rc701", "price.total"],
    ["qc501", "count:apple:item:4", "quantity.counter"]
  ]) {
    const question = bank.byId.get(id);
    assert.equal(question.exampleId, example, id);
    assert.equal(question.primaryTargetId, target, id);
    assert.ok(learning.examples[example].attempts, id);
    assert.ok(learning.targets[target].attempts, id);
  }

  const historical = structuredClone(state);
  const response = historical.learning.history.find(entry => {
    return entry.questionId === "mc306";
  });
  response.answer = "와요";

  const receipt = historical.learning.history.find(entry => {
    return entry.questionId === "rc701";
  });
  receipt.answer = "8,000 won";

  const restored = importState(exportState(historical), bank);
  assert.deepEqual(restored.learning, historical.learning);
  assert.equal(restored.learning.history.find(entry => {
    return entry.questionId === "mc306";
  }).correct, true);

  assert.ok(!Object.hasOwn(restored, "contentManifest"));
  assert.ok(!Object.hasOwn(restored, "contentRevision"));
  roundTrip(bank, restored);
}

function checkInvalidSnapshots(bank) {
  const state = createState(bank);
  state.learning = attempt(bank, state.learning, "cp001", START);
  state.exam = createExam(bank, state.learning, {
    scope: MIDTERM, now: START + 500, random: random(6)
  });

  function reject(edit, pattern) {
    const invalid = structuredClone(state);
    edit(invalid);
    assert.throws(() => importState(JSON.stringify(invalid), bank), pattern);
  }

  const exampleId = bank.byId.get("cp001").exampleId;

  reject(value => {
    value.version = 0;
  }, /version/);

  reject(value => {
    value.preferences.lessons = [999999];
  }, /lesson/);

  reject(value => {
    value.learning.turn = -1;
  }, /incomplete|invalid/);

  reject(value => {
    value.learning.history = [];
  }, /incomplete/);

  reject(value => {
    value.learning.history[0].correct = false;
  }, /Recent answers/);

  reject(value => {
    value.learning.history[0].answer = null;
  }, /evidence/);

  reject(value => {
    value.learning.examples[exampleId].attempts = 2;
  }, /counts/);

  reject(value => {
    value.learning.cues["example:missing"] = START;
  }, /invalid entry/);

  reject(value => {
    value.learning.exposures["lex:missing"] = START;
  }, /invalid entry/);

  reject(value => {
    value.learning.targets["lex:korea:en-ko"].stage = 8;
  }, /counts/);

  reject(value => {
    value.learning.targets["lex:korea:en-ko"].successfulExamples = [
      "vocabulary:japan:en-ko"
    ];
  }, /successful examples/);

  reject(value => {
    value.exam.items[0].key = "invalid";
  }, /choices/);

  reject(value => {
    value.exam.items[1] = value.exam.items[0];
  }, /repeated/);

  reject(value => {
    value.exam.items[0].options[1] = value.exam.items[0].options[0];
  }, /choices/);

  reject(value => {
    value.exam.items[0].signature = "changed";
  }, /changed/);

  reject(value => {
    value.exam.index = 10;
  }, /position/);

  reject(value => {
    value.exam.revealedAt[value.exam.items[0].id] = START;
  }, /unfinished/);

  reject(value => {
    value.exam.responses = [{ answer: "invalid", at: START + 1000 }];
  }, /response/);

  assert.throws(() => importState("{", bank), /valid JSON/);
  assert.throws(() => importState("null", bank), /snapshot/);

  const oversized = "가".repeat(Math.floor(MAX_BYTES / 3) + 1);
  assert.throws(() => importState(oversized, bank), /too large/);
  assert.throws(() => exportState({ text: oversized }), /too large/);
}

function checkPopulatedSave(bank) {
  const scope = allScope(bank, true);
  const rng = random(791);
  let learning = fresh(bank);

  for (let round = 0; round < 2; round += 1) {
    for (const question of bank.questions) {
      const now = START + learning.turn * 100;
      learning = attempt(bank, learning, question.id, now, {
        scope, random: rng
      });
    }
  }

  const index = scopeIndex(bank, scope);
  const summary = summarize(bank, learning, { scope, now: START + DAY });

  assert.equal(summary.coverage.attempted, index.examples.size);
  assert.equal(summary.coverage.unresolved, 0);
  assert.equal(summary.introduced, index.units.size);
  assert.equal(Object.keys(learning.targets).length, index.byTarget.size);
  assert.equal(learning.history.length, HISTORY_LIMIT);

  const previous = createExam(bank, learning, {
    scope, mode: "practised", now: START + DAY, random: rng
  });

  const completed = completeExam(
    bank, learning, previous, () => null, START + DAY
  );

  let lastExam = completed.exam;
  learning = completed.learning;

  for (const item of lastExam.items) {
    const result = recordExamFeedback(bank, learning, lastExam, item.id, {
      now: START + DAY + 60_000
    });
    learning = result.learning;
    lastExam = result.exam;
  }

  const exam = createExam(bank, learning, {
    scope, now: START + 2 * DAY, random: rng
  });

  const bytes = roundTrip(bank, { preferences: scope, learning, exam, lastExam });

  assert.ok(bytes < MAX_BYTES);
  console.log(`Populated snapshot: ${bytes} of ${MAX_BYTES} bytes.`);
}

function gate() {
  const waiting = Promise.withResolvers();
  const entered = Promise.withResolvers();

  return {
    wait: waiting.promise,
    entered: entered.promise,
    release: waiting.resolve,
    enter: entered.resolve
  };
}

async function withGlobals(values, action) {
  const originals = new Map();

  try {
    for (const [name, value] of Object.entries(values)) {
      originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, {
        configurable: true, writable: true, value
      });
    }

    await action();
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        delete globalThis[name];
      }
    }
  }
}

async function checkSaving(bank) {
  const memory = new Map();
  const writes = [];
  const events = new EventTarget();
  const key = "han:progress:v4";
  let hold = null;
  let failWrites = false;

  const storage = {
    getItem(name) {
      return memory.get(name) ?? null;
    },
    setItem(name, value) {
      if (failWrites) {
        throw new Error("Storage quota exceeded.");
      }
      memory.set(name, value);
      writes.push(value);
    }
  };

  const locks = {
    async request(name, callback) {
      assert.equal(name, key);
      const pending = hold;
      hold = null;

      if (pending) {
        pending.enter();
        await pending.wait;
      }
      return callback();
    }
  };

  await withGlobals({
    localStorage: storage, navigator: { locks }, window: events
  }, async () => {
    const state = loadState(bank).state;
    const changed = { ...state, preferences: allScope(bank, true) };

    const first = saveState(state);
    const second = saveState(changed);

    assert.equal((await first).status, "saved");
    assert.equal((await second).status, "saved");
    assert.deepEqual(writes, [exportState(state), exportState(changed)]);

    const loaded = loadState(bank);
    assert.equal(loaded.warning, null);
    assert.deepEqual(loaded.state, changed);
    assert.equal(writes.length, 2, "Loading unexpectedly wrote progress.");

    const cancellation = gate();
    hold = cancellation;
    const cancelled = saveState(state);
    await cancellation.entered;
    cancelPendingSaves();
    cancellation.release();

    assert.equal((await cancelled).status, "cancelled");
    assert.equal(memory.get(key), exportState(changed));

    const replacement = gate();
    hold = replacement;
    const obsolete = saveState(state);
    await replacement.entered;

    const queued = saveState(changed);
    const replacing = saveState(state, { replace: true });
    replacement.release();

    assert.equal((await obsolete).status, "cancelled");
    assert.equal((await queued).status, "cancelled");
    assert.equal((await replacing).status, "saved");
    assert.equal(memory.get(key), exportState(state));

    const conflict = gate();
    hold = conflict;
    const conflicting = saveState(changed);
    await conflict.entered;
    memory.set(key, "external change");
    conflict.release();

    assert.equal((await conflicting).status, "failed");
    assert.equal(memory.get(key), "external change");
    assert.equal((await saveState(state, { replace: true })).status, "saved");

    const warnings = [];
    const unwatch = watchStateChanges(message => warnings.push(message));

    try {
      memory.set(key, exportState(changed));

      const event = new Event("storage");
      Object.defineProperties(event, {
        storageArea: { value: storage },
        key: { value: key }
      });

      events.dispatchEvent(event);
      assert.equal(warnings.length, 1);
      assert.equal((await saveState(state)).status, "failed");
      assert.equal(memory.get(key), exportState(changed));
    } finally {
      unwatch();
    }

    const invalid = structuredClone(state);
    invalid.learning.turn = -1;
    const original = JSON.stringify(invalid);

    memory.set(key, original);
    const rejected = loadState(bank);

    assert.equal(rejected.originalText, original);
    assert.ok(rejected.warning);
    assert.equal((await saveState(rejected.state)).status, "failed");
    assert.equal(memory.get(key), original);
    assert.equal((await saveState(state, { replace: true })).status, "saved");

    failWrites = true;
    assert.equal((await saveState(changed)).status, "failed");
    assert.equal(memory.get(key), exportState(state));

    failWrites = false;
    assert.equal((await saveState(changed)).status, "failed");
    assert.equal((await saveState(changed, { replace: true })).status, "saved");

    await withGlobals({ navigator: {} }, async () => {
      const restored = loadState(bank);
      assert.equal(restored.warning, null);
      assert.deepEqual(restored.state, changed);

      assert.equal((await saveState(state)).status, "saved");
      assert.equal(memory.get(key), exportState(state));
    });

    await withGlobals({
      localStorage: {
        getItem() {
          throw new Error("Storage unavailable.");
        }
      }
    }, async () => {
      const unavailable = loadState(bank);
      assert.ok(unavailable.warning);
      assert.equal(unavailable.originalText, null);
      assert.equal((await saveState(unavailable.state)).status, "failed");
    });
  });
}

function reportBank(bank) {
  const { audit } = bank;

  console.log(`Revision: ${bank.revision}`);
  console.log(
    `Questions: ${audit.questions} total, ${audit.core} core, ${audit.extra} extra.`
  );
  console.log(
    `Targets: ${audit.lexicalTargets} lexical, ${audit.ruleTargets} rule-based.`
  );
  console.log(
    `Examples: ${bank.examples.size}. Extended pools: ${audit.pooledQuestions}.`
  );

  for (const [kind, count] of Object.entries(audit.kinds)) {
    console.log(`  ${kind}: ${count}`);
  }

  for (const rule of audit.thinRules) {
    console.warn(
      `Review ${rule.targetId}: ${rule.coreExamples} core / `
        + `${rule.examples} total examples.`
    );
  }
}

async function main() {
  const args = process.argv.slice(2);

  assert.ok(
    args.length === 0 || (args.length === 1 && args[0] === "--manifest"),
    "Usage: node tools/audit-bank.mjs [--manifest]"
  );

  const bank = normalizeBank(source);

  if (args[0] === "--manifest") {
    console.log(JSON.stringify({
      revision: bank.revision,
      manifest: bank.manifest
    }, null, 2));
    return;
  }

  reportBank(bank);
  auditCourse(bank, source, random);

  checkSchema();
  checkChoices(bank);
  checkHiddenChoices(bank);
  checkResultExposure(bank);
  checkDistractorWeights();
  checkAcquisition();
  checkTiming();
  checkInterveningCue(bank, "vf002", "ac007", "마셔요");
  checkInterveningCue(bank, "vf024", "rd007");
  checkInterveningCue(bank, "vf023", "vf009", "읽었어요");
  checkReadiness();
  checkTransfer();
  checkLexicalTransfer();
  checkPacing();
  checkCoverageFairness();
  checkCompletion();
  checkSequences(bank);
  checkSharedProgress(bank);
  checkExpansion();
  checkExams(bank);
  checkExamEligibility(bank);
  checkSmallExams();
  checkExamEdits();
  checkExistingProgress(bank);
  checkInvalidSnapshots(bank);
  checkPopulatedSave(bank);

  await checkSaving(bank);

  console.log("Bank, curriculum, practice, exam and persistence checks passed.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
