import { normalizeReadings } from "./readings.js";
import {
  TOPICS, allScope, assignMembership, getScope, readSyllabus
} from "./scope.js";

export { CATEGORIES, getScope } from "./scope.js";

const EXAM_STRATA = [
  "vocabulary",
  "particles-identity",
  "present-forms",
  "past-forms",
  "contextual-application",
  "reading",
  "numbers",
  "time",
  "shopping"
];

const RULE_TEMPLATES = ["present", "past", "completion", "custom"];
const CUSTOM_KINDS = ["foundation", "usage", "context", "reading"];
const VOWELS = [..."ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"];
const PLACEHOLDERS = [
  "ko", "meaning", "stem", "vowel", "answer", "prefix", "result"
];

const MARKERS = {
  "==": "inspect",
  "++": "add",
  "~~": "remove"
};

const KOREAN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/gu;

const GROUP_FIELDS = [
  "template", "rule", "category", "tier", "direction", "kind", "exam",
  "distractors", "contracted", "requires", "presentation", "feedback",
  "lesson", "pool", "contrasts", "evidence", "items"
];

const ITEM_FIELDS = [
  "data", "tier", "prompt", "note", "requires", "example", "accepted",
  "work", "distractors", "contracted", "target", "kind", "coverage",
  "exam", "passage", "explanation", "choices", "choiceLex", "choiceGloss",
  "meaningRefs", "presentation", "feedback", "pool", "choiceRefs",
  "stimulus", "contrasts", "evidence"
];

const RULE_FIELDS = [
  "kind", "label", "template", "family", "teach", "work", "requires",
  "answer", "instruction", "presentation", "feedback", "contrasts", "evidence"
];

function check(condition, message) {
  if (!condition) {
    throw new Error(`Question bank: ${message}`);
  }
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fields(value, allowed, label) {
  check(object(value), `${label} must be an object.`);
  for (const key of Object.keys(value)) {
    check(allowed.includes(key), `${label} has an unknown field: ${key}.`);
  }
}

function identifier(value, label) {
  check(
    typeof value === "string"
      && /^[a-z][a-z0-9]*(?:[-.][a-z0-9]+)*$/.test(value)
      && !["constructor", "prototype"].includes(value),
    `${label} has an invalid identifier.`
  );
  return value;
}

function exampleIdentifier(value, label) {
  check(
    typeof value === "string"
      && /^[a-z][a-z0-9:._-]*$/.test(value)
      && !["constructor", "prototype"].includes(value),
    `${label} has an invalid example identity.`
  );
  return value;
}

function asciiPunctuation(value) {
  return value
    .replace(/[\u2018\u2019]/gu, "'")
    .replace(/[\u201c\u201d]/gu, '"')
    .replace(/\u00ab\s*|\s*\u00bb/gu, '"')
    .replace(/[\u2010-\u2015]/gu, "-")
    .replace(/\u2026/gu, "...")
    .replace(/\u00b7/gu, "-");
}

function text(value, label) {
  const parts = Array.isArray(value) ? value : [value];
  check(
    parts.length && parts.every(part => typeof part === "string" && part.trim()),
    `${label} must contain nonempty text.`
  );

  const joined = parts.join(" ").replace(/[ \t]*\n[ \t]*/g, "\n").trim();
  return asciiPunctuation(joined);
}

function plainText(value, label) {
  const result = text(value, label);
  check(
    !/==|\+\+|~~|(^|\n)\s*>/u.test(result),
    `${label} must not contain explanation markers.`
  );
  return result;
}

function strings(value, label) {
  if (value === undefined) {
    return [];
  }

  check(
    Array.isArray(value)
      && value.every(item => typeof item === "string" && item.trim()),
    `${label} must be an array of nonempty strings.`
  );
  return [...value];
}

function unique(values) {
  return [...new Set(values.filter(value => value != null && value !== ""))];
}

function distinct(values, label) {
  check(new Set(values).size === values.length, `${label} has duplicate entries.`);
  return values;
}

function paragraphs(...parts) {
  return parts.filter(Boolean).join("\n\n");
}

function references(value, label) {
  if (value === undefined) {
    return { units: [], examples: [] };
  }

  fields(value, ["units", "examples"], label);
  return {
    units: unique(strings(value.units, `${label} units`)),
    examples: unique(strings(value.examples, `${label} examples`))
  };
}

function mergeReferences(...sources) {
  const present = sources.filter(Boolean);
  return {
    units: unique(present.flatMap(source => source.units)),
    examples: unique(present.flatMap(source => source.examples))
  };
}

function referencesFor(row, name) {
  return mergeReferences(
    row.rule?.[name],
    references(row.group[name], `${row.id} group ${name}`),
    references(row.item[name], `${row.id} ${name}`)
  );
}

function explanationLine(line, label) {
  const demonstration = line.startsWith("> ");
  const content = demonstration ? line.slice(2) : line;
  const parts = [];
  let marker = null;
  let start = 0;

  check(
    content.trim() && !content.startsWith(">"),
    `${label}: invalid demonstration line.`
  );

  for (const chunk of content.split(/(==|\+\+|~~)/u)) {
    if (!Object.hasOwn(MARKERS, chunk)) {
      if (chunk) {
        parts.push({ kind: marker ? MARKERS[marker] : "text", text: chunk });
      }
    } else if (marker === null) {
      marker = chunk;
      start = parts.length;
    } else {
      check(marker === chunk, `${label}: explanation markers cannot be nested.`);
      check(
        parts.length > start && parts.at(-1).text.trim(),
        `${label}: an explanation marker cannot be empty.`
      );
      marker = null;
    }
  }

  check(marker === null, `${label}: an explanation marker is not closed.`);
  return { demonstration, parts };
}

export function parseExplanation(value, label = "Explanation") {
  check(typeof value === "string", `${label} must be text.`);
  return value.split(/\r?\n/u)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => explanationLine(line, label));
}

