import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { normalizeBank, parseExplanation, stimulusTexts } from "../src/bank.js";
import drills from "../src/content/drills.js";
import {
  clockTime, digitalTime, digits, native, sino, won
} from "../src/content/numbers.js";
import source from "../src/data.js";
import scenes from "../src/data/final/scenes.json" with { type: "json" };
import { getScope } from "../src/scope.js";

const KOREAN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/gu;

function checkNumbers() {
  const values = [
    [0, "영"], [1, "일"], [10, "십"], [11, "십일"], [20, "이십"],
    [59, "오십구"], [100, "백"], [101, "백일"], [110, "백십"],
    [1000, "천"], [1001, "천일"], [3500, "삼천오백"], [4100, "사천백"],
    [10000, "만"], [10001, "만 일"], [15000, "만 오천"],
    [87000, "팔만 칠천"], [101000, "십만 천"], [194000, "십구만 사천"],
    [608000, "육십만 팔천"], [1000000, "백만"], [10000000, "천만"],
    [99999999, "구천구백구십구만 구천구백구십구"]
  ];

  for (const [value, expected] of values) {
    assert.equal(sino(value), expected);
    assert.equal(won(value), `${expected} 원`);
  }

  for (const [value, full, short] of [
    [1, "하나", "한"], [2, "둘", "두"], [3, "셋", "세"], [4, "넷", "네"],
    [5, "다섯", "다섯"], [8, "여덟", "여덟"], [10, "열", "열"],
    [11, "열하나", "열한"], [12, "열둘", "열두"], [20, "스물", "스무"],
    [21, "스물하나", "스물한"], [24, "스물넷", "스물네"],
    [34, "서른넷", "서른네"], [99, "아흔아홉", "아흔아홉"]
  ]) {
    assert.equal(native(value), full);
    assert.equal(native(value, true), short);
  }

  assert.equal(digits(0), "0");
  assert.equal(digits(1_000_000), "1,000,000");
  assert.equal(digitalTime(0, 5), "00:05");
  assert.equal(clockTime(12, 0), "열두 시");
  assert.equal(clockTime(1, 5), "한 시 오 분");
  assert.equal(clockTime(8, 30), "여덟 시 반");
  assert.equal(clockTime(11, 45), "열한 시 사십오 분");
  assert.equal(clockTime(18, 15, true), "오후 여섯 시 십오 분");
  assert.equal(clockTime(22, 40, true), "오후 열 시 사십 분");

  for (const value of [-1, 1.5, 100_000_000, NaN, Infinity]) {
    assert.throws(() => sino(value), RangeError);
    assert.throws(() => digits(value), RangeError);
  }
  for (const value of [0, 100, -1, 2.5]) {
    assert.throws(() => native(value), RangeError);
  }

  assert.throws(() => digitalTime(24, 0), RangeError);
  assert.throws(() => clockTime(8, 60), RangeError);
  assert.throws(() => clockTime(-1, 30), RangeError);
}

