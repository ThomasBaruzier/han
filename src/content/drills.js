import { clockTime, digitalTime, digits, native, sino, won } from "./numbers.js";
import scenes from "../data/final/scenes.json" with { type: "json" };

const rules = {
  "number.minutes": {
    kind: "usage",
    label: "Read compound minute numbers",
    template: "custom",
    family: "number-systems",
    requires: ["lex:minute", "lex:sino-10"],
    teach: [
      "Use Sino-Korean numbers before 분.",
      "A digit before 십 counts tens. A digit after 십 counts extra minutes."
    ],
    feedback: { units: ["lex:minute", "lex:sino-10"] }
  },
  "number.native-tens": {
    kind: "usage",
    label: "Read native Korean numbers above ten",
    template: "custom",
    family: "native-counting",
    requires: ["lex:native-10"],
    teach: [
      "Read the native word for the tens first, then the units.",
      "These examples count without a following counter."
    ]
  },
  "quantity.special": {
    kind: "usage",
    label: "Choose a counter for pairs, garments and other items",
    template: "custom",
    family: "native-counting",
    teach: "Choose the requested counting unit, not just the right number."
  },
  "price.total": {
    kind: "usage",
    label: "Calculate a purchase total from a receipt",
    template: "custom",
    family: "money",
    requires: ["price.read", "lex:total"],
    teach: [
      "수량 is the quantity. The last column gives the price for one item.",
      "Multiply on each line, then add the line totals once."
    ],
    feedback: { units: ["lex:total", "lex:all", "lex:ask-price"] }
  }
};

const groups = [];
const fourContexts = {};
const twoContexts = {};

function add(lesson, rule, category, exam, entries, tier = 1) {
  const items = Object.fromEntries(entries);
  if (Object.keys(items).length !== entries.length) {
    throw new Error(`Duplicate exercise ID in ${rule}.`);
  }
  groups.push({ lesson, rule, category, exam, tier, items });
}

function idFor(prefix, number) {
  return prefix + String(number).padStart(3, "0");
}

function numberContexts(id, texts) {
  if (texts.some(text => /(^|[^가-힣])네(?=\s)/u.test(text))) {
    fourContexts[id] = { label: "Number", text: "Four before a counter." };
  }
  if (texts.some(text => /(^|[^가-힣])이(?=\s)/u.test(text))) {
    twoContexts[id] = { label: "Number", text: "Two, Sino-Korean." };
  }
}

function clockAlternatives(hour, minute, period) {
  const times = new Map();

  function include(h, m) {
    if (period && h % 12 === 0) {
      return;
    }
    const value = digitalTime(period ? h : h % 12 || 12, m);
    times.set(value, clockTime(h, m, period));
  }

  include(hour, minute);
  if (period) {
    include((hour + 12) % 24, minute);
  }

  include((hour + 23) % 24, minute);
  include((hour + 1) % 24, minute);
  include(hour, (minute + 5) % 60);
  include(hour, (minute + 55) % 60);
  include(hour, (minute + 30) % 60);

  if (minute === 15 || minute === 50) {
    include(hour, minute === 15 ? 50 : 15);
  }

  return times;
}

function clockExplanation(hour, minute, period) {
  const parts = [];
  const h = hour % 12 || 12;

  if (period) {
    parts.push(hour < 12 ? "오전 indicates a.m." : "오후 indicates p.m.");
  }

  parts.push(`${native(h, true)} 시 gives the hour, ${h}.`);

  if (minute === 30) {
    parts.push("반 means half past, the same as 삼십 분.");
  } else if (minute) {
    parts.push(`${sino(minute)} 분 adds ${minute} minutes.`);
  } else {
    parts.push("There are no extra minutes.");
  }

  return parts.join(" ");
}