function teachingText(value, label, placeholders = false) {
  const result = text(value, label);
  parseExplanation(result, label);

  const remainder = result.replace(/\{([^{}]+)\}/g, (match, key) => {
    check(
      placeholders && PLACEHOLDERS.includes(key),
      `${label}: unsupported placeholder ${match}.`
    );
    return "";
  });

  check(!/[{}]/u.test(remainder), `${label}: invalid placeholder.`);
  return result;
}

function highlightedForm(value, label) {
  check(typeof value === "string", `${label} must be a string.`);
  const result = value.trim();
  const match = /^([^+\r\n]*)\+\+([^+\r\n]+)\+\+([^+\r\n]*)$/u.exec(result);

  check(
    match && match[2].trim(),
    `${label} must contain exactly one nonempty ++...++ span.`
  );

  const answer = plainText(match[1] + match[2] + match[3], label);
  check(!/[{}]/u.test(answer), `${label} cannot contain placeholders.`);
  parseExplanation(result, label);
  return { answer, result };
}

export function fingerprint(source) {
  const serialized = JSON.stringify(source, (_, value) => {
    if (!object(value)) {
      return value;
    }
    return Object.fromEntries(
      Object.keys(value).sort().map(key => [key, value[key]])
    );
  });

  let hash = 14695981039346656037n;
  for (const character of serialized) {
    hash ^= BigInt(character.codePointAt(0));
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }

  return hash.toString(16).padStart(16, "0");
}

function readLex(source) {
  check(object(source), "lex must be an object.");
  const lex = new Map();

  for (const [id, value] of Object.entries(source)) {
    identifier(id, "Lexical entry");
    check(Array.isArray(value) && value.length === 2, `Invalid lex entry ${id}.`);

    lex.set(id, {
      id,
      ko: plainText(value[0], `${id} Korean`),
      meaning: plainText(value[1], `${id} meaning`)
    });
  }

  return lex;
}

function readEvidence(value, id) {
  if (value === undefined) {
    return [];
  }

  const names = distinct(strings(value, `${id} evidence`), `${id} evidence`);
  check(names.length >= 2, `${id}: define at least two evidence groups.`);

  return names.map(name => identifier(name, `${id} evidence group`));
}

function readRules(source) {
  check(object(source), "rules must be an object.");
  const rules = new Map();

  for (const [id, value] of Object.entries(source)) {
    identifier(id, "Rule");
    fields(value, RULE_FIELDS, id);

    const kind = value.kind ?? "grammar";
    const form = value.template === "present" || value.template === "past";

    check(
      ["foundation", "grammar", "usage"].includes(kind),
      `${id}: invalid kind.`
    );
    check(RULE_TEMPLATES.includes(value.template), `${id}: invalid rule template.`);

    const rule = {
      id,
      kind,
      template: value.template,
      label: plainText(value.label, `${id} label`),
      teach: teachingText(value.teach, `${id} teaching explanation`, form),
      work: value.work === undefined
        ? ""
        : teachingText(value.work, `${id} worked template`, form),
      family: value.family ?? null,
      requires: unique(strings(value.requires, `${id} prerequisites`)),
      presentation: references(value.presentation, `${id} presentation`),
      feedback: references(value.feedback, `${id} feedback`),
      contrasts: strings(value.contrasts, `${id} contrasts`),
      evidence: readEvidence(value.evidence, id)
    };

    if (rule.family !== null) {
      identifier(rule.family, `${id} family`);
    }

    if (rule.template === "completion") {
      rule.answer = plainText(value.answer, `${id} answer`);
      rule.instruction = plainText(value.instruction, `${id} instruction`);
    } else {
      check(
        value.answer === undefined && value.instruction === undefined,
        `${id}: answer and instruction belong to completion rules.`
      );
    }

    check(!form || rule.work, `${id}: missing worked template.`);
    check(form || !rule.work, `${id}: worked templates require a conjugation.`);
    rules.set(id, rule);
  }

  return rules;
}

function readPassages(source) {
  check(object(source), "passages must be an object.");
  return new Map(Object.entries(source).map(([id, value]) => {
    identifier(id, "Passage");
    return [id, plainText(value, `Passage ${id}`)];
  }));
}

function readPool(value, label) {
  const values = strings(value, label).map(item => plainText(item, label));
  check(values.length, `${label} must not be empty.`);
  return distinct(values, label);
}

function readPools(source = {}) {
  check(object(source), "pools must be an object.");
  return new Map(Object.entries(source).map(([id, value]) => {
    identifier(id, "Pool");
    return [id, readPool(value, `Pool ${id}`)];
  }));
}

function poolFor(value, pools, label) {
  if (value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return readPool(value, label);
  }

  check(pools.has(value), `${label}: unknown pool ${value}.`);
  return pools.get(value);
}