function checkClock(question) {
  const { id, answer, instruction, options, optionGloss, contrasts } = question;
  const prefix = id.slice(0, 2);
  const reverse = prefix === "rv";
  const period = prefix !== "an";
  const [hour, minute] = reverse
    ? answer.split(":").map(Number)
    : [question.stimulus.hour, question.stimulus.minute];

  assert.equal(question.exampleId, `clock:${prefix}:${hour}:${minute}`, id);
  assert.equal(id, prefix + String(hour * 12 + minute / 5).padStart(3, "0"));
  assert.equal(question.primaryTargetId, "time.clock", id);
  assert.equal(question.evidence, period ? "period" : minute ? "minutes" : null, id);

  const reading = clockTime(hour, minute, period);
  const display = digitalTime(period ? hour : hour % 12 || 12, minute);

  if (reverse) {
    assert.equal(question.stimulus, null, id);
    assert.equal(instruction.split("\n").at(-1), reading, id);
  } else {
    assert.equal(question.stimulus.type, period ? "digital" : "clock", id);
  }

  assert.equal(answer, reverse ? display : reading, id);
  assert.equal(optionGloss[answer], reverse ? reading : display, id);

  const represented = new Set();

  for (const option of options) {
    const time = reverse ? option : optionGloss[option];
    const korean = reverse ? optionGloss[option] : option;

    if (!/^\d\d:\d\d$/.test(time)) {
      assert.equal(period, false, id);
      assert.ok(hour <= 4, id);
      assert.match(instruction, /native Korean hours/, id);
      assert.match(time, /Sino-Korean hour/, id);
      assert.equal(option, reading.replace(/^\S+/u, sino(hour)), id);
      assert.ok(contrasts.includes(option), id);
      continue;
    }

    const [h, m] = time.split(":").map(Number);
    assert.equal(korean, clockTime(h, m, period), id);
    assert.ok(!represented.has(time), `${id}: repeated time ${time}.`);
    represented.add(time);
  }

  if (period) {
    const opposite = (hour + 12) % 24;
    const expected = reverse
      ? digitalTime(opposite, minute) : clockTime(opposite, minute, true);
    assert.ok(contrasts.includes(expected), `${id}: missing period contrast.`);
  }

  if (minute === 15 || minute === 50) {
    const other = minute === 15 ? 50 : 15;
    const expected = reverse
      ? digitalTime(hour, other) : clockTime(hour, other, period);
    assert.ok(contrasts.includes(expected), `${id}: missing minute contrast.`);
  }

  if (!period && hour <= 4) {
    assert.ok(contrasts.includes(reading.replace(/^\S+/u, sino(hour))), id);
  }
}

function checkPrices(bank) {
  for (const [id, amount, ...alternatives] of scenes.amounts) {
    const question = bank.byId.get(id);
    const values = [amount, ...alternatives];
    const korean = values.map(won);
    const prices = values.map(value => `${digits(value)} won`);
    const read = id.startsWith("kr");

    assert.equal(new Set(values).size, values.length, id);
    assert.equal(question.primaryTargetId, "price.read", id);
    assert.equal(question.exampleId, `money:${read ? "read" : "write"}:${amount}`);
    assert.deepEqual(question.options, read ? prices : korean, id);
    assert.deepEqual(question.contrasts, [question.options[1]], id);

    for (const [index, option] of question.options.entries()) {
      assert.equal(question.optionGloss[option], read ? korean[index] : prices[index], id);
    }
  }
}

function checkPositions(bank) {
  const expected = [
    "왼쪽", "오른쪽", "위", "아래", "안", "밖", "앞", "뒤",
    "오른쪽", "왼쪽", "아래", "위", "뒤", "앞"
  ];
  const opposite = {
    "왼쪽": "오른쪽",
    "오른쪽": "왼쪽",
    "위": "아래",
    "아래": "위",
    "안": "밖",
    "밖": "안",
    "앞": "뒤",
    "뒤": "앞"
  };

  for (const [id, subject, reference, relation, reverse] of scenes.positions) {
    const question = bank.byId.get(id);
    const answer = expected[Number(id.slice(2)) - 401];
    const [first, second] = reverse
      ? [reference, subject] : [subject, reference];

    assert.equal(question.answer, answer, id);
    assert.equal(question.exampleId, `position:${id}`, id);
    assert.equal(question.primaryTargetId, "location.position", id);
    assert.equal(question.instruction, `Where is ${first} relative to ${second}?`, id);
    assert.deepEqual(question.contrasts, [opposite[answer]], id);
    assert.deepEqual(question.stimulus, {
      type: "position", subject, reference, relation
    });
    assert.ok(!question.options.includes("밑"), id);
    if (answer === "앞" || answer === "뒤") {
      assert.deepEqual(question.options, [answer, opposite[answer], "왼쪽", "오른쪽"], id);
    }
  }
}

function checkDirectories(bank) {
  const expected = ["오 층", "이 층", "일 층", "삼 층", "사 층", "육 층"];

  for (const [id, target, places] of scenes.directories) {
    const question = bank.byId.get(id);
    const floor = places.indexOf(target) + 1;
    const rows = question.stimulus.rows.filter(([, place]) => place === target);

    assert.deepEqual(rows, [[`${floor}F`, target]], id);
    assert.equal(question.answer, expected[Number(id.slice(2)) - 401], id);
    assert.equal(question.primaryTargetId, "location.floor", id);
    assert.deepEqual(question.contrasts, [`${native(floor, true)} 층`], id);
    assert.equal(question.optionGloss[question.answer], `Floor ${floor}`, id);
  }
}