function clockItem(prefix, hour, minute) {
  const period = prefix !== "an";
  const reverse = prefix === "rv";
  const h = hour % 12 || 12;

  if (minute % 5 !== 0 || (period && h === 12)) {
    throw new Error(`Unsupported clock example: ${hour}:${minute}.`);
  }

  const id = idFor(prefix, hour * 12 + minute / 5);
  const times = clockAlternatives(hour, minute, period);
  const digital = [...times.keys()];
  const korean = [...times.values()];
  const contrasts = [];
  const units = [`lex:native-${Math.min(h, 10)}`];

  if (h > 10) {
    units.push(`lex:native-${h - 10}`);
  }
  if (minute === 30) {
    units.push("lex:half-past");
  }

  if (period) {
    units.push(hour < 12 ? "lex:am" : "lex:pm");
    const opposite = digitalTime((hour + 12) % 24, minute);
    contrasts.push(reverse ? opposite : times.get(opposite));
  }

  if (minute === 15 || minute === 50) {
    const other = digitalTime(period ? hour : h, minute === 15 ? 50 : 15);
    contrasts.push(reverse ? other : times.get(other));
  } else if (!period && minute) {
    contrasts.push(clockTime(hour, (minute + 5) % 60));
  }

  const item = {
    example: `clock:${prefix}:${hour}:${minute}`,
    prompt: reverse
      ? `Choose the matching 24-hour time.\n${korean[0]}`
      : period
        ? "Read the display in Korean, including a.m. or p.m."
        : "What time does the clock show?",
    choices: reverse ? digital : korean,
    choiceGloss: reverse ? korean : digital,
    contrasts,
    feedback: { units },
    explanation: clockExplanation(hour, minute, period)
  };

  if (period) {
    item.evidence = "period";
  } else if (minute) {
    item.evidence = "minutes";
  }

  if (!reverse) {
    item.stimulus = { type: period ? "digital" : "clock", hour, minute };
  }

  if (!period && h <= 4) {
    const wrongHour = korean[0].replace(`${native(h, true)} 시`, `${sino(h)} 시`);
    item.prompt = "Read the clock using native Korean hours and Sino-Korean minutes.";
    item.choices.push(wrongHour);
    item.choiceGloss.push("Uses a Sino-Korean hour instead of the requested native form.");
    contrasts.push(wrongHour);
  }

  numberContexts(id, korean);
  return [id, item];
}

function clocks(prefix, times) {
  return times.map(([hour, minute]) => clockItem(prefix, hour, minute));
}

add(6, "time.clock", "time", "time", clocks("an", [
  [1, 0], [2, 5], [3, 20], [4, 50],
  [5, 35], [6, 15], [7, 40], [8, 30],
  [9, 45], [10, 10], [11, 55], [12, 25],
  [12, 0], [1, 55], [4, 30], [7, 5]
]));

add(6, "time.clock", "time", "time", clocks("dg", [
  [6, 30], [7, 0], [8, 45], [9, 50],
  [10, 15], [11, 30], [13, 0], [14, 10],
  [16, 25], [18, 15], [20, 20], [22, 40]
]));

add(6, "time.clock", "time", "time", clocks("rv", [
  [5, 15], [7, 35], [8, 10], [11, 45],
  [13, 30], [15, 0], [19, 55], [21, 5]
]));

function minuteItem(value) {
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  const reversed = ones * 10 + tens;
  const alternatives = [
    value, reversed, value - 10, value + 10,
    value - 1, value + 1, tens * 10, ones
  ];
  const values = [...new Set(alternatives.filter(n => n > 0 && n < 60))];
  const contrast = reversed !== value && reversed < 60 ? reversed : tens * 10;

  return [idFor("mi", value), {
    prompt: `How many minutes is ${sino(value)} 분?`,
    choices: values.map(String),
    contrasts: [String(contrast)],
    explanation: [
      `> ==${sino(tens * 10)}== + ++${sino(ones)}++`,
      `= ${tens * 10} + ${ones} = ${value}`,
      `\n${sino(value)} 분 means ${value} minutes.`
    ]
  }];
}