function readRows(groups, rules, pools) {
  check(Array.isArray(groups) && groups.length, "groups must not be empty.");
  const rows = [];
  const ids = new Set();

  for (const [index, group] of groups.entries()) {
    const label = `Group ${index + 1}`;
    fields(group, GROUP_FIELDS, label);

    const hasRule = group.rule !== undefined;
    check(
      hasRule !== (group.template !== undefined),
      `${label}: supply either rule or template.`
    );

    const rule = hasRule ? rules.get(group.rule) : null;
    check(!hasRule || rule, `${label}: unknown rule ${group.rule}.`);

    const template = rule?.template ?? group.template;
    check(
      rule || template === "vocabulary" || template === "custom",
      `${label}: unknown template or missing rule.`
    );
    check(
      object(group.items) && Object.keys(group.items).length,
      `${label}: items must not be empty.`
    );

    const lesson = group.lesson ?? 1;
    check(
      Number.isSafeInteger(lesson) && lesson > 0,
      `${label}: invalid lesson.`
    );

    const groupPool = poolFor(group.pool, pools, label);

    for (const [id, raw] of Object.entries(group.items)) {
      check(
        /^[a-z]{2}\d{3}$/.test(id) && !ids.has(id),
        `Invalid or duplicate question ID: ${id}.`
      );

      const item = typeof raw === "string" && template === "vocabulary"
        ? { data: [raw] }
        : Array.isArray(raw) ? { data: raw } : raw;

      fields(item, ITEM_FIELDS, id);
      const pool = item.pool === undefined
        ? groupPool : poolFor(item.pool, pools, id);

      ids.add(id);
      rows.push({ id, group, item, template, rule, lesson, pool });
    }
  }

  return rows;
}

function lexEntry(lex, id, label) {
  const entry = lex.get(id);
  check(entry, `${label}: unknown lexical entry ${id}.`);
  return entry;
}

function tuple(row, length, pooled = false) {
  const data = row.item.data;
  check(
    Array.isArray(data) && (pooled ? data.length >= length : data.length === length),
    `${row.id}: expected ${pooled ? "at least " : ""}${length} tuple fields.`
  );
  return data;
}

function isConjugation(row) {
  return row.template === "present" || row.template === "past";
}

function collectForms(rows, lex) {
  const forms = new Map();

  for (const row of rows) {
    if (!isConjugation(row)) {
      continue;
    }

    const [base, authored] = tuple(row, 2, true);
    const entry = lexEntry(lex, base, row.id);
    check(entry.ko.endsWith("다"), `${row.id}: base must end in 다.`);

    const key = `${base}:${row.template}`;
    const previous = forms.get(key);
    const form = highlightedForm(authored, `${row.id} correct form`);
    const alternatives = strings(row.item.accepted, `${row.id} accepted forms`)
      .map(value => plainText(value, `${row.id} accepted form`));

    check(
      !previous || (
        previous.answer === form.answer
        && previous.result === form.result
        && previous.ruleId === row.rule.id
      ),
      `${row.id}: contradictory definition of ${key}.`
    );

    forms.set(key, {
      ...form,
      ruleId: row.rule.id,
      alternatives: unique([...(previous?.alternatives ?? []), ...alternatives])
    });
  }

  return forms;
}

function stemData(entry, form) {
  const stem = entry.ko.slice(0, -1);
  const code = stem.charCodeAt(stem.length - 1) - 0xac00;
  check(code >= 0 && code < 11172, `${entry.id}: unsupported stem spelling.`);

  return {
    ko: entry.ko,
    meaning: entry.meaning,
    stem,
    vowel: VOWELS[Math.floor((code % 588) / 28)],
    answer: form.answer,
    result: form.result,
    prefix: entry.ko.endsWith("하다") ? entry.ko.slice(0, -2) : null
  };
}

function format(pattern, values, label) {
  return pattern.replace(/\{([^{}]+)\}/g, (_, key) => {
    check(
      Object.hasOwn(values, key) && values[key] !== null,
      `${label}: unavailable placeholder {${key}}.`
    );
    return values[key];
  });
}

function formExplanation(row, entry, form) {
  const values = stemData(entry, form);
  const pattern = row.item.work === undefined
    ? row.rule.work
    : teachingText(row.item.work, `${row.id} worked explanation`, true);

  check(
    pattern.includes("{result}"),
    `${row.id}: the worked template must include {result}.`
  );

  const worked = format(pattern, values, row.id);
  const teach = format(row.rule.teach, values, row.id);
  const demonstration = parseExplanation(worked, row.id)
    .findLast(line => line.demonstration);

  check(demonstration, `${row.id}: a form needs a visual demonstration.`);

  const result = demonstration.parts.map(part => part.text).join("")
    .split("→").at(-1).trim().replace(/\.$/u, "");

  check(
    result === form.answer,
    `${row.id}: the demonstration disagrees with the answer.`
  );

  return paragraphs(teach, worked, `Meaning: "${entry.meaning}".`);
}

function withPool(row, values) {
  distinct(values, `${row.id} choices`);
  return unique([...values, ...row.pool]);
}