function checkQuantities(bank) {
  const expected = {
    qc501: "네 개", qc502: "두 개", qc503: "아홉 개",
    qc504: "세 병", qc505: "세 잔", qc506: "일곱 잔",
    qc507: "네 병", qc508: "두 병", qc509: "아홉 잔",
    qc510: "한 그릇", qc511: "세 그릇", qc512: "두 그릇",
    qc701: "두 켤레", qc702: "세 켤레", qc703: "세 벌",
    qc704: "여덟 대", qc705: "한 대", qc706: "여섯 자루",
    qc707: "세 권", qc708: "두 장"
  };

  for (const [id, answer] of Object.entries(expected)) {
    const question = bank.byId.get(id);
    const [, word, kind, countText] = question.exampleId.split(":");
    const count = Number(countText);
    const counter = answer.split(" ")[1];
    const wrong = count <= 4 ? native(count) : sino(count);
    const target = id.startsWith("qc5") ? "quantity.counter" : "quantity.special";

    assert.equal(question.answer, answer, id);
    assert.equal(question.primaryTargetId, target, id);
    assert.equal(question.exampleId, `count:${word}:${kind}:${count}`, id);
    assert.ok(question.feedbackUnits.includes(`lex:${word}`), id);
    assert.ok(question.feedbackUnits.includes(`lex:count-${kind}`), id);
    assert.ok(question.contrasts.includes(`${wrong} ${counter}`), id);
    assert.ok(question.contrasts.some(option => {
      const [number, other] = option.split(" ");
      return number === native(count, true) && other !== counter;
    }), `${id}: missing counter contrast.`);

    if (count > 4) {
      assert.match(question.instruction, /native Korean/, id);
    }
    if (kind === "cup" || kind === "bottle") {
      const other = kind === "cup" ? "병" : "잔";
      assert.ok(question.contrasts.includes(`${native(count, true)} ${other}`), id);
    }
  }
}

function checkReceipts(bank) {
  const expected = {
    rc701: ["total", 8000, "팔천 원"],
    rc702: ["price", 11700, "11,700원"],
    rc703: ["quantity", 9500, "9,500원"],
    rc704: ["quantity", 13200, "13,200원"],
    rc705: ["total", 80000, "팔만 원"],
    rc706: ["price", 8900, "8,900원"]
  };

  for (const [id, mode, lines] of scenes.receipts) {
    const question = bank.byId.get(id);
    const [expectedMode, amount, answer] = expected[id];
    const total = lines.reduce((sum, [, n, price]) => sum + n * price, 0);
    const singles = lines.reduce((sum, line) => sum + line[2], 0);

    assert.equal(mode, expectedMode, id);
    assert.equal(total, amount, id);
    assert.equal(question.answer, answer, id);
    assert.equal(question.primaryTargetId, "price.total", id);
    assert.equal(question.exampleId, `custom:${id}:${id}`, id);
    assert.equal(question.instruction, "모두 얼마예요?", id);
    assert.equal(question.stimulus.type, "receipt", id);
    assert.equal(question.stimulus.rows.length, lines.length, id);
    assert.ok(question.explanation.includes(`${digits(amount)}원`), id);
    assert.notEqual(singles, total, id);

    const naive = mode === "total" ? won(singles) : `${digits(singles)}원`;
    assert.ok(question.contrasts.includes(naive), id);

    for (const [index, [name, n, price]] of lines.entries()) {
      const [item, quantity, unitPrice] = question.stimulus.rows[index];
      assert.equal(item, name, id);
      assert.equal(quantity, mode === "quantity" ? `${native(n, true)} 개` : String(n));
      assert.equal(unitPrice, mode === "price" ? won(price) : `${digits(price)}원`);
      assert.ok(question.explanation.includes(`${digits(n * price)}`), id);
    }

    if (mode === "total") {
      assert.equal(question.optionGloss[answer], `${digits(amount)}원`, id);
      assert.ok(question.options.every(option => /^[가-힣 ]+ 원$/u.test(option)), id);
    }
  }

  assert.deepEqual(
    bank.byId.get("rc702").stimulus.rows[0],
    ["커피", "2", "사천백 원"]
  );
  assert.deepEqual(
    bank.byId.get("rc704").stimulus.rows[0],
    ["사과", "네 개", "800원"]
  );
}