add(6, "number.minutes", "time", "time", [
  11, 12, 14, 15, 19, 21, 24, 32, 38, 41, 47, 52, 59
].map(minuteItem));

function nativeItem(value) {
  const tens = Math.floor(value / 10) * 10;
  const ones = value % 10;
  const alternatives = [
    value, value - 10, value + 10, value - 1, value + 1,
    tens, tens + (ones + 5) % 10
  ];
  const values = [...new Set(alternatives.filter(n => n > 0 && n < 100))];

  return [idFor("nn", value), {
    prompt: `Which number is ${native(value)}?`,
    choices: values.map(String),
    contrasts: [String(value - 10)],
    explanation: ones
      ? `> ==${native(tens)}== + ++${native(ones)}++ = ${tens} + ${ones}`
      : "스물 is twenty when counting on its own. Before 개, use 스무."
  }];
}

add(5, "number.native-tens", "numbers", "numbers", [
  11, 12, 20, 21, 25, 34, 42, 56, 63, 77, 88, 99
].map(nativeItem), 3);

const counters = {
  item: ["개", "individual items"],
  bottle: ["병", "bottles"],
  cup: ["잔", "cups or glasses"],
  bowl: ["그릇", "bowls"],
  pair: ["켤레", "pairs"],
  garment: ["벌", "garments"],
  machine: ["대", "machines or vehicles"],
  long: ["자루", "pencils or similar implements"],
  book: ["권", "books"],
  sheet: ["장", "flat items"]
};

function quantities(rows, kinds) {
  return rows.map(([id, noun, word, count, kind, description]) => {
    const counter = counters[kind][0];
    const alternatives = [
      [count, kind],
      [count === 1 ? 3 : count - 1, kind],
      [count + 1, kind],
      ...kinds.filter(other => other !== kind).map(other => [count, other])
    ];

    const choices = alternatives.map(([n, key]) => {
      return `${native(n, true)} ${counters[key][0]}`;
    });
    const choiceGloss = alternatives.map(([n, key]) => {
      return `Quantity: ${n}. Counter for ${counters[key][1]}.`;
    });

    const other = kind === "cup" ? "bottle" : kind === "bottle" ? "cup"
      : kinds.find(key => key !== kind);
    const contrasts = [`${native(count, true)} ${counters[other][0]}`];
    const explanation = [
      `${counter} counts ${counters[kind][1]}.`,
      `\n> ${noun} ++${choices[0]}++`
    ];

    if (count <= 4) {
      const full = `${native(count)} ${counter}`;
      choices.push(full);
      choiceGloss.push("Uses the standalone number before a counter.");
      contrasts.push(full);
      explanation.push(`\nBefore ${counter}, use ${native(count, true)}.`);
    } else {
      const sinoForm = `${sino(count)} ${counter}`;
      choices.push(sinoForm);
      choiceGloss.push("Uses a Sino-Korean number instead of the requested native form.");
      contrasts.push(sinoForm);
    }

    numberContexts(id, choices);

    return [id, {
      example: `count:${word}:${kind}:${count}`,
      prompt: count <= 4
        ? `Choose the quantity for ${description}.\n${noun} (   )`
        : `Use a native Korean number to count ${description}.\n${noun} (   )`,
      choices,
      choiceGloss,
      contrasts,
      requires: [`lex:count-${kind}`],
      feedback: {
        units: [`lex:${word}`, `lex:count-${kind}`, `lex:native-${count}`]
      },
      explanation
    }];
  });
}