function vocabulary(row, context) {
  const refs = withPool(row, tuple(row, 1, true));
  const direction = row.group.direction;

  check(["en-ko", "ko-en"].includes(direction), `${row.id}: invalid direction.`);

  const entries = refs.map(id => lexEntry(context.lex, id, row.id));
  const correct = entries[0];
  const options = entries.map(entry => {
    return direction === "en-ko" ? entry.ko : entry.meaning;
  });

  return {
    prompt: direction === "en-ko"
      ? `Which expression means "${correct.meaning}"?`
      : `What does ${correct.ko} mean?`,
    options,
    explanation: "",
    primaryTargetId: `lex:${correct.id}:${direction}`,
    lexicalId: correct.id,
    exampleId: `vocabulary:${correct.id}:${direction}`,
    exerciseKind: "vocabulary",
    optionLex: Object.fromEntries(options.map((option, index) => {
      return [option, entries[index].id];
    }))
  };
}

function conjugation(row, context) {
  const [base, , ...raw] = tuple(row, 2, true);
  const entry = lexEntry(context.lex, base, row.id);
  const contracted = row.item.contracted ?? row.group.contracted ?? false;
  const form = context.forms.get(`${base}:${row.template}`);

  const options = withPool(row, [
    form.answer, ...raw.map(value => plainText(value, `${row.id} distractor`))
  ]);

  check(typeof contracted === "boolean", `${row.id}: invalid contracted flag.`);

  const prompt = row.item.prompt === undefined
    ? "" : plainText(row.item.prompt, `${row.id} prompt`);
  const qualified = contracted && (!prompt || /\bcontracted\b/i.test(prompt));

  check(
    qualified || options.slice(1).every(value => !form.alternatives.includes(value)),
    `${row.id}: a valid alternative is offered as an incorrect answer.`
  );

  const style = contracted ? "contracted polite" : "polite";
  return {
    prompt: `Choose the ${style} ${row.template} form of ${entry.ko}.`,
    options,
    explanation: formExplanation(row, entry, form),
    primaryTargetId: row.rule.id,
    lexicalId: base,
    exampleId: `conjugation:${base}:${row.template}`,
    exerciseKind: "conjugation",
    optionLex: {}
  };
}

function completion(row) {
  const [example, sentence, worked] = tuple(row, 3);
  identifier(example, `${row.id} example`);

  const distractors = strings(
    row.item.distractors ?? row.group.distractors, `${row.id} distractors`
  ).map(value => plainText(value, `${row.id} distractor`));

  return {
    prompt: `${row.rule.instruction}: ${plainText(sentence, row.id)}`,
    options: withPool(row, [row.rule.answer, ...distractors]),
    explanation: paragraphs(
      row.rule.teach, teachingText(worked, `${row.id} worked explanation`)
    ),
    primaryTargetId: row.rule.id,
    lexicalId: null,
    exampleId: `completion:${row.rule.id}:${example}`,
    exerciseKind: "particle",
    optionLex: {}
  };
}

function optionMap(value, options, label, read) {
  if (value === undefined) {
    return {};
  }

  check(
    Array.isArray(value) && value.length === options.length,
    `${label} must match the choices.`
  );

  return Object.fromEntries(options.flatMap((option, index) => {
    return value[index] === null ? [] : [[option, read(value[index])]];
  }));
}

function custom(row, context) {
  const { id, item, group, rule } = row;
  check(item.data === undefined, `${id}: custom items use named fields.`);

  const authored = strings(item.choices, `${id} choices`)
    .map(value => plainText(value, `${id} choice`));
  check(authored.length, `${id}: a correct answer is required.`);

  const options = withPool(row, authored);
  const targetId = Object.hasOwn(item, "target") ? item.target : rule?.id ?? null;
  const kind = item.kind ?? group.kind
    ?? (rule?.kind === "foundation" ? "foundation" : rule ? "usage" : "context");

  check(CUSTOM_KINDS.includes(kind), `${id}: invalid custom kind.`);

  const meaningRefs = unique(strings(item.meaningRefs, `${id} meaning references`));
  meaningRefs.forEach(key => lexEntry(context.lex, key, id));

  const optionLex = optionMap(
    item.choiceLex, authored, `${id} choiceLex`,
    key => lexEntry(context.lex, key, id).id
  );

  const optionGloss = optionMap(
    item.choiceGloss, authored, `${id} choiceGloss`,
    value => {
      check(typeof value === "string", `${id}: a choice gloss must be text.`);
      return plainText(value, `${id} choice gloss`);
    }
  );

  for (const option of Object.keys(optionGloss)) {
    check(
      !Object.hasOwn(optionLex, option),
      `${id}: a choice cannot have both a lexical entry and a gloss.`
    );
  }

  const explanation = item.explanation === undefined
    ? "" : teachingText(item.explanation, `${id} explanation`);

  return {
    prompt: plainText(item.prompt, `${id} prompt`),
    options,
    explanation: paragraphs(rule?.teach, explanation),
    meaningRefs,
    primaryTargetId: targetId,
    lexicalId: null,
    exampleId: `custom:${item.passage ?? id}:${id}`,
    exerciseKind: kind,
    optionLex,
    optionGloss
  };
}

function ruleTargets(rules) {
  return new Map([...rules.values()].map(rule => [rule.id, {
    id: rule.id,
    kind: rule.kind,
    label: rule.label,
    unitId: rule.id,
    lexicalId: null,
    direction: null,
    family: rule.family,
    category: null,
    questionIds: [],
    exampleIds: new Set(),
    evidence: new Map(rule.evidence.map(name => [name, new Set()]))
  }]));
}

