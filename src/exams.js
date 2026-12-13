import {
  createQuestionItem, draw, eventTime, groupBy, prerequisitesReady, recordExposure,
  shuffle, targetAcquired, unitIntroduced, validateAnswer
} from "./learning.js";
import { defaultScope, normalizeScope, scopeIndex } from "./scope.js";
import { examItemSignature } from "./storage.js";

export const EXAM_NAMES = {
  syllabus: "Full-syllabus exam",
  practised: "Practised-material exam",
  fresh: "Fresh-example exam"
};

const SIZE = 30;
const REVISION_LIMIT = 3;

const MIDTERM = [
  ["reading", 3],
  ["contextual-application", 3],
  ["present-forms", 3],
  ["past-forms", 3],
  ["particles-identity", 6],
  ["vocabulary", 12]
];

const FINAL = [
  ["reading", 2],
  ["contextual-application", 2],
  ["particles-identity", 5],
  ["present-forms", 2],
  ["past-forms", 2],
  ["numbers", 3],
  ["time", 3],
  ["shopping", 3],
  ["vocabulary", 8]
];

function check(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

export function examName(mode, unseen) {
  return mode === "fresh" && unseen === 0
    ? "Varied review exam" : EXAM_NAMES[mode];
}

function lessonFor(question, scope) {
  if (
    scope.lessons.includes(question.lesson)
    && (scope.expansion || question.coreLessons.includes(question.lesson))
  ) {
    return question.lesson;
  }

  return question.coreLessons.find(id => scope.lessons.includes(id)) ?? null;
}

function freshPool(candidates, learning, random) {
  const pool = [];

  for (const group of groupBy(candidates, item => item.unit)) {
    if (group.length <= 3) {
      pool.push(...group);
      continue;
    }

    const ranked = group.map(item => ({
      item,
      score: (item.unseen ? 0 : reviewScore(learning, item.question)) + draw(random) * 8
    }));
    ranked.sort((a, b) => {
      return Number(b.item.unseen) - Number(a.item.unseen)
        || Number(b.item.lesson !== null) - Number(a.item.lesson !== null)
        || b.score - a.score;
    });
    pool.push(...ranked.slice(0, 3).map(entry => entry.item));
  }
  return pool;
}

function examPools(bank, learning, scope, random = () => 0) {
  const index = scopeIndex(bank, scope);
  const acquired = new Set();
  const syllabus = new Map();
  const practised = new Map();
  const fresh = new Map();

  for (const [id, examples] of index.byTarget) {
    if (targetAcquired(learning, id, examples)) {
      acquired.add(id);
    }
  }

  function include(pool, candidate) {
    const id = candidate.question.exampleId;
    const previous = pool.get(id);
    if (!previous || (previous.lesson === null && candidate.lesson !== null)) {
      pool.set(id, candidate);
    }
  }

  for (const question of index.questions) {
    const { primaryTargetId, exampleId } = question;
    const target = bank.targets.get(primaryTargetId);
    const lesson = lessonFor(question, scope);
    const example = learning.examples[exampleId];
    const candidate = {
      question,
      lesson,
      block: lesson === null ? null
        : bank.syllabus.final.includes(lesson) ? FINAL : MIDTERM,
      unit: target?.unitId ?? question.coverageKeys[0] ?? exampleId,
      unseen: !example?.shown && learning.cues[exampleId] === undefined
    };

    include(syllabus, candidate);

    if (!prerequisitesReady(bank, learning, question, index)) {
      continue;
    }
    if (example?.attempts > 0) {
      include(practised, candidate);
    }
    if (acquired.has(primaryTargetId)) {
      include(fresh, candidate);
    }
  }

  return {
    index,
    syllabus: [...syllabus.values()],
    practised: [...practised.values()],
    fresh: freshPool(fresh.values(), learning, random)
  };
}

function composition(candidates, scope, fresh = false) {
  let main = 0;
  let newMain = 0;
  let newRevision = 0;

  for (const candidate of candidates) {
    if (candidate.lesson !== null) {
      main += 1;
      newMain += Number(candidate.unseen);
    } else {
      newRevision += Number(candidate.unseen);
    }
  }

  const revision = candidates.length - main;

  if (!scope.lessons.length) {
    const count = Math.min(SIZE, revision);
    return {
      count,
      ready: revision,
      reserve: count,
      unseen: Math.min(count, newRevision)
    };
  }

  const limit = Math.min(REVISION_LIMIT, revision, Math.floor(main / 2));
  const ready = main + limit;
  const count = Math.min(SIZE, ready);
  let reserve = Math.min(limit, Math.floor(count / 3));

  if (fresh) {
    const available = Math.max(0, count - newMain);
    reserve = Math.min(reserve, Math.max(newRevision, available));
  }

  return {
    count,
    ready,
    reserve,
    unseen: Math.min(newMain, count - reserve) + Math.min(newRevision, reserve)
  };
}

function availability(bank, learning, pools, scope) {
  const { index } = pools;
  const syllabus = composition(pools.syllabus, scope);
  const practised = composition(pools.practised, scope);
  const fresh = composition(pools.fresh, scope, true);
  const { count } = syllabus;
  const introduced = [...index.units].filter(id => {
    return unitIntroduced(bank, learning, id);
  }).length;
  const required = Math.min(count, index.units.size);

  return {
    syllabus: {
      ...syllabus,
      available: count > 0
    },
    practised: {
      ...practised,
      count,
      introduced,
      required,
      available: count > 0 && introduced >= required && practised.ready >= count
    },
    fresh: {
      ...fresh,
      available: fresh.count > 0
    }
  };
}

export function examAvailability(bank, learning, options = {}) {
  const scope = normalizeScope(bank, options.scope ?? defaultScope(bank));
  return availability(bank, learning, examPools(bank, learning, scope), scope);
}

function allocate(plan, count, random) {
  const shares = plan.map(([stratum, quota]) => {
    const exact = quota * count / SIZE;
    return {
      stratum,
      count: Math.floor(exact),
      remainder: exact - Math.floor(exact),
      tie: draw(random)
    };
  });

  let left = count - shares.reduce((sum, share) => sum + share.count, 0);
  const ranked = [...shares].sort((a, b) => {
    return b.remainder - a.remainder || b.tie - a.tie;
  });

  for (const share of ranked) {
    if (!left) {
      break;
    }
    share.count += 1;
    left -= 1;
  }

  return shares.flatMap(share => {
    return Array.from({ length: share.count }, (_, index) => ({
      block: plan,
      stratum: share.stratum,
      applied: plan === FINAL && share.stratum === "past-forms" && index === 1
    }));
  });
}

function examSlots(candidates, count, reserve, random) {
  const blocks = shuffle(
    [...new Set(candidates.map(item => item.block).filter(Boolean))],
    random
  );

  if (!blocks.length) {
    return [];
  }

  const slots = blocks.flatMap((block, index) => {
    const size = Math.floor(count / blocks.length)
      + Number(index < count % blocks.length);
    return allocate(block, size, random);
  });

  const vocabulary = shuffle(
    slots.filter(slot => slot.stratum === "vocabulary"), random
  );
  const removed = new Set(vocabulary.slice(0, reserve));

  for (let i = slots.length - 1; removed.size < reserve; i -= 1) {
    removed.add(slots[i]);
  }

  return slots.filter(slot => !removed.has(slot));
}

function leaks(first, second) {
  return (first.answer.length >= 2 && second.prompt.includes(first.answer))
    || (second.answer.length >= 2 && first.prompt.includes(second.answer));
}

function varietyScore(candidate, selected) {
  const question = candidate.question;
  let score = 0;

  for (const previous of selected) {
    const other = previous.question;
    if (previous.unit === candidate.unit) {
      score -= 70;
    }
    if (question.passageId && question.passageId === other.passageId) {
      score -= 110;
    }
    if (question.lexicalId && question.lexicalId === other.lexicalId) {
      score -= 15;
    }
    if (question.category === other.category) {
      score -= 3;
    }
    if (candidate.lesson === previous.lesson) {
      score -= 2;
    }
    if (leaks(question, other)) {
      score -= 20;
    }
  }

  return score;
}

function reviewScore(learning, question) {
  const example = learning.examples[question.exampleId];
  const age = learning.turn - (example?.lastAttemptTurn ?? 0);
  return Math.min(35, age / 3) - Math.min(15, example?.shown ?? 0);
}

function matchLevel(slot, candidate) {
  const actual = candidate.question.examStratum;

  if (candidate.block !== slot.block) {
    return actual === slot.stratum ? 3 : 4;
  }
  if (actual === slot.stratum) {
    return 0;
  }
  if (slot.stratum.endsWith("-forms") && actual.endsWith("-forms")) {
    return 1;
  }

  return 2;
}

function balanceLessons(selected, candidates, scope, mode, random) {
  const counts = new Map();
  const used = new Set();

  for (const item of selected) {
    counts.set(item.lesson, (counts.get(item.lesson) ?? 0) + 1);
    used.add(item.question.exampleId);
  }

  for (const lesson of scope.lessons) {
    if (counts.has(lesson)) {
      continue;
    }

    const replacements = candidates.filter(item => {
      return item.lesson === lesson && !used.has(item.question.exampleId);
    });

    let best = null;
    let maximum = -Infinity;

    for (const replacement of replacements) {
      for (const [index, previous] of selected.entries()) {
        if (counts.get(previous.lesson) < 2) {
          continue;
        }
        if (mode === "fresh" && previous.unseen && !replacement.unseen) {
          continue;
        }

        const sameBlock = replacement.block === previous.block;
        const sameType = replacement.question.examStratum
          === previous.question.examStratum;
        const sameKind = replacement.question.exerciseKind
          === previous.question.exerciseKind;
        const score = Number(sameBlock) * 100 + Number(sameType) * 50
          + Number(sameKind) * 10 + counts.get(previous.lesson) + draw(random);

        if (score > maximum) {
          maximum = score;
          best = { replacement, previous, index };
        }
      }
    }

    if (best) {
      const { previous, replacement, index } = best;
      selected[index] = replacement;
      counts.set(previous.lesson, counts.get(previous.lesson) - 1);
      counts.set(lesson, 1);
      used.delete(previous.question.exampleId);
      used.add(replacement.question.exampleId);
    }
  }
}

function selectExamQuestions(learning, candidates, scope, mode, status, random) {
  const { count, reserve } = status;
  const main = candidates.filter(item => item.lesson !== null);
  const revision = candidates.filter(item => item.lesson === null);
  const slots = examSlots(main, count, reserve, random);
  const selected = [];
  const used = new Set();
  const represented = new Set();

  function take(slot, pool, level) {
    let best = null;
    let maximum = -Infinity;

    for (const candidate of pool) {
      const { question } = candidate;
      if (used.has(question.exampleId) || matchLevel(slot, candidate) !== level) {
        continue;
      }

      let score = varietyScore(candidate, selected) + draw(random) * 8;
      if (!represented.has(candidate.lesson)) {
        score += 30;
      }
      if (mode === "fresh" && !candidate.unseen) {
        score += reviewScore(learning, question);
      }
      if (slot.stratum.endsWith("-forms")) {
        const direct = question.exerciseKind === "conjugation";
        if (slot.applied ? !direct : direct) {
          score += 25;
        }
      }

      if (score > maximum) {
        maximum = score;
        best = candidate;
      }
    }

    if (!best) {
      return false;
    }

    selected.push(best);
    used.add(best.question.exampleId);
    represented.add(best.lesson);
    return true;
  }

  function fill(pending, pool) {
    for (let level = 0; level <= 4 && pending.length; level += 1) {
      for (let index = 0; index < pending.length;) {
        if (take(pending[index], pool, level)) {
          pending.splice(index, 1);
        } else {
          index += 1;
        }
      }
    }
  }

  function select(pending, pool) {
    if (mode === "fresh") {
      fill(pending, pool.filter(item => item.unseen));
    }
    fill(pending, pool);
    check(!pending.length, "Not enough distinct exam examples.");
  }

  select(slots, main);
  balanceLessons(selected, main, scope, mode, random);

  const handouts = Array.from({ length: reserve }, () => ({
    block: null, stratum: "vocabulary"
  }));
  select(handouts, revision);

  check(selected.length === count, "Incorrect exam length.");
  if (mode === "fresh") {
    check(
      selected.filter(item => item.unseen).length === status.unseen,
      "The available fresh examples changed during selection."
    );
  }

  return shuffle(selected.map(item => item.question), random);
}

export function createExam(bank, learning, options = {}) {
  const {
    mode = "syllabus", now = Date.now(), random = Math.random
  } = options;

  check(Object.hasOwn(EXAM_NAMES, mode), "Unknown exam mode.");

  const scope = normalizeScope(bank, options.scope ?? defaultScope(bank));
  const pools = examPools(bank, learning, scope, mode === "fresh" ? random : undefined);
  const status = availability(bank, learning, pools, scope)[mode];
  check(status.available, "This exam is not available in the selected scope.");

  const questions = selectExamQuestions(
    learning, pools[mode], scope, mode, status, random
  );
  const { activeIds } = pools.index;

  const exam = {
    mode,
    scope,
    revision: bank.revision,
    startedAt: eventTime(learning, now),
    completedAt: null,
    index: 0,
    items: questions.map(question => {
      const item = createQuestionItem(bank, question.id, { scope, activeIds, random });
      return { ...item, signature: examItemSignature(question, item) };
    }),
    responses: [],
    revealedAt: {}
  };

  if (mode === "fresh") {
    exam.unseen = status.unseen;
  }

  return exam;
}

export function answerExam(bank, learning, exam, index, answer, options = {}) {
  if (
    exam.completedAt !== null
    || exam.index !== index
    || exam.responses.length !== index
  ) {
    return { learning, exam };
  }

  const item = exam.items[index];
  validateAnswer(item, answer);
  const at = Math.max(
    eventTime(learning, options.now ?? Date.now()),
    exam.startedAt,
    exam.responses.at(-1)?.at ?? 0
  );

  return {
    learning: recordExposure(bank, learning, item, { feedback: false, now: at }),
    exam: { ...exam, responses: [...exam.responses, { answer, at }] }
  };
}

export function advanceExam(exam, now = Date.now()) {
  if (exam.completedAt !== null || exam.responses.length <= exam.index) {
    return exam;
  }
  if (exam.index < exam.items.length - 1) {
    return { ...exam, index: exam.index + 1 };
  }

  check(
    Number.isSafeInteger(now) && now >= 0 && now <= 8_640_000_000_000_000,
    "Invalid exam completion time."
  );
  return { ...exam, completedAt: Math.max(now, exam.responses.at(-1).at) };
}

export function scoreExam(exam) {
  check(
    exam.completedAt !== null && exam.responses.length === exam.items.length,
    "Only a completed exam can be scored."
  );

  const missed = [];
  let unknown = 0;

  exam.items.forEach((item, index) => {
    const { answer, at } = exam.responses[index];
    unknown += Number(answer === null);
    if (answer !== item.key) {
      missed.push({ id: item.id, index, answer, at });
    }
  });

  return {
    total: exam.items.length,
    correct: exam.items.length - missed.length,
    incorrect: missed.length - unknown,
    unknown,
    missed
  };
}

export function recordExamFeedback(bank, learning, exam, id, options = {}) {
  check(exam.completedAt !== null, "Finish the exam before revealing answers.");
  const index = exam.items.findIndex(item => item.id === id);
  check(index >= 0, "The question does not belong to this exam.");

  const at = Math.max(
    eventTime(learning, options.now ?? Date.now()),
    exam.completedAt,
    exam.revealedAt[id] ?? 0
  );
  const item = exam.items[index];

  return {
    learning: recordExposure(bank, learning, item, {
      now: at,
      feedback: true,
      introduce: bank.byId.get(id).answer === item.key,
      result: true,
      answer: exam.responses[index].answer
    }),
    exam: { ...exam, revealedAt: { ...exam.revealedAt, [id]: at } }
  };
}

export function mistakeReviewIds(bank, exam) {
  const examples = new Set();
  const ids = [];
  for (const { id } of scoreExam(exam).missed) {
    const { exampleId } = bank.byId.get(id);
    if (!examples.has(exampleId)) {
      examples.add(exampleId);
      ids.push(id);
    }
  }
  return ids;
}
