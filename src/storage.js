import { fingerprint } from "./bank.js";
import { defaultScope, normalizeScope, scopeIndex } from "./scope.js";

export const HISTORY_LIMIT = 200;
export const MAX_BYTES = 2_000_000;

const STORAGE_KEY = "han:progress:v4";
const VERSION = 7;
const MAX_TIME = 8_640_000_000_000_000;
const PHASES = ["learning", "review", "relearning"];
const HISTORY_KINDS = ["first", "learning", "practice", "review"];
const EXAM_MODES = ["syllabus", "practised", "fresh"];
const encoder = new TextEncoder();

const CONFLICT_WARNING = "Saved progress changed elsewhere. Export this session, "
  + "then reload or explicitly replace the saved progress in Settings.";

const SAVE_WARNING = "Your latest changes could not be saved. "
  + "Export before closing.";

let storedText = null;
let pausedWarning = null;
let saveRevision = 0;
let saveQueue = Promise.resolve();

function check(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function integer(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function timestamp(value, min = 0) {
  return integer(value, min, MAX_TIME);
}

function distinct(values) {
  return Array.isArray(values) && new Set(values).size === values.length;
}

function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function withinLimit(text) {
  return typeof text === "string"
    && text.length <= MAX_BYTES
    && encoder.encode(text).byteLength <= MAX_BYTES;
}

function validBank(bank) {
  check(
    bank
      && typeof bank.revision === "string"
      && bank.byId instanceof Map
      && bank.targets instanceof Map
      && bank.units instanceof Map
      && bank.examples instanceof Map
      && bank.lex instanceof Map
      && bank.syllabus?.lessons instanceof Map,
    "A normalized question bank is required."
  );
}

export function createState(bank) {
  validBank(bank);

  return {
    version: VERSION,
    preferences: defaultScope(bank),
    learning: {
      turn: 0,
      targets: {},
      examples: {},
      exposures: {},
      cues: {},
      history: []
    },
    exam: null,
    lastExam: null
  };
}

export function examItemSignature(question, item) {
  return fingerprint([
    question.id,
    question.exampleId,
    question.primaryTargetId,
    question.instruction,
    question.passage,
    question.stimulus,
    item.key,
    item.options
  ]);
}

function readTarget(value, id, turn, bank) {
  check(
    bank.targets.get(id)?.questionIds.length > 0 && object(value),
    `Progress refers to an unknown or untested target: ${id}.`
  );

  const {
    introducedAt, attempts, correct, phase, step, nextTurn, stage, dueAt,
    lastAttemptAt, lastAttemptTurn, delayedAttempts, delayedCorrect,
    longestDelay, successfulExamples
  } = value;

  check(
    timestamp(introducedAt)
      && integer(attempts, 0, turn)
      && integer(correct, 0, attempts)
      && PHASES.includes(phase)
      && integer(step, 0, 3)
      && integer(nextTurn)
      && integer(stage, 0, 7)
      && (dueAt === null || timestamp(dueAt, introducedAt))
      && integer(delayedAttempts, 0, Math.max(0, attempts - 1))
      && integer(delayedCorrect, 0, Math.min(correct, delayedAttempts))
      && delayedAttempts - delayedCorrect <= attempts - correct
      && integer(longestDelay, 0, MAX_TIME),
    `Invalid counts or review dates for ${id}.`
  );

  check(
    attempts === 0
      ? lastAttemptAt === null && lastAttemptTurn === 0
      : timestamp(lastAttemptAt, introducedAt)
        && integer(lastAttemptTurn, attempts, turn),
    `Invalid last attempt for ${id}.`
  );

  check(
    distinct(successfulExamples)
      && successfulExamples.length <= correct
      && successfulExamples.every(exampleId => {
        return bank.examples.get(exampleId)?.primaryTargetId === id;
      }),
    `Invalid successful examples for ${id}.`
  );

  check(
    (phase !== "review" || (
      attempts >= 2 && correct >= 2 && step >= 2
      && dueAt !== null && successfulExamples.length > 0
    ))
      && (delayedCorrect === 0 ? longestDelay === 0 : longestDelay > 0)
      && (lastAttemptAt === null || longestDelay <= lastAttemptAt),
    `Inconsistent learning evidence for ${id}.`
  );

  return {
    introducedAt,
    attempts,
    correct,
    phase,
    step,
    nextTurn,
    stage,
    dueAt,
    lastAttemptAt,
    lastAttemptTurn,
    delayedAttempts,
    delayedCorrect,
    longestDelay,
    successfulExamples: [...successfulExamples]
  };
}

function readExample(value, id, turn, bank) {
  check(
    bank.examples.has(id) && object(value),
    `Progress refers to an unknown example: ${id}.`
  );

  const {
    shown, lastShownAt, lastShownTurn, attempts, correct, failures,
    lastAttemptAt, lastAttemptTurn
  } = value;

  check(
    integer(shown, 1)
      && timestamp(lastShownAt)
      && integer(lastShownTurn, 0, turn)
      && integer(attempts, 0, Math.min(shown, turn))
      && integer(correct, 0, attempts)
      && integer(failures, 0, attempts - correct),
    `Invalid presentation or answer counts for ${id}.`
  );

  check(
    attempts === 0
      ? lastAttemptAt === null && lastAttemptTurn === 0
      : timestamp(lastAttemptAt) && integer(lastAttemptTurn, attempts, turn),
    `Invalid last attempt for ${id}.`
  );

  return {
    shown,
    lastShownAt,
    lastShownTurn,
    attempts,
    correct,
    failures,
    lastAttemptAt,
    lastAttemptTurn
  };
}

function readTimes(value, known, label) {
  check(object(value), `${label} is invalid.`);

  return Object.fromEntries(Object.entries(value).map(([id, at]) => {
    check(known(id) && timestamp(at), `${label} contains an invalid entry: ${id}.`);
    return [id, at];
  }));
}

function readHistory(value, learning, bank) {
  check(
    Array.isArray(value)
      && value.length === Math.min(learning.turn, HISTORY_LIMIT),
    "Recent answer history is incomplete."
  );

  let previousAt = 0;

  return value.map((entry, index) => {
    check(object(entry), "Recent answer history contains an invalid entry.");

    const {
      questionId, answer, correct, presentedAt, at, turn, kind, delay, cued, source
    } = entry;
    const question = bank.byId.get(questionId);
    const example = question && learning.examples[question.exampleId];

    check(
      question
        && example
        && (answer === null || nonempty(answer))
        && timestamp(presentedAt)
        && timestamp(at, Math.max(previousAt, presentedAt))
        && turn === learning.turn - value.length + index + 1
        && HISTORY_KINDS.includes(kind)
        && integer(delay, 0, presentedAt)
        && typeof cued === "boolean"
        && ["practice", "mistakes"].includes(source),
      "Recent answer history contains an invalid response."
    );

    check(
      typeof correct === "boolean"
        && (!correct || answer !== null)
        && example.lastAttemptAt >= at
        && example.lastAttemptTurn >= turn
        && (kind === "practice" || question.primaryTargetId !== null)
        && (kind !== "review" || (!cued && delay > 0)),
      "Recent answer history disagrees with learning evidence."
    );

    if (question.primaryTargetId !== null) {
      const target = learning.targets[question.primaryTargetId];
      check(
        target && target.lastAttemptAt >= at && target.lastAttemptTurn >= turn,
        "An answer has no matching target progress."
      );
    }

    previousAt = at;
    return {
      questionId, answer, correct, presentedAt, at, turn, kind, delay, cued, source
    };
  });
}

function verifyTargetCounts(learning, bank) {
  const counts = new Map();
  let total = 0;

  for (const [id, example] of Object.entries(learning.examples)) {
    total += example.attempts;
    check(
      integer(total, 0, learning.turn),
      "Example counts exceed the practice turn."
    );

    const targetId = bank.examples.get(id).primaryTargetId;
    if (targetId === null || example.attempts === 0) {
      continue;
    }

    const count = counts.get(targetId) ?? {
      attempts: 0, correct: 0, lastAttemptAt: 0, lastAttemptTurn: 0
    };

    count.attempts += example.attempts;
    count.correct += example.correct;
    count.lastAttemptAt = Math.max(count.lastAttemptAt, example.lastAttemptAt);
    count.lastAttemptTurn = Math.max(count.lastAttemptTurn, example.lastAttemptTurn);
    counts.set(targetId, count);
  }

  check(total === learning.turn, "Example counts do not match the practice turn.");

  for (const [id, count] of counts) {
    const target = learning.targets[id];
    check(
      target
        && target.attempts === count.attempts
        && target.correct === count.correct
        && target.lastAttemptAt === count.lastAttemptAt
        && target.lastAttemptTurn === count.lastAttemptTurn,
      `Target progress does not match example history for ${id}.`
    );
  }

  for (const [id, target] of Object.entries(learning.targets)) {
    check(
      target.attempts === 0 || counts.has(id),
      `Target ${id} has answers without example history.`
    );
    check(
      target.successfulExamples.every(exampleId => {
        return learning.examples[exampleId]?.correct > 0;
      }),
      `Target ${id} contains an unverified successful example.`
    );
  }
}

function addCount(counts, id, correct) {
  const count = counts.get(id) ?? { attempts: 0, correct: 0 };
  count.attempts += 1;
  count.correct += Number(correct);
  counts.set(id, count);
}

function verifyRecentCounts(learning, bank) {
  const examples = new Map();
  const reviews = new Map();

  for (const entry of learning.history) {
    const question = bank.byId.get(entry.questionId);
    addCount(examples, question.exampleId, entry.correct);
    if (entry.kind === "review") {
      addCount(reviews, question.primaryTargetId, entry.correct);
    }
  }

  for (const [id, count] of examples) {
    const example = learning.examples[id];
    check(
      count.attempts <= example.attempts
        && count.correct <= example.correct
        && count.attempts - count.correct <= example.attempts - example.correct,
      "Recent answers exceed the recorded example counts."
    );
  }

  for (const [id, count] of reviews) {
    const target = learning.targets[id];
    check(
      count.attempts <= target.delayedAttempts
        && count.correct <= target.delayedCorrect
        && count.attempts - count.correct
          <= target.delayedAttempts - target.delayedCorrect,
      "Recent reviews exceed the recorded delayed evidence."
    );
  }
}

function readLearning(value, bank) {
  check(
    object(value)
      && integer(value.turn)
      && object(value.targets)
      && object(value.examples),
    "Learning progress is incomplete or invalid."
  );

  const { turn } = value;
  const targets = Object.entries(value.targets).map(([id, record]) => {
    return [id, readTarget(record, id, turn, bank)];
  });
  const examples = Object.entries(value.examples).map(([id, record]) => {
    return [id, readExample(record, id, turn, bank)];
  });

  const learning = {
    turn,
    targets: Object.fromEntries(targets),
    examples: Object.fromEntries(examples),
    exposures: readTimes(value.exposures, id => {
      return bank.units.has(id)
        || (id.startsWith("lex:") && bank.lex.has(id.slice(4)));
    }, "Knowledge exposure history"),
    cues: readTimes(value.cues, id => bank.examples.has(id), "Answer cue history"),
    history: []
  };

  learning.history = readHistory(value.history, learning, bank);
  verifyTargetCounts(learning, bank);
  verifyRecentCounts(learning, bank);
  return learning;
}

function readExamItems(value, bank, scope) {
  const { items } = value;
  check(
    Array.isArray(items) && items.length > 0 && items.length <= 30,
    "The exam has an invalid number of questions."
  );

  const current = value.revision === bank.revision;
  const allowed = current ? scopeIndex(bank, scope).activeIds : null;
  const selected = new Set();

  return items.map(item => {
    check(
      object(item)
        && bank.byId.has(item.id)
        && !selected.has(item.id)
        && (!allowed || allowed.has(item.id)),
      "The exam contains an unknown, repeated or ineligible question."
    );

    const { id, options, key } = item;
    check(
      nonempty(key)
        && distinct(options)
        && options.length === 4
        && options.every(nonempty)
        && options.includes(key),
      `Invalid frozen answer choices for ${id}.`
    );

    const question = bank.byId.get(id);
    const signature = examItemSignature(question, item);

    if (item.signature !== undefined) {
      check(
        item.signature === signature,
        `The saved question or choices for ${id} have changed.`
      );
    }

    if (current || item.signature === undefined) {
      check(
        question.answer === key
          && options.every(option => question.options.includes(option)),
        `The saved choices for ${id} could not be verified.`
      );
    }

    selected.add(id);
    return { id, options: [...options], key, signature };
  });
}

function readExamResponses(value, items, startedAt) {
  let previousAt = startedAt;

  return value.map((response, index) => {
    check(
      object(response)
        && timestamp(response.at, previousAt)
        && (
          response.answer === null
          || items[index].options.includes(response.answer)
        ),
      "An exam response or timestamp is invalid."
    );

    previousAt = response.at;
    return { answer: response.answer, at: response.at };
  });
}

function readReveals(value, items, completedAt) {
  check(object(value), "Exam feedback history is invalid.");

  const entries = Object.entries(value);
  check(
    completedAt !== null || entries.length === 0,
    "An unfinished exam cannot contain revealed feedback."
  );

  const ids = new Set(items.map(item => item.id));
  return Object.fromEntries(entries.map(([id, at]) => {
    check(
      ids.has(id) && timestamp(at, completedAt),
      "Exam feedback refers to an invalid question or time."
    );
    return [id, at];
  }));
}

function readExam(value, bank, completed) {
  if (value === null) {
    return null;
  }

  check(
    object(value)
      && EXAM_MODES.includes(value.mode)
      && timestamp(value.startedAt)
      && Array.isArray(value.responses),
    "The saved exam is incomplete or invalid."
  );
  check(
    typeof value.revision === "string"
      && /^han-bank-\d+-[a-f0-9]{16}$/.test(value.revision),
    "The saved exam has an invalid content revision."
  );

  const scope = normalizeScope(bank, value.scope);
  const items = readExamItems(value, bank, scope);

  check(
    integer(value.index, 0, items.length - 1)
      && value.responses.length >= value.index
      && value.responses.length <= value.index + 1,
    "The exam position does not match its responses."
  );

  const responses = readExamResponses(value.responses, items, value.startedAt);
  const lastAt = responses.at(-1)?.at ?? value.startedAt;

  check(
    completed
      ? timestamp(value.completedAt, lastAt)
        && responses.length === items.length
        && value.index === items.length - 1
      : value.completedAt === null,
    "The exam completion status is invalid."
  );

  const exam = {
    mode: value.mode,
    scope,
    revision: value.revision,
    startedAt: value.startedAt,
    completedAt: value.completedAt,
    index: value.index,
    items,
    responses,
    revealedAt: readReveals(value.revealedAt, items, value.completedAt)
  };

  if (value.mode === "fresh" && value.unseen !== undefined) {
    check(integer(value.unseen, 0, items.length), "Invalid unseen example count.");
    exam.unseen = value.unseen;
  }

  return exam;
}

function readState(value, bank) {
  validBank(bank);
  check(object(value), "The file does not contain a progress snapshot.");
  check(value.version === VERSION, "This progress-file version is not supported.");
  check(object(value.preferences), "Saved preferences are invalid.");

  const state = {
    version: VERSION,
    preferences: normalizeScope(bank, value.preferences),
    learning: readLearning(value.learning, bank),
    exam: null,
    lastExam: null
  };

  const omitted = [];
  for (const key of ["exam", "lastExam"]) {
    const completed = key === "lastExam";
    try {
      state[key] = readExam(value[key], bank, completed);
    } catch (error) {
      if (value[key] === undefined) {
        throw error;
      }
      const label = completed ? "Completed exam results" : "Unfinished exam";
      omitted.push(`${label}: ${error.message}`);
    }
  }

  if (omitted.length) {
    const error = new Error(omitted.join(" "));
    error.recovery = { state, omitted };
    throw error;
  }
  return state;
}

export function importState(text, bank) {
  check(withinLimit(text), "The progress file is too large or is not text.");

  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The progress file is not valid JSON.");
  }

  return readState(value, bank);
}

export function exportState(state) {
  let text;
  try {
    text = JSON.stringify(state);
  } catch {
    throw new Error("The progress snapshot could not be serialized.");
  }

  check(
    withinLimit(text),
    "The progress snapshot is too large or could not be serialized."
  );
  return text;
}

export function cancelPendingSaves() {
  saveRevision += 1;
}

export function loadState(bank) {
  validBank(bank);
  cancelPendingSaves();
  pausedWarning = null;

  try {
    storedText = localStorage.getItem(STORAGE_KEY);
  } catch {
    storedText = null;
    pausedWarning = "Browser storage could not be read. You can import a backup.";
    return {
      state: createState(bank), warning: pausedWarning, originalText: null
    };
  }

  if (storedText === null) {
    return { state: createState(bank), warning: null, originalText: null };
  }

  try {
    return {
      state: importState(storedText, bank), warning: null, originalText: null
    };
  } catch (error) {
    pausedWarning = `Saved progress could not be loaded. ${error.message}`;
    return {
      state: createState(bank),
      warning: pausedWarning,
      originalText: storedText,
      recovery: error.recovery ?? null
    };
  }
}

function failedSave(warning) {
  pausedWarning = warning;
  return { status: "failed", warning };
}

function cancelledSave() {
  return { status: "cancelled", warning: null };
}

function writeState(text, revision, replace) {
  if (revision !== saveRevision) {
    return cancelledSave();
  }
  if (pausedWarning && !replace) {
    return { status: "failed", warning: pausedWarning };
  }

  const storage = localStorage;
  if (replace !== true && storage.getItem(STORAGE_KEY) !== storedText) {
    return failedSave(CONFLICT_WARNING);
  }

  storage.setItem(STORAGE_KEY, text);
  storedText = text;
  pausedWarning = null;
  return { status: "saved", warning: null };
}

export function saveState(state, { replace = false } = {}) {
  if (replace) {
    cancelPendingSaves();
  }

  const revision = saveRevision;
  let text;
  try {
    text = exportState(state);
  } catch (error) {
    cancelPendingSaves();
    return Promise.resolve(failedSave(error.message));
  }

  const run = async () => {
    if (revision !== saveRevision) {
      return cancelledSave();
    }
    if (pausedWarning && !replace) {
      return { status: "failed", warning: pausedWarning };
    }

    try {
      const write = () => writeState(text, revision, replace);
      const locks = globalThis.navigator?.locks;
      return locks?.request ? await locks.request(STORAGE_KEY, write) : write();
    } catch {
      return revision !== saveRevision ? cancelledSave() : failedSave(SAVE_WARNING);
    }
  };

  const pending = saveQueue.then(run);
  saveQueue = pending.catch(() => {});
  return pending;
}

export function watchStateChanges(onChange) {
  let storage;
  try {
    storage = localStorage;
  } catch {
    return () => {};
  }

  function handle(event) {
    if (
      event.storageArea !== storage
      || (event.key !== null && event.key !== STORAGE_KEY)
    ) {
      return;
    }

    try {
      if (storage.getItem(STORAGE_KEY) === storedText) {
        return;
      }
      pausedWarning = CONFLICT_WARNING;
    } catch {
      pausedWarning = SAVE_WARNING;
    }

    cancelPendingSaves();
    onChange(pausedWarning);
  }

  window.addEventListener("storage", handle);
  return () => window.removeEventListener("storage", handle);
}