function checkScenes(bank) {
  const expected = {
    ca601: ["time.question", "토요일"],
    ca602: ["time.relative", "영화"],
    ca603: ["time.relative", "도서관"],
    ca604: ["time.at", "월요일하고 목요일 / 에"],
    sc601: ["time.clock", "오후 여섯 시 십오 분"],
    sc602: ["time.question", "몇 시에 빨래해요?"],
    sc603: ["time.clock", "체육관"],
    sc604: ["suggest.reply", "월요일 오전 열 시 반에 가요."],
    mn501: ["request.order", "라면 하나하고 물 한 병 주세요."],
    mn502: ["request.order", "만두 하나하고 커피 한 잔 주세요."],
    mn503: ["quantity.counter", "콜라 두 병 / 커피 세 잔"],
    pr701: ["price.bundle", "12,000 won"],
    pr702: ["price.bundle", "4,000 won"],
    pr703: ["price.read", "치마"],
    pr704: ["price.bundle", "비누 세 개에 삼천오백 원이에요."]
  };

  for (const [id, [target, answer]] of Object.entries(expected)) {
    const question = bank.byId.get(id);
    assert.equal(question.primaryTargetId, target, id);
    assert.equal(question.answer, answer, id);
    assert.equal(question.exampleId, `custom:${id}:${id}`, id);
  }

  const calendar = bank.byId.get("ca604");
  const { headings, rows } = calendar.stimulus;
  const days = headings.filter((_, index) => rows[0][index] === "한국어 수업");

  assert.deepEqual(days, ["월요일", "목요일"]);
  assert.ok(calendar.contrasts.includes("월요일하고 목요일 / 에서"));
  assert.ok(calendar.contrasts.includes("수요일하고 금요일 / 에"));

  const schedule = bank.byId.get("sc602");
  assert.ok(schedule.contrasts.includes("무슨 요일에 빨래해요?"));
  assert.ok(schedule.contrasts.includes("몇 시에 숙제해요?"));
  assert.deepEqual(
    schedule.stimulus.rows.find(([time]) => time === "15:00"),
    ["15:00", "빨래"]
  );

  for (const id of ["mn501", "mn502"]) {
    const { answer, contrasts } = bank.byId.get(id);
    assert.ok(contrasts.includes(answer.replace(/주세요\.$/u, "있어요.")), id);
    assert.ok(contrasts.some(option => option.endsWith("주세요.")), id);
  }

  for (const question of bank.questions) {
    if (question.evidence !== "minutes") {
      continue;
    }
    const { answer, contrasts, optionGloss } = question;
    const time = option => optionGloss[option] ?? option;
    const [hour, minute] = time(answer).split(":");
    assert.ok(contrasts.some(option => {
      const [h, m] = time(option).split(":");
      return h === hour && m !== minute;
    }), `${question.id}: missing same-hour contrast.`);
  }

  const places = bank.byId.get("sc603");
  const placeAt = time => places.stimulus.rows.find(row => row[0] === time)?.[1];
  assert.equal(placeAt("20:30"), places.answer);
  assert.ok(places.prompt.includes(clockTime(20, 30, true)));

  for (const [id, opposite] of [
    ["tc602", "02:10"], ["tc605", clockTime(6, 15, true)],
    ["sc601", clockTime(6, 15, true)], ["sc603", placeAt("08:30")]
  ]) {
    const question = bank.byId.get(id);
    assert.equal(question.evidence, "period", id);
    assert.ok(question.contrasts.includes(opposite), `${id}: missing period contrast.`);
  }
}