function targetFor(id, context) {
  if (id === null) {
    return null;
  }

  check(typeof id === "string", "A primary target must be an ID or null.");
  if (context.targets.has(id)) {
    return context.targets.get(id);
  }

  const match = /^lex:([^:]+):(en-ko|ko-en)$/.exec(id);
  check(match, `Unknown learning target ${id}.`);

  const entry = lexEntry(context.lex, match[1], id);
  const target = {
    id,
    kind: "lexical",
    label: `${entry.ko} (${entry.meaning})`,
    unitId: `lex:${entry.id}`,
    lexicalId: entry.id,
    direction: match[2],
    family: null,
    category: null,
    questionIds: [],
    exampleIds: new Set(),
    evidence: new Map()
  };

  context.targets.set(id, target);
  return target;
}

function categoryFor(row) {
  const fallback = isConjugation(row)
    ? "forms" : row.template === "completion" ? "grammar" : null;
  const code = row.group.category ?? fallback;

  check(Object.hasOwn(TOPICS, code), `${row.id}: missing or invalid category.`);
  return TOPICS[code];
}

function stratumFor(row, body, target) {
  const authored = row.item.exam ?? row.group.exam;

  if (authored !== undefined) {
    check(EXAM_STRATA.includes(authored), `${row.id}: invalid exam stratum.`);
    return authored;
  }
  if (isConjugation(row)) {
    return `${row.template}-forms`;
  }
  if (row.template === "completion") {
    return "particles-identity";
  }
  if (body.exerciseKind === "reading") {
    return "reading";
  }
  if (target?.kind === "lexical") {
    return "vocabulary";
  }
  if (body.exerciseKind === "foundation") {
    return categoryFor(row) === TOPICS.grammar
      ? "particles-identity" : "present-forms";
  }

  return "contextual-application";
}

function requirement(value, context, label) {
  if (value.startsWith("lex:")) {
    lexEntry(context.lex, value.slice(4), label);
  } else {
    check(context.rules.has(value), `${label}: unknown prerequisite ${value}.`);
  }
  return value;
}

function prerequisitesFor(row, targetId, context) {
  return unique([
    ...(row.rule?.requires ?? []),
    ...(context.rules.get(targetId)?.requires ?? []),
    ...strings(row.group.requires, `${row.id} group prerequisites`),
    ...strings(row.item.requires, `${row.id} prerequisites`)
  ]).map(value => requirement(value, context, row.id));
}

function contrastsFor(row, body, context) {
  const { id, item, group, rule } = row;
  const raw = item.contrasts ?? group.contrasts ?? rule?.contrasts;
  const values = strings(raw, `${id} contrasts`);

  check(values.length <= 3, `${id}: at most three contrasts can be required.`);

  const result = values.map(value => {
    let option;

    if (row.template === "vocabulary") {
      const entry = lexEntry(context.lex, value, id);
      option = group.direction === "en-ko" ? entry.ko : entry.meaning;
      check(
        body.optionLex[option] === value,
        `${id}: contrast ${value} is not in the vocabulary choices.`
      );
    } else {
      option = plainText(value, `${id} contrast`);
    }

    check(
      body.options.includes(option) && option !== body.options[0],
      `${id}: contrast ${option} must be an incorrect candidate.`
    );

    return option;
  });

  return distinct(result, `${id} contrasts`);
}

function validateQuestion(row, body) {
  const { id, item, template } = row;
  const tier = item.tier ?? row.group.tier ?? 1;

  check(Number.isInteger(tier) && tier >= 1 && tier <= 3, `${id}: invalid tier.`);
  check(
    body.options.length >= 4 && new Set(body.options).size === body.options.length,
    `${id}: at least four distinct answer choices are required.`
  );

  if (template !== "custom") {
    for (const name of [
      "target", "meaningRefs", "choiceLex", "choiceGloss", "choices", "explanation"
    ]) {
      check(item[name] === undefined, `${id}: ${name} belongs to custom items.`);
    }
  }

  check(
    isConjugation(row) || item.accepted === undefined,
    `${id}: accepted forms belong to conjugation items.`
  );
  check(
    isConjugation(row) || item.work === undefined,
    `${id}: worked templates belong to conjugation items.`
  );
  check(
    template === "completion" || item.distractors === undefined,
    `${id}: distractors belong to completion items.`
  );

  return tier;
}

