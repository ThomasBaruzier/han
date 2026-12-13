const KOREAN_TOKEN = /^[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+$/u;
const KOREAN_RUN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/gu;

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

function readingObject(value) {
  return typeof value === "string" ? { reading: value } : value;
}

export function mergeReadings(...sources) {
  const result = {};

  for (const source of sources) {
    check(object(source), "A reading pack must be an object.");

    for (const [token, raw] of Object.entries(source)) {
      check(KOREAN_TOKEN.test(token), `Invalid reading token: ${token}.`);

      if (!Object.hasOwn(result, token)) {
        result[token] = raw;
        continue;
      }

      const previous = readingObject(result[token]);
      const next = readingObject(raw);

      if (previous === null && next === null) {
        continue;
      }

      check(
        object(previous) && object(next) && previous.reading === next.reading,
        `Conflicting readings for ${token}.`
      );

      const contexts = { ...previous.contexts };
      for (const [ids, note] of Object.entries(next.contexts ?? {})) {
        check(!Object.hasOwn(contexts, ids), `${token}: duplicate context ${ids}.`);
        contexts[ids] = note;
      }

      result[token] = {
        ...previous,
        ...next,
        lex: [...new Set([...(previous.lex ?? []), ...(next.lex ?? [])])],
        contexts
      };
    }
  }

  return result;
}

function description(value, label) {
  if (value === undefined) {
    return null;
  }
  fields(value, ["label", "text"], label);
  check(
    typeof value.text === "string" && value.text.trim(),
    `${label} must contain nonempty text.`
  );
  check(
    value.label === undefined
      || (typeof value.label === "string" && value.label.trim()),
    `${label} has an invalid label.`
  );
  return { label: value.label ?? "", text: value.text };
}

function questionTokens(question, bank) {
  const refs = new Set([
    question.lexicalId,
    ...question.meaningRefs,
    ...Object.values(question.optionLex)
  ].filter(Boolean));

  const texts = [
    question.prompt,
    ...question.options,
    ...Object.values(question.optionGloss),
    question.explanation.replace(/==|\+\+|~~/gu, "")
  ];

  for (const id of refs) {
    const entry = bank.lex.get(id);
    texts.push(entry.ko, entry.meaning);
  }

  const stimulus = question.stimulus;
  if (stimulus?.rows) {
    texts.push(stimulus.title, ...stimulus.headings, ...stimulus.rows.flat());
  } else if (stimulus?.type === "position") {
    texts.push(stimulus.subject, stimulus.reference);
  }

  return new Set(texts.flatMap(text => text.match(KOREAN_RUN) ?? []));
}

function associations(bank, forms) {
  const lexical = new Map();

  function add(spelling, lexicalId) {
    const token = spelling.trim().replace(/[.!?]+$/u, "");
    if (!KOREAN_TOKEN.test(token)) {
      return;
    }
    if (!lexical.has(token)) {
      lexical.set(token, new Set());
    }
    lexical.get(token).add(lexicalId);
  }

  for (const entry of bank.lex.values()) {
    for (const spelling of entry.ko.split(/\s*\/\s*/u)) {
      add(spelling, entry.id);
    }
  }

  for (const [key, form] of forms) {
    const lexicalId = key.split(":")[0];
    for (const spelling of [form.answer, ...form.alternatives]) {
      add(spelling, lexicalId);
    }
  }

  for (const question of bank.questions) {
    for (const [option, lexicalId] of Object.entries(question.optionLex)) {
      add(option, lexicalId);
    }
  }

  return lexical;
}

function readContexts(source, token, bank, tokens) {
  const contexts = new Map();
  if (source === undefined) {
    return contexts;
  }

  check(object(source), `${token} contexts must be an object.`);

  for (const [ids, details] of Object.entries(source)) {
    const note = description(details, `${token} context ${ids}`);
    check(note && ids.trim(), `${token}: invalid context assignment.`);

    for (const id of ids.trim().split(/\s+/u)) {
      check(!contexts.has(id), `${token}: duplicate context ${id}.`);
      const question = bank.byId.get(id);
      check(question, `${token}: unknown context question ${id}.`);

      if (!tokens.has(id)) {
        tokens.set(id, questionTokens(question, bank));
      }

      check(
        tokens.get(id).has(token),
        `${token}: context question ${id} does not display this token.`
      );
      contexts.set(id, note);
    }
  }

  return contexts;
}

export function normalizeReadings(source, bank, forms) {
  check(object(source), "readings must be an object.");
  const associated = associations(bank, forms);
  const readings = new Map();
  const tokens = new Map();

  for (const [token, raw] of Object.entries(source)) {
    check(KOREAN_TOKEN.test(token), `Invalid reading token: ${token}.`);

    if (raw === null) {
      readings.set(token, null);
      continue;
    }

    const value = readingObject(raw);
    fields(value, ["reading", "lex", "description", "contexts"], `${token} reading`);

    check(
      typeof value.reading === "string"
        && /^[a-z]+(?: [a-z]+)*$/u.test(value.reading),
      `${token}: use lowercase syllable segments separated by spaces, or null.`
    );

    const segments = value.reading.split(" ");
    check(
      !/^[가-힣]+$/u.test(token) || segments.length === token.length,
      `${token}: provide one reading segment per written syllable.`
    );

    const ids = value.lex ?? [];
    check(
      Array.isArray(ids) && ids.every(id => bank.lex.has(id)),
      `${token}: unknown lexical reference.`
    );

    readings.set(token, {
      segments,
      lexicalIds: [...new Set([...(associated.get(token) ?? []), ...ids])].sort(),
      description: description(value.description, `${token} description`),
      contexts: readContexts(value.contexts, token, bank, tokens)
    });
  }

  return readings;
}

const SPEAKERS = {
  "가": "Speaker A",
  "나": "Speaker B",
  "다": "Speaker C"
};

export function questionReadings(question, readings) {
  if (!readings) {
    return readings;
  }

  const speakers = new Set();
  for (const match of question.prompt.matchAll(/^[ \t]*([가나다]):/gmu)) {
    speakers.add(match[1]);
  }

  return {
    size: readings.size,
    get(token) {
      const reading = readings.get(token);
      if (!reading) {
        return reading;
      }

      const note = reading.contexts.get(question.id);
      const speaker = speakers.has(token);
      const selected = reading.lexicalIds.length > 1
        && reading.lexicalIds.includes(question.lexicalId);

      if (!note && !speaker && !selected) {
        return reading;
      }

      return {
        ...reading,
        lexicalIds: selected ? [question.lexicalId] : reading.lexicalIds,
        description: note ?? (speaker
          ? { label: "Dialogue", text: SPEAKERS[token] }
          : reading.description)
      };
    }
  };
}