add(5, "quantity.counter", "numbers", "numbers", quantities([
  ["qc501", "사과", "apple", 4, "item", "four individual apples"],
  ["qc502", "바나나", "banana", 2, "item", "two individual bananas"],
  ["qc503", "오렌지", "orange", 9, "item", "nine individual oranges"],
  ["qc504", "콜라", "cola", 3, "bottle", "three bottles of cola"],
  ["qc505", "콜라", "cola", 3, "cup", "three glasses of cola"],
  ["qc506", "맥주", "beer", 7, "cup", "seven glasses of beer"],
  ["qc507", "맥주", "beer", 4, "bottle", "four bottles of beer"],
  ["qc508", "물", "water", 2, "bottle", "two bottles of water"],
  ["qc509", "물", "water", 9, "cup", "nine glasses of water"],
  ["qc510", "비빔밥", "bibimbap", 1, "bowl", "one bowl of bibimbap"],
  ["qc511", "라면", "ramyeon", 3, "bowl", "three bowls of ramyeon"],
  ["qc512", "우동", "udon", 2, "bowl", "two bowls of udon"]
], ["item", "bottle", "cup", "bowl"]));

add(7, "quantity.special", "numbers", "numbers", quantities([
  ["qc701", "구두", "dress-shoes", 2, "pair", "two pairs of dress shoes"],
  ["qc702", "양말", "socks", 3, "pair", "three pairs of socks"],
  ["qc703", "원피스", "dress", 3, "garment", "three dresses, counted as garments"],
  ["qc704", "휴대전화", "mobile-phone", 8, "machine", "eight mobile phones"],
  ["qc705", "자동차", "car", 1, "machine", "one car"],
  ["qc706", "연필", "pencil", 6, "long", "six pencils"],
  ["qc707", "책", "book", 3, "book", "three volumes of books"],
  ["qc708", "우표", "stamp", 2, "sheet", "two postage stamps"]
], ["pair", "garment", "machine", "long", "book", "sheet"]), 3);

function priceItem([id, amount, ...others]) {
  const values = [amount, ...others];
  const korean = values.map(won);
  const prices = values.map(value => `${digits(value)} won`);
  const read = id.startsWith("kr");
  const high = Math.floor(amount / 10_000);
  const low = amount % 10_000;
  const breakdown = high && low
    ? `${digits(high * 10_000)} + ${digits(low)} = ${digits(amount)}`
    : `${digits(amount)} won`;
  const choices = read ? prices : korean;

  return [id, {
    example: `money:${read ? "read" : "write"}:${amount}`,
    prompt: read
      ? `Which price is ${korean[0]}?`
      : `How do you read ${prices[0]} in Korean?`,
    choices,
    choiceGloss: read ? korean : prices,
    contrasts: [choices[1]],
    explanation: `> ==${korean[0]}== - ${breakdown}`
  }];
}

add(7, "price.read", "money", "shopping", scenes.amounts.map(priceItem));

const positions = {
  left: ["왼쪽", "to the left of", "right"],
  right: ["오른쪽", "to the right of", "left"],
  above: ["위", "above", "below"],
  below: ["아래", "below", "above"],
  inside: ["안", "inside", "outside"],
  outside: ["밖", "outside", "inside"],
  "in-front": ["앞", "in front of", "behind"],
  behind: ["뒤", "behind", "in-front"]
};

function positionItem([id, subject, reference, relation, reverse]) {
  const container = relation === "inside" || relation === "outside";
  if (!Object.hasOwn(positions, relation) || (container && reverse)) {
    throw new Error(`${id}: invalid position or reversal.`);
  }

  const answer = reverse ? positions[relation][2] : relation;
  const [word, meaning, opposite] = positions[answer];
  const depth = relation === "in-front" || relation === "behind";
  const alternatives = container ? ["above", "below"]
    : depth ? ["left", "right"]
    : ["left", "right", "above", "below", "in-front", "behind"];
  const keys = [...new Set([answer, opposite, ...alternatives])];
  const [first, second] = reverse
    ? [reference, subject] : [subject, reference];

  return [id, {
    example: `position:${id}`,
    stimulus: { type: "position", subject, reference, relation },
    prompt: `Where is ${first} relative to ${second}?`,
    choices: keys.map(key => positions[key][0]),
    choiceLex: keys,
    contrasts: [positions[opposite][0]],
    requires: [`lex:${answer}`],
    explanation: [
      `${first} is ${meaning} ${second}.`,
      `\n> ${second} ++${word}++ - ${meaning} ${second}`
    ]
  }];
}