function readStimulus(value, id) {
  if (value === undefined) {
    return null;
  }

  const label = `${id} stimulus`;
  check(object(value), `${label} must be an object.`);
  const { type } = value;

  if (type === "clock" || type === "digital") {
    fields(value, ["type", "hour", "minute"], label);
    const { hour, minute } = value;

    check(
      Number.isInteger(hour) && hour >= 0 && hour < 24
        && Number.isInteger(minute) && minute >= 0 && minute < 60,
      `${label}: invalid clock time.`
    );

    return { type, hour, minute };
  }

  if (type === "flag") {
    fields(value, ["type", "country"], label);
    return { type, country: identifier(value.country, label) };
  }

  if (type === "position") {
    fields(value, ["type", "subject", "reference", "relation"], label);
    const relations = [
      "left", "right", "above", "below", "inside", "outside", "in-front", "behind"
    ];

    check(relations.includes(value.relation), `${label}: invalid relation.`);
    const subject = plainText(value.subject, label);
    const reference = plainText(value.reference, label);

    check(subject !== reference, `${label}: objects must be distinguishable.`);
    return { type, subject, reference, relation: value.relation };
  }

  check(
    ["calendar", "schedule", "directory", "menu", "receipt", "prices"].includes(type),
    `${label}: unsupported type ${type}.`
  );

  fields(value, ["type", "title", "headings", "rows"], label);
  const title = value.title === undefined ? "" : plainText(value.title, label);
  const headings = strings(value.headings, label).map(item => plainText(item, label));

  check(headings.length, `${label}: column headings are required.`);
  check(Array.isArray(value.rows) && value.rows.length, `${label}: no rows.`);

  const rows = value.rows.map(row => {
    check(
      Array.isArray(row) && row.length === headings.length,
      `${label}: column count does not match the headings.`
    );
    return row.map(cell => cell === "" ? "" : plainText(cell, label));
  });

  return { type, title, headings, rows };
}

export function stimulusTexts(stimulus) {
  if (!stimulus) {
    return [];
  }
  if (stimulus.type === "position") {
    return [stimulus.subject, stimulus.reference];
  }
  return stimulus.rows
    ? [stimulus.title, ...stimulus.headings, ...stimulus.rows.flat()]
    : [];
}

function questionText(row, body, context) {
  const { id, item } = row;
  const passageId = item.passage ?? null;

  check(
    passageId === null || context.passages.has(passageId),
    `${id}: unknown passage ${passageId}.`
  );

  const instruction = item.prompt === undefined
    ? body.prompt : plainText(item.prompt, `${id} prompt`);
  const note = item.note === undefined ? "" : teachingText(item.note, `${id} note`);
  const explanation = paragraphs(body.explanation, note);
  const passage = passageId === null ? "" : context.passages.get(passageId);

  parseExplanation(explanation, `${id} generated explanation`);

  return {
    passageId,
    passage,
    instruction,
    prompt: passage ? `${passage}\n${instruction}` : instruction,
    explanation,
    stimulus: readStimulus(item.stimulus, id)
  };
}

function normalizeQuestion(row, context) {
  const builders = {
    vocabulary,
    present: conjugation,
    past: conjugation,
    completion,
    custom
  };

  const body = builders[row.template](row, context);
  const target = targetFor(body.primaryTargetId, context);
  const tier = validateQuestion(row, body);
  const copy = questionText(row, body, context);
  const lexicalId = body.lexicalId ?? target?.lexicalId ?? null;
  const meaningRefs = body.meaningRefs ?? [];
  const exampleId = exampleIdentifier(row.item.example ?? body.exampleId, row.id);
  const evidence = row.item.evidence ?? row.group.evidence ?? null;
  const presentation = referencesFor(row, "presentation");
  const feedback = referencesFor(row, "feedback");

  check(
    evidence === null || target?.evidence.has(evidence),
    `${row.id}: unknown evidence group ${evidence}.`
  );

  return {
    id: row.id,
    lesson: row.lesson,
    category: categoryFor(row),
    tier,
    ...copy,
    options: body.options,
    answer: body.options[0],
    contrasts: contrastsFor(row, body, context),
    primaryTargetId: body.primaryTargetId,
    exampleId,
    evidence,
    prerequisites: prerequisitesFor(row, body.primaryTargetId, context),
    exerciseKind: body.exerciseKind,
    examStratum: stratumFor(row, body, target),
    lexicalId,
    meaningRefs,
    optionLex: body.optionLex,
    optionGloss: body.optionGloss ?? {},
    optionPresentation: {},
    optionFeedback: {},
    presentationUnits: unique([target?.unitId, ...presentation.units]),
    presentationExamples: unique([exampleId, ...presentation.examples]),
    feedbackUnits: unique([
      lexicalId ? `lex:${lexicalId}` : null,
      ...meaningRefs.map(id => `lex:${id}`),
      ...feedback.units
    ]),
    feedbackExamples: [...feedback.examples],
    coverageKeys: unique([
      target?.unitId,
      target?.family,
      lexicalId ? `base:${lexicalId}` : null,
      copy.passageId ? `passage:${copy.passageId}` : null,
      ...strings(row.item.coverage, `${row.id} coverage`)
    ])
  };
}

function append(map, key, value) {
  if (!map.has(key)) {
    map.set(key, []);
  }
  map.get(key).push(value);
}

function indexQuestions(questions, targets) {
  const units = new Map();
  const examples = new Map();
  const byAnswer = new Map();
  const byLex = new Map();

  for (const question of questions) {
    const { id, exampleId, primaryTargetId, evidence } = question;

    append(byAnswer, question.answer, question);
    if (question.lexicalId) {
      append(byLex, question.lexicalId, question);
    }

    if (!examples.has(exampleId)) {
      examples.set(exampleId, {
        id: exampleId,
        primaryTargetId,
        evidence,
        questionIds: []
      });
    }

    const example = examples.get(exampleId);
    check(
      example.primaryTargetId === primaryTargetId,
      `${id}: one example cannot represent different primary targets.`
    );
    check(
      example.evidence === evidence,
      `${id}: conflicting evidence groups for ${exampleId}.`
    );
    example.questionIds.push(id);

    const target = targets.get(primaryTargetId);
    if (!target) {
      continue;
    }

    target.category ??= question.category;
    target.questionIds.push(id);
    target.exampleIds.add(exampleId);

    if (evidence !== null) {
      target.evidence.get(evidence).add(exampleId);
    }

    if (!units.has(target.unitId)) {
      units.set(target.unitId, {
        id: target.unitId,
        kind: target.kind,
        label: target.label,
        category: target.category,
        targetIds: [],
        questionIds: []
      });
    }

    const unit = units.get(target.unitId);
    if (!unit.targetIds.includes(target.id)) {
      unit.targetIds.push(target.id);
    }
    unit.questionIds.push(id);
  }

  return { units, examples, byAnswer, byLex };
}