function checkReadings(bank, question) {
  const texts = [
    question.prompt,
    ...question.options,
    ...Object.values(question.optionGloss),
    ...stimulusTexts(question.stimulus),
    ...parseExplanation(question.explanation).map(line => {
      return line.parts.map(part => part.text).join("");
    })
  ];

  for (const id of Object.values(question.optionLex)) {
    const entry = bank.lex.get(id);
    texts.push(entry.ko, entry.meaning);
  }

  for (const text of texts) {
    for (const token of text.match(KOREAN) ?? []) {
      assert.ok(bank.readings.get(token), `${question.id}: missing reading ${token}.`);
    }
  }
}

function checkInventory(bank) {
  const ids = new Set();
  const examples = new Set();
  const types = new Set();
  const counts = {};
  const core = new Set(getScope(bank).map(question => question.id));

  for (const group of drills.groups) {
    const scope = { lessons: [group.lesson], vocabulary: [], expansion: true };
    const available = new Set(getScope(bank, scope).map(question => question.id));

    for (const id of Object.keys(group.items)) {
      const question = bank.byId.get(id);
      assert.ok(question, `Missing drill ${id}.`);
      assert.ok(!ids.has(id), `Duplicate drill ID ${id}.`);
      assert.ok(!examples.has(question.exampleId), `Repeated example ${id}.`);

      ids.add(id);
      examples.add(question.exampleId);
      const prefix = id.slice(0, 2);
      counts[prefix] = (counts[prefix] ?? 0) + 1;

      assert.ok(available.has(id), `${id} is unavailable in its lesson.`);
      assert.equal(core.has(id), question.tier < 3, id);
      assert.ok(question.options.length >= 4, id);
      assert.equal(new Set(question.options).size, question.options.length, id);
      assert.equal(question.answer, question.options[0], id);
      assert.ok(bank.targets.has(question.primaryTargetId), id);

      for (const contrast of question.contrasts) {
        assert.ok(question.options.slice(1).includes(contrast), id);
      }

      if (question.stimulus) {
        types.add(question.stimulus.type);
      }
      if (["an", "dg", "rv"].includes(prefix)) {
        checkClock(question);
      }
      if (prefix === "mi" || prefix === "nn") {
        const value = Number(id.slice(2));
        assert.equal(question.answer, String(value), id);
        assert.ok(question.instruction.includes(
          prefix === "mi" ? sino(value) : native(value)
        ), id);
        assert.equal(question.exampleId, `custom:${id}:${id}`, id);
      }

      checkReadings(bank, question);
    }
  }

  assert.deepEqual(counts, {
    an: 16, dg: 12, rv: 8, mi: 13, nn: 12, qc: 20, kr: 10, kw: 10,
    sp: 14, fd: 6, rc: 6, ca: 4, sc: 4, mn: 3, pr: 4
  });
  assert.equal(ids.size, 142);
  assert.deepEqual(types, new Set([
    "clock", "digital", "position", "directory", "schedule",
    "calendar", "menu", "prices", "receipt"
  ]));

  for (const lesson of [4, 5, 6, 7]) {
    const scope = { lessons: [], vocabulary: [lesson], expansion: false };
    assert.ok(getScope(bank, scope).every(question => !ids.has(question.id)));
  }

  const reordered = normalizeBank({
    ...source,
    groups: [...source.groups].reverse()
  });

  for (const id of ids) {
    const before = bank.byId.get(id);
    const after = reordered.byId.get(id);
    assert.equal(after.exampleId, before.exampleId, id);
    assert.equal(after.primaryTargetId, before.primaryTargetId, id);
    assert.equal(after.answer, before.answer, id);
    assert.equal(after.evidence, before.evidence, id);
  }

  return { questions: ids.size, examples: examples.size, types: types.size };
}

export function checkDrills(bank = normalizeBank(source)) {
  checkNumbers();
  checkPrices(bank);
  checkPositions(bank);
  checkDirectories(bank);
  checkQuantities(bank);
  checkReceipts(bank);
  checkScenes(bank);
  return checkInventory(bank);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = checkDrills();
  console.log(
    `Checked ${result.questions} drills, ${result.examples} examples `
      + `and ${result.types} stimulus types.`
  );
}
