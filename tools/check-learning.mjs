import assert from "node:assert/strict";
import { normalizeBank } from "../src/bank.js";
import source from "../src/data.js";
import { createExam, examAvailability } from "../src/exams.js";
import {
  createPracticeItem, createQuestionItem, practiceComplete, presentPractice,
  recordAnswer, recordExposure, recordPresentation, selectQuestion, targetAcquired
} from "../src/learning.js";
import { TOPICS, allScope, defaultScope, scopeIndex } from "../src/scope.js";
import { createState, exportState, importState } from "../src/storage.js";

const bank = normalizeBank(source);
const start = 1_700_000_000_000;
const final = { lessons: [4, 5, 6, 7], vocabulary: [], expansion: false };
const mixed = defaultScope(bank);
const words = { lessons: [], vocabulary: [1, 2, 3], expansion: false };
const full = allScope(bank, true);
const finalIndex = scopeIndex(bank, final);

function random(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

function fresh() {
  return createState(bank).learning;
}

function answer(learning, id, scope = final, category = null, correct = true) {
  const options = {
    scope, category, random: random(learning.turn + 1),
    now: start + learning.turn * 5000
  };

  const item = createPracticeItem(bank, learning, id, options);
  const shown = presentPractice(bank, learning, item, options);

  return recordAnswer(
    bank, shown.learning, shown.item, correct ? item.key : null, options
  );
}

function sequence(learning, ids, scope = final, category = null) {
  for (const id of ids) {
    learning = answer(learning, id, scope, category);
  }
  return learning;
}

function roundTrip(learning, exam = null) {
  const state = { ...createState(bank), learning, exam };
  assert.deepEqual(importState(exportState(state), bank), state);
}

function checkDiversity() {
  const topic = TOPICS.time;
  const index = scopeIndex(bank, final, topic);
  const examples = index.byTarget.get("time.at");

  assert.equal(examples.size, 1);

  let learning = sequence(fresh(), ["ca604", "fq632", "ca604"], final, topic);
  assert.equal(learning.targets["time.at"].step, 2);
  assert.equal(targetAcquired(learning, "time.at", examples), false);
  roundTrip(learning);

  learning = sequence(learning, ["fq633", "ta604"]);
  assert.equal(targetAcquired(learning, "time.at", examples), true);
  assert.equal(learning.targets["time.at"].successfulExamples.length, 2);

  const lesson5 = { lessons: [5], vocabulary: [], expansion: false };
  const narrow = sequence(fresh(), ["jn504", "fq501", "jn504"], lesson5);

  assert.notEqual(narrow.targets.also.phase, "review");
  const both = sequence(narrow, ["fq502", "jn505"], lesson5);
  assert.equal(both.targets.also.phase, "review");

  const midterm = { lessons: [1, 2, 3], vocabulary: [], expansion: false };
  const single = sequence(fresh(), ["vf003", "cp001", "vf003"], midterm);

  assert.equal(single.targets["present.u-eo"].phase, "review");
  roundTrip(single);
}

function checkDeletion() {
  let learning = sequence(fresh(), ["eu715", "fq632", "eu716"]);
  const target = () => learning.targets["present.eu"];
  assert.equal(target().step, 2);
  assert.notEqual(target().phase, "review");

  const contrasts = target().successfulExamples;
  learning = sequence(learning, ["fq633", "eu703", "fq634", "eu707"]);
  assert.notEqual(target().phase, "review");
  learning = sequence(learning, ["fq635", "eu701"]);
  assert.equal(target().phase, "review");
  roundTrip(learning);

  target().successfulExamples = contrasts;
  roundTrip(learning);
  learning = answer(learning, "eu715");
  assert.equal(target().phase, "review");
  learning = answer(learning, "eu715", final, null, false);
  assert.equal(target().phase, "relearning");
  learning = sequence(learning, ["fq632", "eu715", "fq633", "eu716"]);
  assert.notEqual(target().phase, "review");
  learning = sequence(learning, ["fq634", "eu706", "fq635", "eu704"]);
  assert.equal(target().phase, "review");
  roundTrip(learning);
}

function checkClockEvidence() {
  const target = bank.targets.get("time.clock");

  assert.equal(target.evidence.size, 2);
  assert.ok(target.evidence.get("minutes").has(bank.byId.get("tc603").exampleId));
  assert.ok(target.evidence.get("period").has(bank.byId.get("tc602").exampleId));

  let learning = sequence(fresh(), ["an012", "fq632", "an144"]);
  const clock = () => learning.targets["time.clock"];

  assert.equal(clock().step, 2);
  assert.notEqual(clock().phase, "review");

  learning = sequence(learning, ["fq633", "tc603", "fq634", "tc601"]);
  assert.notEqual(clock().phase, "review");

  learning = sequence(learning, ["fq635", "tc602"]);
  assert.equal(clock().phase, "review");
  roundTrip(learning);

  const earned = structuredClone(learning);
  earned.targets["time.clock"].successfulExamples = [
    bank.byId.get("an012").exampleId,
    bank.byId.get("an144").exampleId
  ];

  roundTrip(earned);

  const retained = sequence(earned, ["fq636", "an012"]);
  assert.equal(retained.targets["time.clock"].phase, "review");

  learning = answer(learning, "tc602", final, null, false);
  assert.equal(clock().phase, "relearning");

  learning = sequence(learning, ["fq632", "tc601", "fq633", "an144"]);
  assert.notEqual(clock().phase, "review");

  learning = sequence(learning, ["fq634", "tc602"]);
  assert.equal(clock().phase, "review");
  roundTrip(learning);
}

function checkContrasts() {
  const learning = fresh();
  const rng = random(72);

  for (const scope of [full, final, mixed, words]) {
    const { questions, activeIds } = scopeIndex(bank, scope);
    const options = { scope, activeIds, random: rng };

    for (const question of questions) {
      if (!question.contrasts.length) {
        continue;
      }

      for (let i = 0; i < 6; i += 1) {
        const item = i % 2
          ? createPracticeItem(bank, learning, question.id, options)
          : createQuestionItem(bank, question.id, options);

        assert.equal(item.options.length, 4, question.id);
        assert.equal(new Set(item.options).size, 4, question.id);
        assert.ok(item.options.includes(question.answer), question.id);

        for (const contrast of question.contrasts) {
          assert.ok(item.options.includes(contrast), `${question.id}: ${contrast}`);
        }
      }
    }
  }

  for (const [id, contrast] of [
    ["gr009", "를"], ["gr010", "을"], ["sg401", "가"], ["sg406", "이"],
    ["lo401", "에서"], ["mg304", "에"], ["ct509", "물 네 잔"],
    ["su602", "봐요"], ["su604", "만나요"], ["eu710", "아펐어요"]
  ]) {
    assert.ok(bank.byId.get(id).contrasts.includes(contrast), id);
  }
}

function checkExplanationCues() {
  for (const [id, omitted, example] of [
    ["mc304", "찍어요", "conjugation:photograph:present"],
    ["mc305", "가르쳐요", "conjugation:teach:present"],
    ["eu710", "아파요", "conjugation:hurt:present"]
  ]) {
    const question = bank.byId.get(id);
    const options = question.options.filter(option => option !== omitted).slice(0, 4);
    const item = { id, key: question.answer, options };

    assert.equal(options.length, 4, id);
    assert.ok(!options.includes(omitted), id);

    const shown = recordPresentation(bank, fresh(), item, { now: start });
    assert.equal(shown.cues[example], undefined, id);

    const feedback = recordExposure(bank, shown, item, { now: start + 1 });
    assert.equal(feedback.cues[example], start + 1, id);

    const result = recordExposure(bank, shown, item, {
      now: start + 2, result: true, answer: null
    });
    assert.equal(result.cues[example], start + 2, id);
  }

  const question = bank.byId.get("vf009");
  const item = {
    id: question.id,
    key: question.answer,
    options: question.options.filter(option => option !== "읽었어요").slice(0, 4)
  };

  const feedback = recordExposure(bank, fresh(), item, { now: start });
  assert.equal(feedback.cues["conjugation:read:past"], undefined);
}

function checkedExam(learning, scope, mode, seed) {
  const status = examAvailability(bank, learning, { scope })[mode];
  assert.ok(status.available, mode);

  const exam = createExam(bank, learning, {
    mode, scope, random: random(seed), now: start + 86_400_000
  });

  assert.equal(exam.items.length, status.count);

  const questions = exam.items.map(item => bank.byId.get(item.id));
  const examples = new Set(questions.map(q => q.exampleId));
  const index = scopeIndex(bank, scope);

  assert.equal(examples.size, status.count);
  assert.ok(questions.every(question => index.activeIds.has(question.id)));

  if (mode === "practised") {
    assert.ok(questions.every(question => {
      return learning.examples[question.exampleId]?.attempts > 0;
    }));
  }

  if (mode === "fresh") {
    const unseen = questions.filter(question => {
      const id = question.exampleId;
      return !learning.examples[id]?.shown && learning.cues[id] === undefined;
    });

    assert.equal(unseen.length, status.unseen);
    assert.equal(exam.unseen, status.unseen);

    const counts = new Map();
    for (const question of questions) {
      const id = question.primaryTargetId;
      const unit = bank.targets.get(id).unitId;
      counts.set(unit, (counts.get(unit) ?? 0) + 1);
      assert.ok(counts.get(unit) <= 3, unit);
      assert.ok(targetAcquired(learning, id, index.byTarget.get(id)), question.id);
    }
  }

  if (scope.lessons.length && scope.vocabulary.length) {
    const primary = scopeIndex(bank, { ...scope, vocabulary: [] });
    const revision = questions.filter(q => !primary.activeIds.has(q.id));

    assert.equal(revision.length, status.reserve);
    assert.ok(revision.length <= 3);
    assert.ok(revision.length * 3 <= questions.length);
  }

  roundTrip(learning, exam);
  return questions;
}

function checkMixedExams() {
  const earlier = scopeIndex(bank, words).questions.filter(question => {
    return !finalIndex.activeIds.has(question.id)
      && question.exerciseKind === "vocabulary"
      && !question.prerequisites.length;
  }).slice(0, 35).map(question => question.id);

  assert.equal(earlier.length, 35);

  let learning = sequence(fresh(), [...earlier, ...earlier], words);
  const limited = examAvailability(bank, learning, { scope: mixed });

  assert.equal(limited.practised.available, false);
  assert.equal(limited.practised.ready, 0);
  assert.equal(limited.fresh.available, false);

  for (const mode of ["practised", "fresh"]) {
    assert.throws(() => createExam(bank, learning, {
      scope: mixed, mode
    }), /not available/);

    assert.equal(checkedExam(learning, words, mode, 3).length, 30);
  }

  const primary = finalIndex.questions.filter(question => {
    return question.exerciseKind === "vocabulary"
      && question.lesson === 4
      && !question.stimulus
      && !question.prerequisites.length;
  }).slice(0, 27).map(question => question.id);

  assert.equal(primary.length, 27);

  const first = primary.slice(0, 6);
  learning = sequence(learning, [...first, ...first]);

  const short = checkedExam(learning, mixed, "fresh", 12);
  assert.equal(short.length, 9);
  assert.equal(short.filter(q => !finalIndex.activeIds.has(q.id)).length, 3);

  assert.equal(examAvailability(bank, learning, {
    scope: mixed
  }).practised.available, false);

  learning = sequence(learning, primary.slice(6));

  const practised = checkedExam(learning, mixed, "practised", 13);
  assert.equal(practised.length, 30);
  assert.equal(practised.filter(q => !finalIndex.activeIds.has(q.id)).length, 3);

  learning = sequence(learning, ["fq624", "fq625", "tc603", "fq632", "tc602"]);

  assert.equal(learning.targets["time.clock"].phase, "review");

  const status = examAvailability(bank, learning, { scope: mixed }).fresh;
  assert.equal(status.count, 12);
  assert.equal(status.unseen, 3);
  assert.equal(status.reserve, 3);

  const exam = checkedExam(learning, mixed, "fresh", 14);
  assert.equal(exam.filter(q => q.primaryTargetId === "time.clock").length, 3);

  learning = sequence(learning, primary.slice(6));
  assert.equal(checkedExam(learning, mixed, "fresh", 15).length, 30);
}

function checkClockExams() {
  const learning = sequence(fresh(), ["fq624", "fq625", "tc603", "fq632", "tc602"]);
  const sample = seed => checkedExam(learning, final, "fresh", seed).map(q => q.id);
  const first = sample(1);
  assert.equal(first.length, 3);
  assert.equal(examAvailability(bank, learning, { scope: final }).fresh.unseen, 3);
  assert.deepEqual(sample(1), first);
  assert.ok(sample(2).some(id => !first.includes(id)));

  for (const id of finalIndex.byTarget.get("time.clock")) {
    learning.cues[id] = start;
  }
  assert.equal(examAvailability(bank, learning, { scope: final }).fresh.unseen, 0);
  assert.equal(sample(3).length, 3);
}

function checkShortMixedExams() {
  const revision = ["cp001", "cp002", "cp003", "cp004", "cp005"];
  const primary = ["fq401", "fq402", "fq403", "fq404", "fq415", "fq416"];
  const scope = { lessons: [4], vocabulary: [1], expansion: false };

  let learning = sequence(fresh(), [...revision, ...revision], scope);

  for (let count = 1; count <= primary.length; count += 1) {
    const id = primary[count - 1];
    learning = sequence(learning, [id, revision[0], id], scope);

    const expected = Math.min(3, Math.floor(count / 2));
    const questions = checkedExam(learning, scope, "fresh", count);

    assert.equal(questions.length, count + expected);
    assert.equal(questions.filter(q => q.lesson === 1).length, expected);
  }
}

function checkBlueprints() {
  const learning = fresh();

  for (let seed = 1; seed <= 12; seed += 1) {
    const questions = checkedExam(learning, final, "syllabus", seed);
    const past = questions.filter(q => q.examStratum === "past-forms");

    assert.equal(past.length, 2);
    assert.ok(past.some(q => q.exerciseKind === "context"),
      "Both final past-form slots used the same direct conjugation rule.");

    const recommended = checkedExam(learning, mixed, "syllabus", seed);
    assert.equal(recommended.filter(q => !finalIndex.activeIds.has(q.id)).length, 3);

    const combined = checkedExam(learning, full, "syllabus", seed);
    assert.equal(combined.filter(q => q.lesson <= 3).length, 15);
    assert.equal(new Set(combined.map(q => q.lesson)).size, 7);
  }
}

function checkLongSession() {
  const rng = random(14);
  const recentChoices = new Map();
  const topics = new Map();
  let learning = fresh();
  let last = 0;
  let repairs = 0;

  for (let turn = 1; turn <= 3000; turn += 1) {
    const options = {
      scope: final, random: rng, recentChoices, now: start + turn * 5000
    };

    const question = selectQuestion(bank, learning, options);
    const { category, exampleId, id } = question;

    assert.ok(finalIndex.activeIds.has(id), id);
    topics.set(category, (topics.get(category) ?? 0) + 1);

    const previous = learning.examples[exampleId];

    if (!previous?.attempts) {
      assert.ok(turn - last <= 8, `Coverage stalled before ${id}.`);
      last = turn;
    }

    if (previous?.failures) {
      repairs += 1;
    }

    const item = createPracticeItem(bank, learning, id, options);
    const shown = presentPractice(bank, learning, item, options);
    const response = rng() < 0.8 ? item.key : null;

    learning = recordAnswer(bank, shown.learning, shown.item, response, options);
  }

  assert.equal(Object.keys(learning.examples).length, finalIndex.examples.size);
  assert.ok(repairs > 0, "No mistakes were revisited.");

  for (const id of finalIndex.examples) {
    assert.ok(learning.examples[id]?.attempts, `Unattempted example: ${id}.`);
  }
  for (const category of finalIndex.byCategory.keys()) {
    assert.ok(topics.has(category), `Unvisited topic: ${category}.`);
  }

  roundTrip(learning);

  console.log(
    `Final coverage complete at turn ${last}. ${repairs} repairs.`,
    Object.fromEntries(topics)
  );
}

function checkCompletion(scope) {
  const index = scopeIndex(bank, scope);
  const rng = random(19);
  let learning = fresh();

  for (let turn = 1; turn <= index.examples.size * 4; turn += 1) {
    const options = { scope, random: rng, now: start + turn * 5000 };
    const question = selectQuestion(bank, learning, options);
    learning = answer(learning, question.id, scope);
    if (turn >= index.examples.size && practiceComplete(bank, learning, scope)) {
      return;
    }
  }
  assert.fail(`Acquisition stalled: ${JSON.stringify(scope)}`);
}

checkDiversity();
checkDeletion();
checkClockEvidence();
checkClockExams();
checkContrasts();
checkExplanationCues();
checkMixedExams();
checkShortMixedExams();
checkBlueprints();
checkLongSession();

for (const scope of [
  { ...final, lessons: bank.syllabus.midterm }, final, mixed, allScope(bank),
  { ...words, vocabulary: full.lessons },
  ...full.lessons.map(id => ({ ...final, lessons: [id] }))
]) {
  checkCompletion(scope);
  if (scope.lessons.length) {
    checkCompletion({ ...scope, expansion: true });
  }
}

console.log("Learning, distractor, exposure and exam checks passed.");