function validateEvidence(bank) {
  for (const target of bank.targets.values()) {
    if (!target.evidence.size) {
      continue;
    }

    const questions = target.questionIds.map(id => bank.byId.get(id));
    const core = questions.filter(question => question.coreLessons.length);

    for (const [name, examples] of target.evidence) {
      check(
        examples.size,
        `${target.id}: no examples for evidence group ${name}.`
      );
      check(
        !core.length || core.some(question => examples.has(question.exampleId)),
        `${target.id}: evidence group ${name} requires extra material.`
      );
    }
  }
}

function formIndex(rows, bank, forms) {
  const spellings = new Map();
  const examples = new Set();

  for (const row of rows) {
    if (!isConjugation(row)) {
      continue;
    }

    const question = bank.byId.get(row.id);
    const form = forms.get(`${question.lexicalId}:${row.template}`);
    examples.add(question.exampleId);

    for (const spelling of [form.answer, ...form.alternatives]) {
      if (!spellings.has(spelling)) {
        spellings.set(spelling, new Set());
      }
      spellings.get(spelling).add(question.exampleId);
    }
  }

  return { spellings, examples };
}

function displayedForms(text, spellings) {
  const found = new Set();

  for (const token of text.match(KOREAN) ?? []) {
    const matches = spellings.get(token);
    if (matches) {
      for (const id of matches) {
        found.add(id);
      }
    }
  }

  return found;
}

function attachOptionReferences(row, question, forms) {
  const refs = row.item.choiceRefs ?? {};
  check(object(refs), `${row.id}: choiceRefs must be keyed by choice text.`);

  for (const option of Object.keys(refs)) {
    check(
      question.options.includes(option),
      `${row.id}: reference to unknown option ${option}.`
    );
  }

  const shown = [];
  const revealed = [];
  const optionForms = new Set();

  for (const option of question.options) {
    const authored = Object.hasOwn(refs, option) ? refs[option] : {};
    fields(authored, ["presentation", "feedback"], `${row.id} choiceRefs`);

    const lexicalId = Object.hasOwn(question.optionLex, option)
      ? question.optionLex[option] : null;
    const matches = displayedForms(option, forms.spellings);

    for (const id of matches) {
      optionForms.add(id);
    }

    const presentation = mergeReferences(
      references(authored.presentation, `${row.id} choice presentation`),
      { units: [], examples: [...matches] }
    );

    const feedback = mergeReferences(
      references(authored.feedback, `${row.id} choice feedback`),
      { units: lexicalId ? [`lex:${lexicalId}`] : [], examples: [] }
    );

    if (presentation.units.length || presentation.examples.length) {
      shown.push([option, presentation]);
    }
    if (feedback.units.length || feedback.examples.length) {
      revealed.push([option, feedback]);
    }
  }

  question.optionPresentation = Object.fromEntries(shown);
  question.optionFeedback = Object.fromEntries(revealed);

  return optionForms;
}

function attachExposureReferences(rows, bank, forms) {
  const index = formIndex(rows, bank, forms);

  for (const row of rows) {
    const question = bank.byId.get(row.id);
    const optionForms = attachOptionReferences(row, question, index);
    const prompt = [
      question.prompt,
      ...stimulusTexts(question.stimulus)
    ].join("\n");

    const visible = displayedForms(prompt, index.spellings);
    const explanation = question.explanation.replace(/==|\+\+|~~/gu, "");
    const demonstrated = displayedForms(explanation, index.spellings);

    const authored = question.presentationExamples.filter(id => {
      return id === question.exampleId
        || !index.examples.has(id)
        || !optionForms.has(id)
        || visible.has(id);
    });

    question.presentationExamples = unique([...authored, ...visible]);
    question.feedbackExamples = unique([
      ...question.feedbackExamples,
      ...demonstrated
    ]);
  }
}

export function exposureReferences(question, options = {}) {
  const { choices = [], feedback = false, result = false, answer } = options;
  check(!result || feedback, "Result feedback requires a revealed answer.");

  const sources = [{
    units: question.presentationUnits,
    examples: question.presentationExamples
  }];

  if (feedback) {
    sources.push({
      units: question.feedbackUnits,
      examples: question.feedbackExamples
    });
  }

  for (const option of choices) {
    check(question.options.includes(option), `${question.id}: unknown choice.`);

    const lexical = Object.hasOwn(question.optionLex, option);
    const selected = option === answer || option === question.answer;

    if (result && !selected && !lexical) {
      continue;
    }

    if (Object.hasOwn(question.optionPresentation, option)) {
      sources.push(question.optionPresentation[option]);
    }
    if (feedback && Object.hasOwn(question.optionFeedback, option)) {
      sources.push(question.optionFeedback[option]);
    }
  }

  return mergeReferences(...sources);
}

