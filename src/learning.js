import { exposureReferences } from "./bank.js";
import { CATEGORIES, defaultScope, scopeIndex } from "./scope.js";
import { HISTORY_LIMIT } from "./storage.js";

const DAY = 86_400_000;
const MIN_REVIEW = 20 * 60_000;
const MAX_TIME = 8_640_000_000_000_000;
const REQUIRED_SUCCESSES = 2;
const MAX_CONFIRMATION_GAP = 6;
const MAX_COVERAGE_GAP = 8;
const INTERVALS = [
  MIN_REVIEW, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 60 * DAY, 90 * DAY
];
const STARTERS = [
  "lex:student", "lex:school", "lex:book", "lex:go", "lex:coffee"
];

function check(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function timestamp(value) {
  check(
    Number.isSafeInteger(value) && value >= 0 && value <= MAX_TIME,
    "The event time must be a valid timestamp."
  );
  return value;
}

function latestEventTime(learning) {
  let at = learning.history.at(-1)?.at ?? -1;

  for (const times of [learning.exposures, learning.cues]) {
    for (const id in times) {
      at = Math.max(at, times[id]);
    }
  }
  for (const id in learning.examples) {
    at = Math.max(at, learning.examples[id].lastShownAt);
  }
  for (const id in learning.targets) {
    const record = learning.targets[id];
    at = Math.max(at, record.introducedAt, record.lastAttemptAt ?? -1);
  }

  return at;
}

export function eventTime(learning, now = Date.now()) {
  return Math.max(timestamp(now), latestEventTime(learning));
}

function nextEventTime(learning, now) {
  const at = Math.max(timestamp(now), latestEventTime(learning) + 1);
  check(at <= MAX_TIME, "The event time cannot advance any further.");
  return at;
}

function later(at, delay) {
  return Math.min(MAX_TIME, at + Math.round(delay));
}

function questionFor(bank, id) {
  const question = bank.byId.get(id);
  check(question, `Unknown question: ${id}.`);
  return question;
}

export function questionForItem(bank, item) {
  const question = questionFor(bank, item.id);
  const sameKey = question.answer === item.key;

  if (sameKey && item.options.every(option => question.options.includes(option))) {
    return question;
  }

  return {
    ...question,
    answer: item.key,
    options: item.options,
    explanation: sameKey ? question.explanation : "",
    meaningRefs: sameKey ? question.meaningRefs : [],
    optionLex: sameKey ? question.optionLex : {},
    optionGloss: sameKey ? question.optionGloss : {},
    feedbackUnits: sameKey ? question.feedbackUnits : [],
    feedbackExamples: sameKey ? question.feedbackExamples : [],
    optionFeedback: sameKey ? question.optionFeedback : {}
  };
}

function validateItem(item, question) {
  check(
    Array.isArray(item.options)
      && item.options.length === 4
      && new Set(item.options).size === 4
      && item.options.includes(item.key)
      && item.key === question.answer
      && item.options.every(option => question.options.includes(option)),
    "A question requires four distinct choices including its correct answer."
  );
}

export function validateAnswer(item, answer) {
  check(
    answer === null || item.options.includes(answer),
    "The response must be a displayed answer option or null."
  );
}

export function draw(random) {
  const value = random();
  check(
    Number.isFinite(value) && value >= 0 && value < 1,
    "The random source must return a number from zero up to, but excluding, one."
  );
  return value;
}

export function shuffle(items, random = Math.random) {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(draw(random) * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }

  return result;
}

function pick(items, random) {
  if (items.length <= 1) {
    return items[0] ?? null;
  }
  return items[Math.floor(draw(random) * items.length)];
}

function weightedPick(items, random) {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let remaining = draw(random) * total;

  for (const item of items) {
    remaining -= item.weight;
    if (remaining < 0) {
      return item;
    }
  }

  return items.at(-1);
}

function best(items, score, random) {
  let maximum = -Infinity;
  let candidates = [];

  for (const item of items) {
    const value = score(item);
    if (value > maximum) {
      maximum = value;
      candidates = [item];
    } else if (value === maximum) {
      candidates.push(item);
    }
  }

  return pick(candidates, random);
}

export function groupBy(items, key) {
  const groups = new Map();

  for (const item of items) {
    const id = key(item);
    if (!groups.has(id)) {
      groups.set(id, []);
    }
    groups.get(id).push(item);
  }

  return [...groups.values()];
}

function domain(bank, question) {
  const target = bank.targets.get(question.primaryTargetId);
  return target?.kind === "lexical"
    || (!target && question.examStratum === "vocabulary")
    ? "lexical" : "grammar";
}

function targetKey(question) {
  return question.primaryTargetId ?? `example:${question.exampleId}`;
}

export function unitIntroduced(bank, learning, unitId) {
  return Boolean(bank.units.get(unitId)?.targetIds.some(id => learning.targets[id]));
}

function unitFamiliar(bank, learning, id) {
  return learning.exposures[id] !== undefined || unitIntroduced(bank, learning, id);
}

function questionFamiliar(bank, learning, question) {
  const target = bank.targets.get(question.primaryTargetId);
  return Boolean(
    learning.examples[question.exampleId]?.shown
      || learning.cues[question.exampleId] !== undefined
      || (target && unitFamiliar(bank, learning, target.unitId))
  );
}

function confusionWeights(bank, learning, question) {
  const weights = new Map();
  let influence = 1;

  for (let index = learning.history.length - 1; index >= 0; index -= 1) {
    const entry = learning.history[index];
    const previous = bank.byId.get(entry.questionId);
    const sameTarget = question.primaryTargetId !== null
      && previous.primaryTargetId === question.primaryTargetId
      && previous.answer === question.answer;

    if (previous.exampleId !== question.exampleId && !sameTarget) {
      continue;
    }

    if (entry.correct) {
      influence *= 0.45;
    } else if (entry.answer !== null) {
      const age = learning.turn - entry.turn;
      const weight = influence / (1 + age / 40);
      const previousWeight = weights.get(entry.answer) ?? 0;
      weights.set(entry.answer, Math.min(2, previousWeight + weight));
    }

    if (influence < 0.05) {
      break;
    }
  }

  return weights;
}

function optionProfile(bank, question, option, active, practice) {
  const elsewhere = bank.byAnswer.get(option) ?? [];
  const lexicalId = Object.hasOwn(question.optionLex, option)
    ? question.optionLex[option] : null;
  const lexical = lexicalId ? bank.byLex.get(lexicalId) ?? [] : [];
  const outside = (elsewhere.length > 0 && !elsewhere.some(q => active.has(q.id)))
    || (lexical.length > 0 && !lexical.some(q => active.has(q.id)));

  if (!practice) {
    return { option, outside, weight: 1 };
  }

  const { learning, mistakes, previous } = practice;
  const refs = Object.hasOwn(question.optionPresentation, option)
    ? question.optionPresentation[option] : null;
  const familiar = Boolean(
    (lexicalId && unitFamiliar(bank, learning, `lex:${lexicalId}`))
      || refs?.examples.some(id => learning.cues[id] !== undefined)
      || elsewhere.some(q => questionFamiliar(bank, learning, q))
  );

  const confusion = mistakes.get(option) ?? 0;
  const rotation = previous?.includes(option) ? 0.75 : 1;
  const weight = (familiar ? 2 : 1)
    * (elsewhere.length ? 1.4 : 1)
    * (1 + 2 * confusion)
    * rotation;

  return { option, outside, weight };
}

function sampleQuestion(bank, question, options, practice = null) {
  const { random = Math.random } = options;
  const key = question.answer;

  if (question.options.length === 4) {
    return { id: question.id, options: shuffle(question.options, random), key };
  }

  const choices = [key, ...question.contrasts];

  if (choices.length < 4) {
    const active = options.activeIds
      ?? scopeIndex(bank, options.scope ?? defaultScope(bank)).activeIds;
    const preferred = [];
    const fallback = [];

    for (const option of question.options) {
      if (choices.includes(option)) {
        continue;
      }
      const profile = optionProfile(bank, question, option, active, practice);
      (profile.outside ? fallback : preferred).push(profile);
    }

    while (choices.length < 4) {
      const pool = preferred.length ? preferred : fallback;
      const selected = weightedPick(pool, random);
      choices.push(selected.option);
      pool.splice(pool.indexOf(selected), 1);
    }
  }

  return { id: question.id, options: shuffle(choices, random), key };
}

export function createQuestionItem(bank, questionId, options = {}) {
  return sampleQuestion(bank, questionFor(bank, questionId), options);
}

export function createPracticeItem(bank, learning, questionId, options = {}) {
  const source = options.source ?? "practice";
  const question = questionFor(bank, questionId);
  check(["practice", "mistakes"].includes(source), "Invalid practice source.");

  const practice = question.options.length > 4 && question.contrasts.length < 3
    ? {
      learning,
      mistakes: confusionWeights(bank, learning, question),
      previous: options.recentChoices?.get(questionId)
    }
    : null;

  return {
    ...sampleQuestion(bank, question, options, practice),
    turn: learning.turn,
    presentedAt: null,
    source,
    answer: undefined,
    feedbackShown: false,
    recall: null
  };
}

function newTarget(at, turn) {
  return {
    introducedAt: at,
    attempts: 0,
    correct: 0,
    phase: "learning",
    step: 0,
    nextTurn: turn,
    stage: 0,
    dueAt: null,
    lastAttemptAt: null,
    lastAttemptTurn: 0,
    delayedAttempts: 0,
    delayedCorrect: 0,
    longestDelay: 0,
    successfulExamples: []
  };
}

function newExample(at, turn) {
  return {
    shown: 1,
    lastShownAt: at,
    lastShownTurn: turn,
    attempts: 0,
    correct: 0,
    failures: 0,
    lastAttemptAt: null,
    lastAttemptTurn: 0
  };
}

function stamp(previous, ids, at) {
  let result = previous;

  for (const id of ids) {
    if ((previous[id] ?? -1) >= at) {
      continue;
    }
    if (result === previous) {
      result = { ...previous };
    }
    result[id] = at;
  }

  return result;
}

function exposeAt(bank, learning, question, item, at, options = {}) {
  const {
    feedback = false,
    introduce = false,
    promptOnly = false,
    result = false,
    answer
  } = options;

  check(!promptOnly || !feedback, "A prompt cannot include revealed feedback.");
  if (result) {
    validateAnswer(item, answer);
  }

  const refs = exposureReferences(question, {
    choices: promptOnly ? [] : item.options,
    feedback,
    result,
    answer
  });

  const exposures = stamp(learning.exposures, refs.units, at);
  const cues = stamp(learning.cues, refs.examples, at);
  const target = bank.targets.get(question.primaryTargetId);
  let targets = learning.targets;

  if (feedback && introduce && target && !targets[target.id]) {
    targets = { ...targets, [target.id]: newTarget(at, learning.turn) };
  }

  if (
    exposures === learning.exposures
    && cues === learning.cues
    && targets === learning.targets
  ) {
    return learning;
  }

  return { ...learning, exposures, cues, targets };
}

function presentAt(bank, learning, question, item, at, options = {}) {
  const previous = learning.examples[question.exampleId];
  const example = previous ? {
    ...previous,
    shown: previous.shown + 1,
    lastShownAt: at,
    lastShownTurn: learning.turn
  } : newExample(at, learning.turn);

  const shown = {
    ...learning,
    examples: { ...learning.examples, [question.exampleId]: example }
  };

  return exposeAt(bank, shown, question, item, at, options);
}

export function recordPresentation(bank, learning, item, options = {}) {
  const question = questionForItem(bank, item);
  validateItem(item, question);
  const at = nextEventTime(learning, options.now ?? Date.now());

  return presentAt(bank, learning, question, item, at, {
    promptOnly: options.promptOnly ?? false
  });
}

export function recordExposure(bank, learning, item, options = {}) {
  const question = questionForItem(bank, item);
  validateItem(item, question);
  const at = nextEventTime(learning, options.now ?? Date.now());

  return exposeAt(bank, learning, question, item, at, {
    feedback: options.feedback ?? true,
    introduce: options.introduce ?? false,
    result: options.result ?? false,
    answer: options.answer
  });
}

function reviewInterval(record) {
  return record?.phase === "review" ? INTERVALS[record.stage] : MIN_REVIEW;
}

function cueTime(bank, learning, question) {
  const target = bank.targets.get(question.primaryTargetId);
  return Math.max(
    learning.cues[question.exampleId] ?? -1,
    target ? learning.exposures[target.unitId] ?? -1 : -1
  );
}

function retentionDelay(bank, learning, question, at) {
  const record = learning.targets[question.primaryTargetId];
  if (!record) {
    return 0;
  }

  const latest = Math.max(
    record.introducedAt,
    record.lastAttemptAt ?? 0,
    cueTime(bank, learning, question)
  );
  return Math.max(0, at - latest);
}

function reviewReady(bank, learning, question, at) {
  const record = learning.targets[question.primaryTargetId];
  return Boolean(
    record?.attempts
      && (record.dueAt === null || at >= record.dueAt)
      && retentionDelay(bank, learning, question, at) >= reviewInterval(record)
  );
}

function evidenceFor(bank, learning, question, at) {
  const record = learning.targets[question.primaryTargetId];
  const cue = cueTime(bank, learning, question);
  const cued = cue >= 0 && at - cue < reviewInterval(record);
  const delay = retentionDelay(bank, learning, question, at);

  if (question.primaryTargetId === null) {
    return { kind: "practice", delay: 0, cued };
  }
  if (!record?.attempts) {
    return { kind: "first", delay, cued };
  }
  if (!cued && reviewReady(bank, learning, question, at)) {
    return { kind: "review", delay, cued: false };
  }

  return {
    kind: record.phase === "review" ? "practice" : "learning",
    delay,
    cued
  };
}

function validRecall(item) {
  const recall = item.recall;
  check(
    recall
      && ["first", "learning", "practice", "review"].includes(recall.kind)
      && typeof recall.cued === "boolean"
      && Number.isSafeInteger(recall.delay)
      && recall.delay >= 0
      && recall.delay <= item.presentedAt
      && Number.isSafeInteger(recall.cueAt)
      && recall.cueAt >= item.presentedAt
      && recall.cueAt <= MAX_TIME,
    "A practice answer requires its original recall snapshot."
  );
  return recall;
}

export function presentPractice(bank, learning, item, options = {}) {
  const question = questionFor(bank, item.id);
  validateItem(item, question);

  if (item.answer === undefined && item.turn !== learning.turn) {
    return { learning, item };
  }

  const at = nextEventTime(learning, options.now ?? Date.now());
  if (item.answer !== undefined) {
    validateAnswer(item, item.answer);
    return {
      learning: presentAt(bank, learning, question, item, at, { feedback: true }),
      item
    };
  }

  let recall;
  if (item.presentedAt === null) {
    recall = evidenceFor(bank, learning, question, at);
    options.recentChoices?.set(item.id, [...item.options]);
  } else {
    timestamp(item.presentedAt);
    const previous = validRecall(item);
    recall = {
      ...previous,
      cued: previous.cued || cueTime(bank, learning, question) > previous.cueAt
    };
  }

  const shown = presentAt(bank, learning, question, item, at);
  return {
    learning: shown,
    item: {
      ...item,
      presentedAt: item.presentedAt ?? at,
      recall: { ...recall, cueAt: cueTime(bank, shown, question) }
    }
  };
}

function answerEvidence(bank, learning, question, item) {
  const recall = validRecall(item);
  const cued = recall.cued || cueTime(bank, learning, question) > recall.cueAt;
  let kind = recall.kind;

  if (kind === "review" && cued) {
    kind = learning.targets[question.primaryTargetId]?.phase === "review"
      ? "practice" : "learning";
  }

  return { kind, delay: recall.delay, cued };
}

function practiceAccuracy(bank, learning) {
  const remaining = new Map();
  const previous = new Map();
  const evidence = { lexical: [], grammar: [] };

  for (const entry of learning.history) {
    const id = bank.byId.get(entry.questionId).exampleId;
    remaining.set(id, (remaining.get(id) ?? 0) + 1);
  }

  for (const entry of learning.history) {
    const question = bank.byId.get(entry.questionId);
    const id = question.exampleId;
    const count = remaining.get(id);
    const first = learning.examples[id].attempts === count;
    const { correct } = entry;
    let weight = 0;

    if (question.primaryTargetId !== null) {
      weight = entry.kind === "first"
        ? 1 : entry.kind !== "practice" || !correct ? 2 : 0;
    } else if (first) {
      weight = 1;
    } else if (!correct || previous.get(id) === false) {
      weight = 2;
    }

    if (weight) {
      evidence[domain(bank, question)].push({ correct, weight });
    }
    remaining.set(id, count - 1);
    previous.set(id, correct);
  }

  return Object.fromEntries(Object.entries(evidence).map(([kind, entries]) => {
    let correct = 1;
    let total = 2;

    entries.forEach((entry, index) => {
      const weight = entry.weight * (index + 1) / entries.length;
      correct += weight * Number(entry.correct);
      total += weight;
    });

    return [kind, correct / total];
  }));
}

function separated(question, learning, turn, spacing) {
  const record = learning.targets[question.primaryTargetId];
  const example = learning.examples[question.exampleId];

  return (
    !record?.attempts || spacing.targets <= 1 || turn > record.lastAttemptTurn
  ) && (
    !example?.attempts || spacing.examples <= 1 || turn > example.lastAttemptTurn
  );
}

function confirmationGap(spacing, accuracy, repair = false) {
  const available = Math.max(0, spacing.targets - 1);
  const preferred = repair
    ? 1
    : REQUIRED_SUCCESSES
      + Math.round((MAX_CONFIRMATION_GAP - REQUIRED_SUCCESSES) * accuracy);

  return Math.min(available, preferred);
}

function troubled(learning, examples) {
  for (const id of examples) {
    if (learning.examples[id]?.failures > 0) {
      return true;
    }
  }
  return false;
}

function acquired(record) {
  return Boolean(
    record?.phase === "review" && record.step >= REQUIRED_SUCCESSES
  );
}

export function targetAcquired(learning, id, examples) {
  return acquired(learning.targets[id]) && !troubled(learning, examples);
}

function needsTwoExamples(bank, target) {
  if (target.kind === "lexical" || target.exampleIds.size < 2) {
    return false;
  }

  let first = null;
  for (const id of target.questionIds) {
    const question = bank.byId.get(id);
    if (!question.coreLessons.length) {
      continue;
    }
    if (first !== null && question.exampleId !== first) {
      return true;
    }
    first = question.exampleId;
  }

  return first === null;
}

export function missingEvidence(bank, target, record) {
  const successes = record.successfulExamples;

  if (target.evidence.size) {
    const missing = [];
    for (const examples of target.evidence.values()) {
      if (!successes.some(id => examples.has(id))) {
        missing.push(examples);
      }
    }
    return missing;
  }

  if (successes.length < 2 && needsTwoExamples(bank, target)) {
    return [target.exampleIds];
  }

  return [];
}

function updateTarget(bank, learning, question, correct, evidence, options) {
  const { at, examples, spacing, canAdvance, accuracy } = options;
  const target = bank.targets.get(question.primaryTargetId);
  const old = learning.targets[target.id] ?? newTarget(at, learning.turn - 1);
  const qualified = evidence.kind === "review";

  const record = {
    ...old,
    attempts: old.attempts + 1,
    correct: old.correct + Number(correct),
    lastAttemptAt: at,
    lastAttemptTurn: learning.turn,
    delayedAttempts: old.delayedAttempts + Number(qualified),
    delayedCorrect: old.delayedCorrect + Number(qualified && correct),
    longestDelay: qualified && correct
      ? Math.max(old.longestDelay, evidence.delay) : old.longestDelay
  };

  if (!correct) {
    record.phase = old.phase === "learning" ? "learning" : "relearning";
    record.step = 0;
    record.stage = 0;
    record.dueAt = null;
    record.nextTurn = learning.turn + confirmationGap(spacing, accuracy, true);
    record.successfulExamples = old.successfulExamples.filter(id => {
      return id !== question.exampleId;
    });
    return record;
  }

  if (canAdvance || qualified) {
    record.step = Math.min(REQUIRED_SUCCESSES, old.step + 1);
  }

  if (!old.successfulExamples.includes(question.exampleId)) {
    record.successfulExamples = [...old.successfulExamples, question.exampleId];
  }

  const repair = troubled(learning, examples);
  const ready = record.step >= REQUIRED_SUCCESSES
    && !repair
    && (acquired(old) || !missingEvidence(bank, target, record).length);

  if (ready && qualified) {
    record.phase = "review";
    record.stage = old.phase === "review"
      ? Math.min(old.stage + 1, INTERVALS.length - 1) : 1;
    record.dueAt = later(at, INTERVALS[record.stage]);
  } else if (ready && old.phase !== "review") {
    const delay = record.correct === record.attempts
      ? MIN_REVIEW + (DAY - MIN_REVIEW) * accuracy : MIN_REVIEW;
    record.phase = "review";
    record.stage = 0;
    record.dueAt = later(at, delay);
  }

  record.nextTurn = learning.turn + confirmationGap(spacing, accuracy, repair);
  return record;
}

export function recordAnswer(bank, learning, item, answer, options = {}) {
  check(
    item && Number.isSafeInteger(item.turn) && item.turn >= 0,
    "A practice answer requires its original presentation turn."
  );

  if (item.turn !== learning.turn) {
    return learning;
  }

  const {
    now = Date.now(), scope = defaultScope(bank), category = null
  } = options;
  const { source } = item;
  check(["practice", "mistakes"].includes(source), "Invalid practice source.");

  const presentedAt = timestamp(item.presentedAt);
  const question = questionFor(bank, item.id);
  validateItem(item, question);
  validateAnswer(item, answer);

  const index = scopeIndex(bank, scope, category);
  check(
    index.activeIds.has(question.id),
    "The practice question does not belong to its original scope."
  );

  const previous = learning.examples[question.exampleId];
  check(
    previous && previous.lastShownAt >= presentedAt,
    "The practice question has not been presented."
  );

  const at = nextEventTime(learning, Math.max(timestamp(now), presentedAt));
  const turn = learning.turn + 1;
  const correct = answer === item.key;
  const evidence = answerEvidence(bank, learning, question, item);
  const entry = {
    questionId: question.id,
    answer,
    correct,
    presentedAt,
    at,
    turn,
    kind: evidence.kind,
    delay: evidence.delay,
    cued: evidence.cued,
    source
  };

  const next = {
    ...learning,
    turn,
    examples: {
      ...learning.examples,
      [question.exampleId]: {
        ...previous,
        shown: Math.max(previous.shown, previous.attempts + 1),
        attempts: previous.attempts + 1,
        correct: previous.correct + Number(correct),
        failures: correct ? 0 : previous.failures + 1,
        lastAttemptAt: at,
        lastAttemptTurn: turn
      }
    },
    history: [...learning.history, entry].slice(-HISTORY_LIMIT)
  };

  const id = question.primaryTargetId;
  if (id !== null) {
    const record = updateTarget(bank, next, question, correct, evidence, {
      at,
      examples: index.byTarget.get(id),
      spacing: index.spacing,
      canAdvance: separated(question, learning, item.turn, index.spacing),
      accuracy: practiceAccuracy(bank, next)[domain(bank, question)]
    });
    next.targets = { ...learning.targets, [id]: record };
  }

  return exposeAt(bank, next, question, item, at, { feedback: true });
}

export function prerequisitesReady(bank, learning, question, index) {
  return question.prerequisites.every(id => {
    return !index.units.has(id) || unitIntroduced(bank, learning, id);
  });
}

function selectionContext(bank, learning, options) {
  const {
    scope = defaultScope(bank),
    category = null,
    now = Date.now(),
    random = Math.random
  } = options;
  const index = scopeIndex(bank, scope, category);
  const recentDomains = new Map();
  const recentTopics = new Map();
  const repairs = new Set();
  const needed = new Set();
  const blocked = new Set();

  for (const entry of learning.history) {
    const question = bank.byId.get(entry.questionId);
    recentDomains.set(domain(bank, question), entry.turn);
    recentTopics.set(question.category, entry.turn);
  }

  for (const [id, examples] of index.byTarget) {
    const record = learning.targets[id];

    if (troubled(learning, examples)) {
      repairs.add(id);
      continue;
    }
    if (!record?.attempts || acquired(record)) {
      continue;
    }

    const missing = missingEvidence(bank, bank.targets.get(id), record);
    if (!missing.length) {
      continue;
    }

    let available = false;
    for (const example of examples) {
      if (
        !record.successfulExamples.includes(example)
        && missing.some(group => group.has(example))
      ) {
        needed.add(example);
        available = true;
      }
    }

    if (!available && record.step >= REQUIRED_SUCCESSES) {
      blocked.add(id);
    }
  }

  return {
    bank, learning, index, category, recentDomains, recentTopics, random,
    repairs, needed, blocked,
    now: eventTime(learning, now),
    accuracy: practiceAccuracy(bank, learning)
  };
}

function preparedFor(question, unitId, context) {
  const { bank, learning, index } = context;
  if (!index.units.has(unitId)) {
    return true;
  }

  const unit = bank.units.get(unitId);
  if (
    question.primaryTargetId === null
    || question.exerciseKind === "reading"
    || unit.kind === "lexical"
  ) {
    return unitIntroduced(bank, learning, unitId);
  }
  if (unit.kind === "foundation") {
    return unit.targetIds.some(id => {
      return learning.targets[id]?.successfulExamples.length > 0;
    });
  }

  return unit.targetIds.some(id => acquired(learning.targets[id]));
}

function missingPrerequisites(question, context) {
  let missing = 0;
  for (const id of question.prerequisites) {
    if (!preparedFor(question, id, context)) {
      missing += 1;
    }
  }
  return missing;
}

function practiceDueTurn(question, context) {
  const { learning, index, repairs } = context;
  const id = question.primaryTargetId;
  const record = learning.targets[id];

  if (!record) {
    const example = learning.examples[question.exampleId];
    return (example?.lastAttemptTurn ?? 0) + Number(index.spacing.examples > 1);
  }

  const maximum = confirmationGap(index.spacing, 1, repairs.has(id));
  return Math.min(record.nextTurn, record.lastAttemptTurn + maximum);
}

function reinforcementReady(question, context) {
  const { learning, index, repairs, blocked } = context;
  const id = question.primaryTargetId;

  if (blocked.has(id) || !separated(question, learning, learning.turn, index.spacing)) {
    return false;
  }
  if (id === null) {
    return learning.examples[question.exampleId]?.failures > 0;
  }

  const record = learning.targets[id];
  return Boolean(
    record?.attempts
      && (!acquired(record) || repairs.has(id))
      && learning.turn >= practiceDueTurn(question, context)
  );
}

function serviceTurns(bank, learning) {
  const oldest = learning.turn - learning.history.length;
  const last = { coverage: oldest, review: oldest };
  const remaining = new Map();

  for (let index = learning.history.length - 1; index >= 0; index -= 1) {
    const entry = learning.history[index];
    const id = bank.byId.get(entry.questionId).exampleId;
    const attempts = remaining.get(id) ?? learning.examples[id].attempts;

    if (attempts === 1) {
      last.coverage = Math.max(last.coverage, entry.turn);
    }
    if (entry.kind === "review") {
      last.review = Math.max(last.review, entry.turn);
    }
    remaining.set(id, attempts - 1);
  }

  return last;
}

function poolAccuracy(pool, context) {
  const groups = new Map();

  for (const question of pool) {
    const kind = domain(context.bank, question);
    groups.set(targetKey(question), context.accuracy[kind]);
  }

  let total = 0;
  for (const value of groups.values()) {
    total += value;
  }
  return total / groups.size;
}

function leastBy(items, value) {
  let minimum = Infinity;
  let selected = [];

  for (const item of items) {
    const score = value(item);
    if (score < minimum) {
      minimum = score;
      selected = [item];
    } else if (score === minimum) {
      selected.push(item);
    }
  }

  return selected;
}

function leastRecentGroup(pool, key, recent, random) {
  return best(groupBy(pool, key), questions => {
    return -(recent.get(key(questions[0])) ?? 0);
  }, random);
}

function preferNeeded(questions, context) {
  const needed = questions.filter(q => context.needed.has(q.exampleId));
  return needed.length ? needed : questions;
}

function pickCoverage(pool, context) {
  const { bank, learning, category, random, index } = context;
  const ready = leastBy(pool, question => missingPrerequisites(question, context));
  const spaced = ready.filter(question => {
    return separated(question, learning, learning.turn, index.spacing);
  });
  const available = spaced.length ? spaced : ready;
  const unrelated = available.filter(q => !context.repairs.has(q.primaryTargetId));

  let candidates = leastRecentGroup(
    unrelated.length ? unrelated : available,
    question => domain(bank, question),
    context.recentDomains,
    random
  );

  candidates = leastRecentGroup(
    candidates, question => question.category, context.recentTopics, random
  );
  candidates = leastBy(candidates, question => question.tier);

  if (category === null) {
    for (const id of STARTERS) {
      if (unitIntroduced(bank, learning, id)) {
        continue;
      }
      const starters = candidates.filter(question => {
        return bank.targets.get(question.primaryTargetId)?.unitId === id;
      });
      if (starters.length) {
        return pick(starters, random);
      }
    }
  }

  const foundations = candidates.filter(question => {
    const target = bank.targets.get(question.primaryTargetId);
    return target?.kind === "foundation" && !learning.targets[target.id];
  });

  const groups = groupBy(foundations.length ? foundations : candidates, targetKey);
  const selected = best(groups, questions => {
    const target = learning.targets[questions[0].primaryTargetId];
    return -(target?.lastAttemptTurn ?? 0);
  }, random);

  return best(preferNeeded(selected, context), question => {
    return -(learning.examples[question.exampleId]?.shown ?? 0);
  }, random);
}

function historicalDifficulty(record) {
  return record ? (record.attempts - record.correct) / (record.attempts + 1) : 0;
}

function taskScore(question, context, purpose) {
  const { learning, now } = context;
  const target = learning.targets[question.primaryTargetId];
  const example = learning.examples[question.exampleId];
  const failures = example?.failures ?? 0;

  if (purpose === "learning") {
    return learning.turn - practiceDueTurn(question, context)
      + 1 + Number(failures > 0);
  }

  const lastTurn = purpose === "warm"
    ? example?.lastAttemptTurn ?? 0
    : target?.lastAttemptTurn ?? example?.lastAttemptTurn ?? 0;

  let weight = 1 + historicalDifficulty(
    purpose === "warm" ? example : target ?? example
  );

  weight += failures / (failures + 1);
  if (purpose === "review" && target) {
    const overdue = Math.max(0, now - (target.dueAt ?? now));
    weight *= 1 + Math.min(1, overdue / reviewInterval(target));
  }

  return (learning.turn - lastTurn + 1) * weight;
}

function pickTask(pool, context, purpose) {
  const { learning, random } = context;

  const selected = best(groupBy(pool, targetKey), questions => {
    let score = -Infinity;
    for (const question of questions) {
      score = Math.max(score, taskScore(question, context, purpose));
    }
    return score;
  }, random);

  const failed = selected.filter(question => {
    return learning.examples[question.exampleId]?.failures > 0;
  });

  let candidates = failed.length ? failed : preferNeeded(selected, context);
  const record = learning.targets[candidates[0].primaryTargetId];

  if (!failed.length && record && candidates.length > 1) {
    const different = candidates.filter(question => {
      const example = learning.examples[question.exampleId];
      return example?.lastAttemptTurn !== record.lastAttemptTurn;
    });

    if (different.length) {
      candidates = different;
    }

    if (purpose === "learning") {
      const varied = candidates.filter(question => {
        return !record.successfulExamples.includes(question.exampleId);
      });
      if (varied.length) {
        candidates = varied;
      }
    }
  }

  return best(candidates, question => {
    const example = learning.examples[question.exampleId];
    const age = learning.turn - (example?.lastAttemptTurn ?? 0) + 1;
    return age * (1 + historicalDifficulty(example));
  }, random);
}

function continuePractice(context) {
  const { learning, index } = context;
  const spaced = index.questions.filter(question => {
    return separated(question, learning, learning.turn, index.spacing);
  });

  return pickTask(spaced.length ? spaced : index.questions, context, "warm");
}

function learningPriority(pool, context) {
  let wait = 0;

  for (const question of pool) {
    wait = Math.max(
      wait, context.learning.turn - practiceDueTurn(question, context)
    );
  }

  return 1 - poolAccuracy(pool, context) + (wait + 1) / MAX_CONFIRMATION_GAP;
}

export function selectQuestion(bank, learning, options = {}) {
  const context = selectionContext(bank, learning, options);
  const { questions } = context.index;

  if (!questions.length) {
    return null;
  }

  const pools = { coverage: [], learning: [], review: [] };

  for (const question of questions) {
    const example = learning.examples[question.exampleId];
    const repairing = context.repairs.has(question.primaryTargetId);

    if (!example?.attempts) {
      pools.coverage.push(question);
    }
    if (repairing && !example?.failures) {
      continue;
    }

    if (reviewReady(bank, learning, question, context.now)) {
      pools.review.push(question);
    } else if (reinforcementReady(question, context)) {
      pools.learning.push(question);
    }
  }

  const last = serviceTurns(bank, learning);
  if (
    pools.coverage.length
    && learning.turn - last.coverage >= MAX_COVERAGE_GAP - 1
  ) {
    return pickCoverage(pools.coverage, context);
  }

  if (context.repairs.size && (pools.learning.length || pools.review.length)) {
    pools.coverage = pools.coverage.filter(question => {
      return !context.repairs.has(question.primaryTargetId);
    });
  }

  const lanes = Object.entries(pools).filter(([, pool]) => pool.length);
  if (!lanes.length) {
    return continuePractice(context);
  }

  const [name, pool] = best(lanes, ([lane, candidates]) => {
    if (lane === "learning") {
      return learningPriority(candidates, context);
    }
    const rate = lane === "review" ? 1 : poolAccuracy(candidates, context);
    return (learning.turn - last[lane] + 1) * rate;
  }, context.random);

  return name === "coverage"
    ? pickCoverage(pool, context)
    : pickTask(pool, context, name);
}

function remembered(learning, id, examples) {
  const record = learning.targets[id];
  return Boolean(
    targetAcquired(learning, id, examples)
      && record.stage >= 2
      && record.delayedCorrect >= 2
      && record.longestDelay >= DAY
  );
}

function accuracy(entries) {
  const correct = entries.filter(entry => entry.correct).length;
  return {
    correct,
    total: entries.length,
    accuracy: entries.length ? correct / entries.length : null
  };
}

function coverage(learning, examples) {
  let attempted = 0;
  let unresolved = 0;

  for (const id of examples) {
    attempted += Number(learning.examples[id]?.attempts > 0);
    unresolved += Number(learning.examples[id]?.failures > 0);
  }

  return { attempted, total: examples.size, unresolved };
}

function unitAcquired(bank, learning, index, unitId) {
  return bank.units.get(unitId).targetIds.some(id => {
    const examples = index.byTarget.get(id);
    return examples && targetAcquired(learning, id, examples);
  });
}

export function practiceComplete(bank, learning, scope, category = null) {
  const index = scopeIndex(bank, scope, category);
  if (!index.units.size) {
    return false;
  }

  for (const id of index.examples) {
    const record = learning.examples[id];
    if (!record?.attempts || record.failures) {
      return false;
    }
  }
  for (const id of index.units) {
    if (!unitAcquired(bank, learning, index, id)) {
      return false;
    }
  }

  return true;
}

function summarizeUnits(bank, learning, index, unitIds, dueIds) {
  let introduced = 0;
  let acquiredCount = 0;
  let rememberedCount = 0;
  let due = 0;
  const targetIds = new Set();

  for (const unitId of unitIds) {
    const unit = bank.units.get(unitId);
    const ids = unit.targetIds.filter(id => index.byTarget.has(id));

    for (const id of ids) {
      targetIds.add(id);
    }

    introduced += Number(unitIntroduced(bank, learning, unitId));
    acquiredCount += Number(unitAcquired(bank, learning, index, unitId));
    rememberedCount += Number(ids.some(id => {
      return remembered(learning, id, index.byTarget.get(id));
    }));
    due += Number(ids.some(id => dueIds.has(id)));
  }

  const history = learning.history.filter(entry => {
    return targetIds.has(bank.byId.get(entry.questionId).primaryTargetId);
  });

  const delayed = history.filter(entry => entry.kind === "review" && !entry.cued);
  return {
    total: unitIds.size,
    introduced,
    acquired: acquiredCount,
    acquiredPercent: unitIds.size
      ? Math.floor(acquiredCount / unitIds.size * 100) : null,
    complete: unitIds.size > 0 && acquiredCount === unitIds.size,
    learning: introduced - acquiredCount,
    remembered: rememberedCount,
    due,
    recent: accuracy(delayed.slice(-30)),
    practice: accuracy(history.slice(-30))
  };
}

export function summarize(bank, learning, options = {}) {
  const { scope = defaultScope(bank), now = Date.now() } = options;
  const index = scopeIndex(bank, scope);
  const at = eventTime(learning, now);
  const dueIds = new Set();
  const lexical = new Set();
  const grammar = new Set();
  const categories = new Map();
  const assigned = new Map();

  for (const question of index.questions) {
    const target = bank.targets.get(question.primaryTargetId);
    if (!target) {
      continue;
    }

    if (reviewReady(bank, learning, question, at)) {
      dueIds.add(target.id);
    }

    const unit = bank.units.get(target.unitId);
    if (!assigned.has(unit.id) || question.category === unit.category) {
      assigned.set(unit.id, question.category);
    }
  }

  for (const [id, category] of assigned) {
    const group = bank.units.get(id).kind === "lexical" ? lexical : grammar;
    group.add(id);

    if (!categories.has(category)) {
      categories.set(category, new Set());
    }
    categories.get(category).add(id);
  }

  const summarizeSet = ids => summarizeUnits(
    bank, learning, index, ids, dueIds
  );

  const topics = CATEGORIES.flatMap(category => {
    const questions = index.byCategory.get(category);
    if (!questions) {
      return [];
    }
    const examples = new Set(questions.map(question => question.exampleId));

    return [{
      category,
      ...summarizeSet(categories.get(category) ?? new Set()),
      questions: questions.length,
      coverage: coverage(learning, examples)
    }];
  });

  return {
    ...summarizeSet(index.units),
    questions: index.questions.length,
    coverage: coverage(learning, index.examples),
    lexical: summarizeSet(lexical),
    grammar: summarizeSet(grammar),
    categories: topics
  };
}