add(4, "location.position", "places", "contextual-application",
  scenes.positions.map(positionItem));

function directoryItem([id, target, places]) {
  const floor = places.indexOf(target) + 1;
  if (!floor || new Set(places).size !== places.length) {
    throw new Error(`${id}: the floor directory must identify one destination.`);
  }

  const floors = places.map((_, index) => index + 1);
  const ordered = [floor, ...floors.filter(n => n !== floor)];
  const quantity = `${native(floor, true)} 층`;
  const choices = [...ordered.map(n => `${sino(n)} 층`), quantity];

  numberContexts(id, choices);

  return [id, {
    stimulus: {
      type: "directory",
      headings: ["Floor", "Place"],
      rows: floors.map(n => [`${n}F`, places[n - 1]]).reverse()
    },
    prompt: `Which floor is ${target} on? Choose the Korean floor number.`,
    choices,
    choiceGloss: [
      ...ordered.map(n => `Floor ${n}`),
      `A quantity of ${floor} ${floor === 1 ? "floor" : "floors"}`
    ],
    contrasts: [quantity],
    feedback: { units: [`lex:sino-${floor}`, `lex:native-${floor}`] },
    explanation: [
      `> ${target} - ${floor}F - ++${sino(floor)} 층++`,
      `\n${quantity} counts floors instead of identifying floor ${floor}.`
    ]
  }];
}

add(4, "location.floor", "places", "numbers", scenes.directories.map(directoryItem));

function receiptItem([id, mode, lines]) {
  if (!["total", "price", "quantity"].includes(mode)) {
    throw new Error(`${id}: unknown receipt exercise ${mode}.`);
  }

  const totals = lines.map(([, count, price]) => count * price);
  const total = totals.reduce((sum, value) => sum + value, 0);
  const singles = lines.reduce((sum, line) => sum + line[2], 0);
  const alternatives = [
    total,
    singles,
    ...totals.map(value => total - value),
    total + lines[0][2],
    total + 1000
  ];
  const values = [...new Set(alternatives.filter(value => value > 0))];
  const numeric = value => `${digits(value)}원`;
  const display = mode === "total" ? won : numeric;

  const rows = lines.map(([name, count, price]) => [
    name,
    mode === "quantity" ? `${native(count, true)} 개` : String(count),
    mode === "price" ? won(price) : numeric(price)
  ]);
  numberContexts(id, rows.flat());

  const explanation = lines.map(([name, count, price], index) => {
    return `> ${name}: ${count} x ${digits(price)} = ${digits(totals[index])}`;
  });
  explanation.push(`> ${totals.map(digits).join(" + ")} = ++${numeric(total)}++`);

  if (mode === "total") {
    explanation.push(`> ${numeric(total)} - ++${won(total)}++`);
  }

  return [id, {
    stimulus: {
      type: "receipt",
      title: "영수증",
      headings: ["물건", "수량 (Qty)", "가격 (each)"],
      rows
    },
    prompt: "모두 얼마예요?",
    choices: values.map(display),
    choiceGloss: mode === "total" ? values.map(numeric) : undefined,
    contrasts: singles === total ? [] : [display(singles)],
    explanation: explanation.join("\n")
  }];
}

add(7, "price.total", "money", "shopping", scenes.receipts.map(receiptItem));

export default {
  rules,
  groups: [...groups, ...scenes.groups],
  readings: {
    "네": { reading: "ne", contexts: fourContexts },
    "이": { reading: "i", contexts: twoContexts }
  }
};