function validateExposureReferences(bank) {
  for (const question of bank.questions) {
    const refs = exposureReferences(question, {
      choices: question.options,
      feedback: true
    });

    for (const id of refs.units) {
      check(
        bank.units.has(id) || (id.startsWith("lex:") && bank.lex.has(id.slice(4))),
        `${question.id}: unknown or untested exposure unit ${id}.`
      );
    }

    for (const id of refs.examples) {
      check(
        bank.examples.has(id),
        `${question.id}: unknown exposure example ${id}.`
      );
    }
  }
}

function validateRuleDependencies(context) {
  const visiting = new Set();
  const visited = new Set();

  function visit(id) {
    check(!visiting.has(id), `Prerequisite cycle involving ${id}.`);

    if (visited.has(id)) {
      return;
    }

    visiting.add(id);
    for (const dependency of context.rules.get(id).requires) {
      requirement(dependency, context, id);
      if (context.rules.has(dependency)) {
        visit(dependency);
      }
    }
    visiting.delete(id);
    visited.add(id);
  }

  for (const id of context.rules.keys()) {
    visit(id);
  }
}

function validateTeachingRoutes(bank) {
  for (const expansion of [false, true]) {
    const scope = getScope(bank, allScope(bank, expansion));
    const reachable = new Set();
    let changed = true;

    while (changed) {
      changed = false;

      for (const question of scope) {
        const target = bank.targets.get(question.primaryTargetId);

        if (
          target && !reachable.has(target.unitId)
          && question.prerequisites.every(id => reachable.has(id))
        ) {
          reachable.add(target.unitId);
          changed = true;
        }
      }
    }

    for (const question of scope) {
      for (const dependency of question.prerequisites) {
        check(
          reachable.has(dependency),
          `${question.id}: ${dependency} has no teaching route in `
            + `${expansion ? "expanded" : "core"} material.`
        );
      }
    }
  }
}

function contentManifest(bank, active) {
  return {
    version: 1,
    questions: Object.fromEntries(bank.questions.map(question => {
      return [question.id, fingerprint(question)];
    })),
    targets: Object.fromEntries(active.map(target => {
      return [target.id, fingerprint({
        kind: target.kind,
        unitId: target.unitId,
        family: target.family,
        direction: target.direction,
        examples: [...target.exampleIds].sort()
      })];
    }))
  };
}

function auditBank(bank, active) {
  const lexical = active.filter(target => target.kind === "lexical");
  const rules = active.filter(target => target.kind !== "lexical");
  const core = getScope(bank);
  const kinds = {};

  for (const question of bank.questions) {
    const kind = question.exerciseKind;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }

  const thinRules = [];

  for (const target of rules) {
    const coreExamples = new Set();

    for (const id of target.questionIds) {
      const question = bank.byId.get(id);
      if (question.coreLessons.length) {
        coreExamples.add(question.exampleId);
      }
    }

    if (target.exampleIds.size < 2 || coreExamples.size === 1) {
      thinRules.push({
        targetId: target.id,
        kind: target.kind,
        coreExamples: coreExamples.size,
        examples: target.exampleIds.size
      });
    }
  }

  return {
    questions: bank.questions.length,
    core: core.length,
    extra: bank.questions.length - core.length,
    tiers: [1, 2, 3].map(tier => {
      return bank.questions.filter(question => question.tier === tier).length;
    }),
    kinds,
    lexicalEntries: bank.lex.size,
    testedSenses: new Set(lexical.map(target => target.unitId)).size,
    lexicalTargets: lexical.length,
    ruleTargets: rules.length,
    pooledQuestions: bank.questions.filter(q => q.options.length > 4).length,
    integrationQuestions: bank.questions.filter(q => q.primaryTargetId === null).length,
    thinRules
  };
}

export function normalizeBank(source) {
  fields(source, [
    "lex", "rules", "passages", "groups", "readings", "syllabus", "pools"
  ], "Root");

  const lex = readLex(source.lex);
  const rules = readRules(source.rules);
  const passages = readPassages(source.passages);
  const syllabus = readSyllabus(source.syllabus, lex);
  const rows = readRows(source.groups, rules, readPools(source.pools));

  const context = {
    lex,
    rules,
    passages,
    forms: collectForms(rows, lex),
    targets: ruleTargets(rules)
  };

  validateRuleDependencies(context);

  const questions = rows.map(row => normalizeQuestion(row, context));
  assignMembership(questions, syllabus);

  const bank = {
    questions,
    byId: new Map(questions.map(question => [question.id, question])),
    targets: context.targets,
    lex,
    syllabus,
    ...indexQuestions(questions, context.targets)
  };

  validateEvidence(bank);
  attachExposureReferences(rows, bank, context.forms);
  validateExposureReferences(bank);
  validateTeachingRoutes(bank);
  bank.readings = normalizeReadings(source.readings, bank, context.forms);

  const active = [...bank.targets.values()].filter(target => target.questionIds.length);
  bank.manifest = contentManifest(bank, active);
  bank.revision = `han-bank-7-${fingerprint({
    lex: source.lex,
    rules: source.rules,
    syllabus: source.syllabus,
    manifest: bank.manifest
  })}`;
  bank.audit = auditBank(bank, active);
  return bank;
}
