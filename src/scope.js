import syllabus from "./data/syllabus.json" with { type: "json" };

export const TOPICS = Object.fromEntries(
  Object.entries(syllabus.topics).map(([code, [name]]) => [code, name])
);

export const CATEGORIES = Object.values(TOPICS);

const indexes = new WeakMap();

function check(condition, message) {
  if (!condition) {
    throw new Error(`Curriculum: ${message}`);
  }
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function label(value, name) {
  check(typeof value === "string" && value.trim(), `Invalid ${name}.`);
  return value.trim();
}

function lessonList(value, known, name) {
  check(
    Array.isArray(value)
      && value.every(id => known.has(id))
      && new Set(value).size === value.length,
    `Invalid or repeated lesson in ${name}.`
  );
  return [...value].sort((a, b) => a - b);
}

function wordList(value, lex, name) {
  check(
    Array.isArray(value)
      && value.every(id => lex.has(id))
      && new Set(value).size === value.length,
    `Unknown or repeated lexical entry in ${name}.`
  );
  return new Set(value);
}

function readTopics(source) {
  check(object(source), "Missing topics.");

  const topics = Object.entries(source).map(([code, pair]) => {
    check(
      Object.hasOwn(TOPICS, code)
        && Array.isArray(pair)
        && pair.length === 2
        && TOPICS[code] === pair[0],
      `Invalid topic ${code}.`
    );

    return {
      code,
      value: label(pair[0], `${code} topic`),
      label: label(pair[1], `${code} short label`)
    };
  });

  check(
    topics.length === CATEGORIES.length
      && new Set(topics.map(topic => topic.value)).size === topics.length,
    "Incomplete or repeated topic list."
  );
  return topics;
}

export function readSyllabus(source, lex) {
  if (source === undefined) {
    source = {
      midterm: [1],
      final: [],
      topics: syllabus.topics,
      lessons: { 1: { label: "Practice", handout: [] } }
    };
  }

  check(object(source) && object(source.lessons), "Missing lessons.");
  const lessons = new Map();

  for (const [key, lesson] of Object.entries(source.lessons)) {
    const id = Number(key);
    check(
      Number.isSafeInteger(id) && id > 0 && String(id) === key && object(lesson),
      `Invalid lesson ${key}.`
    );

    const handout = wordList(lesson.handout, lex, `lesson ${id} handout`);
    const alsoCore = wordList(lesson.alsoCore ?? [], lex, `lesson ${id} alsoCore`);
    check(
      ![...alsoCore].some(word => handout.has(word)),
      `Lesson ${id} repeats a handout entry in alsoCore.`
    );

    lessons.set(id, {
      id,
      label: label(lesson.label, `lesson ${id} label`),
      handout,
      alsoCore
    });
  }

  const midterm = lessonList(source.midterm, lessons, "midterm");
  const final = lessonList(source.final, lessons, "final");

  check(!midterm.some(id => final.includes(id)), "A lesson belongs to both exams.");
  check(
    lessons.size > 0 && midterm.length + final.length === lessons.size,
    "Every lesson must belong to an exam."
  );

  return { midterm, final, lessons, topics: readTopics(source.topics) };
}

function vocabularyRank(question) {
  if (question.stimulus || question.passageId || question.exerciseKind === "context") {
    return 2;
  }
  return question.exerciseKind === "vocabulary" ? 0 : 1;
}

export function assignMembership(questions, curriculum) {
  const vocabulary = new Map();

  for (const question of questions) {
    const { id, lesson, tier, lexicalId, primaryTargetId } = question;
    check(curriculum.lessons.has(lesson), `${id}: unknown lesson ${lesson}.`);
    question.coreLessons = tier < 3 ? [lesson] : [];
    question.vocabularyLessons = [];

    if (!lexicalId || !primaryTargetId?.startsWith("lex:")) {
      continue;
    }

    const previous = vocabulary.get(lexicalId);
    const order = previous && (
      vocabularyRank(question) - vocabularyRank(previous)
      || tier - previous.tier
      || id.localeCompare(previous.id)
    );
    if (!previous || order < 0) {
      vocabulary.set(lexicalId, question);
    }
  }

  for (const { id, handout, alsoCore } of curriculum.lessons.values()) {
    for (const word of [...handout, ...alsoCore]) {
      const question = vocabulary.get(word);
      check(question, `Lesson ${id}: no assessment for ${word}.`);

      if (handout.has(word)) {
        question.vocabularyLessons.push(id);
      }
      if (!question.coreLessons.includes(id)) {
        question.coreLessons.push(id);
      }
    }
  }
}

export function allScope(bank, expansion = false) {
  return {
    lessons: [...bank.syllabus.lessons.keys()],
    vocabulary: [],
    expansion
  };
}

export function defaultScope(bank) {
  const { midterm, final } = bank.syllabus;
  if (!final.length) {
    return allScope(bank);
  }
  return { lessons: [...final], vocabulary: [...midterm], expansion: false };
}

export function normalizeScope(bank, value) {
  check(object(value), "A study scope is required.");
  const known = bank.syllabus.lessons;
  const lessons = lessonList(value.lessons, known, "study scope");
  const vocabulary = lessonList(value.vocabulary, known, "vocabulary revision")
    .filter(id => !lessons.includes(id));

  check(lessons.length + vocabulary.length > 0, "Choose at least one lesson.");
  check(typeof value.expansion === "boolean", "Invalid extra question setting.");
  return { lessons, vocabulary, expansion: value.expansion };
}

function filterQuestions(bank, scope, category) {
  const active = new Set(scope.lessons);
  const revision = new Set(scope.vocabulary);

  return bank.questions.filter(question => {
    if (category !== null && question.category !== category) {
      return false;
    }
    return (scope.expansion && active.has(question.lesson))
      || question.coreLessons.some(id => active.has(id))
      || question.vocabularyLessons.some(id => revision.has(id));
  });
}

export function getScope(bank, selection = allScope(bank), category = null) {
  return filterQuestions(bank, normalizeScope(bank, selection), category);
}

function indexQuestions(bank, questions) {
  const units = new Set();
  const examples = new Set();
  const byTarget = new Map();
  const byCategory = new Map();
  const activeIds = new Set();

  for (const question of questions) {
    activeIds.add(question.id);
    examples.add(question.exampleId);

    if (!byCategory.has(question.category)) {
      byCategory.set(question.category, []);
    }
    byCategory.get(question.category).push(question);

    const target = bank.targets.get(question.primaryTargetId);
    if (!target) {
      continue;
    }

    units.add(target.unitId);
    if (!byTarget.has(target.id)) {
      byTarget.set(target.id, new Set());
    }
    byTarget.get(target.id).add(question.exampleId);
  }

  const spacing = { targets: byTarget.size, examples: examples.size };
  for (const id of examples) {
    if (bank.examples.get(id).primaryTargetId === null) {
      spacing.targets += 1;
    }
  }

  return { questions, units, examples, byTarget, byCategory, activeIds, spacing };
}

export function scopeIndex(bank, selection, category = null) {
  const scope = normalizeScope(bank, selection);
  const key = `${scope.lessons}|${scope.vocabulary}|${scope.expansion}`;
  let cached = indexes.get(bank);

  if (cached?.key !== key) {
    const questions = filterQuestions(bank, scope, null);
    cached = { key, full: indexQuestions(bank, questions), topics: new Map() };
    indexes.set(bank, cached);
  }

  if (category === null) {
    return cached.full;
  }

  if (!cached.topics.has(category)) {
    const questions = cached.full.byCategory.get(category) ?? [];
    cached.topics.set(category, indexQuestions(bank, questions));
  }

  return cached.topics.get(category);
}
