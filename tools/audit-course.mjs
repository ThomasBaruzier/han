import assert from "node:assert/strict";
import { normalizeBank, parseExplanation, stimulusTexts } from "../src/bank.js";
import { createExam, examAvailability } from "../src/exams.js";
import { missingEvidence } from "../src/learning.js";
import { mergeReadings, questionReadings } from "../src/readings.js";
import {
  allScope, defaultScope, getScope, normalizeScope, scopeIndex
} from "../src/scope.js";
import { createState } from "../src/storage.js";
import { checkDrills } from "./check-drills.mjs";

const KOREAN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/gu;
const TYPOGRAPHIC = /[\u00ab\u00bb\u00b7\u2010-\u201f\u2026\u2190\u2191\u2193-\u2199]/u;

const COUNTRIES = [
  "korea", "japan", "china", "usa", "uk", "france", "germany",
  "finland", "russia", "canada", "australia", "brazil", "thailand", "vietnam"
];

const PRIMARY_VERBS = [
  "go", "come", "meet", "buy", "see", "eat", "drink", "read", "photograph",
  "learn", "teach", "rest", "sleep", "wait", "make", "sit", "open", "close",
  "give", "receive", "sell", "send", "do", "study", "exercise", "homework",
  "converse", "speak", "work", "phone", "clean", "laundry", "cook", "sing",
  "shower", "wash-face", "shop", "hike", "drive", "marry"
];

const REQUIRED_RULES = {
  1: [
    "foundation.final-consonant", "topic.consonant", "topic.vowel",
    "identity.consonant", "identity.vowel", "also"
  ],
  2: [
    "foundation.final-vowel", "object.consonant", "object.vowel",
    "present.consonant-a", "present.consonant-eo", "present.a-merge",
    "present.o-a", "present.i-eo", "present.ha"
  ],
  3: [
    "location.destination", "location.action", "past.consonant-a",
    "past.consonant-eo", "past.a-merge", "past.o-a", "past.i-eo", "past.ha"
  ],
  4: [
    "subject.consonant", "subject.vowel", "location.static",
    "location.position", "location.floor", "location.presence", "join.nouns"
  ],
  5: [
    "quantity.native", "quantity.short", "quantity.counter", "request.order",
    "service.exchange", "desire.form", "desire.reply"
  ],
  6: [
    "time.at", "time.clock", "time.relative", "time.question",
    "suggest.vowel", "suggest.consonant", "suggest.reply", "number.minutes"
  ],
  7: [
    "shopping.point", "shopping.wear", "shopping.have", "shopping.describe",
    "present.eu", "past.eu", "trial.form", "trial.use", "price.read",
    "price.bundle", "price.total", "shopping.exchange"
  ]
};

const HANDOUT = {
  1: [
    "학교", "부엌", "독일", "핀란드", "돈", "산", "돋보기", "밭",
    "한국", "캐나다", "꽃", "달", "프랑스", "호주", "일본", "봄",
    "김치", "집", "숲", "강", "공", "가방", "중국", "브라질",
    "학생", "미국", "미용사", "회사원", "낚시", "눈", "눈", "선생님",
    "의사", "옷", "낮", "요리사", "교수", "사람", "태국", "영화배우",
    "은행원", "영국", "베트남", "경찰", "나라", "공무원", "러시아",
    "간호사", "말", "말", "불", "곰"
  ],
  2: [
    "친구", "그리고", "교실", "공부", "사다", "운동", "빵집", "읽다",
    "하다", "책", "우유", "한학촌", "오늘", "만나다", "밥", "체육관",
    "보다", "매점", "한국어", "마시다", "사진", "어디", "기숙사", "딸기",
    "빵", "식당", "지금", "배우다", "계명대", "포도", "커피", "텔레비전",
    "콜라", "뭐 / 무엇", "우리", "찍다", "이야기", "커피숍", "오렌지",
    "음료수", "도서관", "가르치다", "먹다", "어학당", "주스", "서점",
    "컴퓨터", "수박"
  ],
  3: [
    "장소", "시장", "은행", "산", "편의점", "공원", "백화점", "영화관",
    "병원", "약국", "요리하다", "빨래하다", "숙제하다", "노래하다",
    "샤워하다", "쇼핑하다", "오다", "가다", "청소하다", "전화하다",
    "기다리다", "맥주", "시내", "사과", "어제", "어디", "집", "쉬다",
    "등산하다", "옷", "친구", "사진", "찍다", "친구 집", "파티하다", "노래방"
  ],
  4: [
    "위치", "몇 층", "왼쪽", "오른쪽", "옆", "위", "뒤", "아래", "앞", "안",
    "일", "이", "삼", "사", "오", "육", "칠", "팔", "구", "십", "숫자",
    "사물", "옷장", "노트북", "옷", "책상", "컵", "지우개", "연필", "필통",
    "베개", "이불", "침대", "휴대전화", "시계", "의자", "가방", "우산",
    "가게", "가구점", "구두", "신발", "있다", "없다", "냉장고", "화장실",
    "컴퓨터", "제", "살다", "방"
  ],
  5: [
    "음식", "비빔밥", "김밥", "라면", "돈가스", "떡볶이", "만두", "우동",
    "불고기", "식사", "음료수", "녹차", "커피", "아이스커피", "콜라",
    "주스", "물", "맥주", "우유", "토마토", "바나나", "오렌지", "사과",
    "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉",
    "열", "샌드위치"
  ],
  6: [
    "하루 일과", "일어나다", "세수하다", "아침을 먹다", "이를 닦다",
    "점심을 먹다", "저녁을 먹다", "숙제", "텔레비전", "자다", "시간",
    "아침", "점심", "저녁", "밤", "월요일", "화요일", "수요일", "목요일",
    "금요일", "토요일", "일요일", "주말", "평일", "그저께", "어제", "오늘",
    "내일", "모레", "같이", "무슨", "태권도", "좋다", "보통", "언제", "학교",
    "몇 시", "오전", "오후"
  ],
  7: [
    "옷가게", "모자", "티셔츠", "선글라스", "청바지", "치마", "바지", "부츠",
    "운동화", "입다", "신다", "쓰다", "마트", "비누", "수건", "휴지", "치약",
    "칫솔", "과자", "사탕", "초콜릿", "아이스크림", "케이크", "물건",
    "그럼", "이", "그", "저", "너무", "카메라", "모두", "한번", "수박",
    "합계", "원피스", "얼마예요?", "어때요?", "이거 주세요.", "있다", "없다",
    "맛있다", "맛없다", "많다", "적다", "크다", "작다", "싸다", "비싸다",
    "돈", "십 원", "오십 원", "백 원", "오백 원", "천 원", "오천 원",
    "만 원", "오만 원", "십만 원", "백만 원", "천만 원"
  ]
};

function selection(lessons, vocabulary = [], expansion = false) {
  return { lessons, vocabulary, expansion };
}

function ids(questions) {
  return new Set(questions.map(question => question.id));
}

function displayedTexts(bank, question) {
  const refs = new Set([
    question.lexicalId,
    ...question.meaningRefs,
    ...Object.values(question.optionLex)
  ].filter(Boolean));

  return [
    question.prompt,
    ...question.options,
    ...Object.values(question.optionGloss),
    ...stimulusTexts(question.stimulus),
    ...parseExplanation(question.explanation).map(line => {
      return line.parts.map(part => part.text).join("");
    }),
    ...[...refs].flatMap(id => {
      const entry = bank.lex.get(id);
      return [entry.ko, entry.meaning];
    })
  ];
}

function checkReadings(bank) {
  const used = new Set();
  const missing = new Map();
  const excluded = new Set();
  const errors = [];

  for (const question of bank.questions) {
    for (const text of displayedTexts(bank, question)) {
      if (TYPOGRAPHIC.test(text)) {
        errors.push(`${question.id}: typographic punctuation in ${text}`);
      }

      for (const token of text.match(KOREAN) ?? []) {
        used.add(token);

        if (!bank.readings.has(token)) {
          if (!missing.has(token)) {
            missing.set(token, new Set());
          }
          missing.get(token).add(question.id);
        } else if (bank.readings.get(token) === null) {
          excluded.add(token);
        }
      }
    }

    for (const option of question.options) {
      if (/요요(?:[.!?]|$)/u.test(option)) {
        errors.push(`${question.id}: duplicated polite ending in ${option}`);
      }

      if (
        /[가-힣]/u.test(option) && /[.!?]\s*$/u.test(option)
        && !Object.hasOwn(question.optionLex, option)
        && !Object.hasOwn(question.optionGloss, option)
      ) {
        errors.push(`${question.id}: missing sentence translation for ${option}`);
      }
    }

    for (const token of question.answer.match(KOREAN) ?? []) {
      if (
        bank.readings.get(token) === null
        && /^[가-힣]+$/u.test(token)
        && !question.coverageKeys.includes("find-error")
      ) {
        errors.push(`${question.id}: excluded correct reading ${token}`);
      }
    }
  }

  for (const [token, questions] of missing) {
    errors.push(`Missing reading ${token}: ${[...questions].join(", ")}`);
  }

  for (const [token, reading] of bank.readings) {
    if (!reading) {
      continue;
    }

    const descriptions = [reading.description, ...reading.contexts.values()];

    for (const note of descriptions) {
      if (note && TYPOGRAPHIC.test(`${note.label} ${note.text}`)) {
        errors.push(`${token}: typographic punctuation in reading help.`);
      }
    }

    for (const [id, note] of reading.contexts) {
      const contextual = questionReadings(bank.byId.get(id), bank.readings);
      assert.deepEqual(contextual.get(token).description, note, `${id}: ${token}`);
    }
  }

  const unused = [...bank.readings.keys()].filter(token => !used.has(token));
  console.log(
    `Readings: ${used.size} displayed, ${excluded.size} excluded, `
      + `${unused.length} unused.`
  );

  assert.equal(errors.length, 0, errors.join("\n"));
}

function checkContexts(bank) {
  function lookup(id, token) {
    const question = bank.byId.get(id);
    const reading = questionReadings(question, bank.readings).get(token);
    assert.ok(reading, `${id}: missing reading for ${token}.`);
    return reading;
  }

  for (const [id, token, expected] of [
    ["cp023", "원", /job/i],
    ["ev005", "어", /language/i],
    ["eu701", "어", /ending/i],
    ["sg401", "이", /subject/i],
    ["sg406", "가", /subject/i],
    ["fl401", "이", /two/i],
    ["ct505", "네", /four/i],
    ["qc501", "네", /four/i],
    ["rr701", "안", /not/i],
    ["dm703", "저", /away/i],
    ["or504", "가", /speaker a/i],
    ["or504", "나", /speaker b/i],
    ["ds513", "가", /speaker a/i],
    ["ds513", "나", /speaker b/i],
    ["eu715", "고", /connects/i],
    ["eu716", "고", /desire/i],
    ["ds501", "고", /desire/i],
    ["jn505", "저", /humble/i],
    ["ar603", "이", /two/i],
    ["ar601", "가", /speaker a/i],
    ["su601", "가", /stem/i],
    ["su607", "을", /suggestion/i],
    ["su611", "을", /suggestion/i],
    ["gr009", "을", /object/i],
    ["tr706", "가", /go/i],
    ["eu705", "나", /syllable/i],
    ["su606", "살까요", /buy/i],
    ["ac005", "찍어요", /film/i],
    ["ac009", "찍어요", /photograph/i],
    ["wr706", "써요", /write/i]
  ]) {
    assert.match(lookup(id, token).description?.text ?? "", expected, id);
  }

  for (const [id, token, expected] of [
    ["hw105", "눈", "snow"], ["hw106", "눈", "eye"],
    ["hw107", "말", "horse"], ["hw108", "말", "speech"],
    ["fq711", "쓰다", "wear-head"], ["fq712", "쓰다", "write"],
    ["fq448", "있다", "be-located"], ["fq736", "있다", "have"],
    ["fq449", "없다", "not-located"], ["fq737", "없다", "not-have"],
    ["fq728", "이", "this"], ["fq420", "이", "sino-2"],
    ["ar601", "네", "yes"],
    ["cp030", "저", "i-polite"], ["fq730", "저", "that-far"]
  ]) {
    assert.deepEqual(lookup(id, token).lexicalIds, [expected], `${id}: ${token}`);
  }

  assert.match(bank.readings.get("원").description.text, /currency/i);
  for (const [token, ending] of [
    ["커피숍에", ["be"]], ["커피숍에서", ["be", "seo"]], ["커피숍은", ["beun"]]
  ]) {
    assert.deepEqual(bank.readings.get(token).segments, [
      "keo", "pi", "syo", ...ending
    ], token);
  }
  assert.deepEqual(bank.readings.get("맛없어요").segments, [
    "ma", "deop", "sseo", "yo"
  ]);
  assert.deepEqual(bank.readings.get("체육관에서").segments, [
    "che", "yuk", "kkwa", "ne", "seo"
  ]);

  for (const token of [
    "학생예요", "친구을", "보을까요", "마시을까요", "만나을까요",
    "먹까요", "읽까요", "쓰어", "듣어", "써고"
  ]) {
    assert.equal(bank.readings.get(token), null, token);
  }

  const first = { 이: { reading: "i", contexts: { a: { text: "Two." } } } };
  const second = { 이: { reading: "i", contexts: { b: { text: "This." } } } };
  const merged = mergeReadings(first, second);

  assert.deepEqual(Object.keys(merged.이.contexts), ["a", "b"]);
  assert.deepEqual(Object.keys(first.이.contexts), ["a"]);
  assert.throws(() => mergeReadings(first, first), /duplicate context/);
  assert.throws(() => mergeReadings(first, { 이: "eo" }), /Conflicting/);
  assert.throws(() => mergeReadings(first, { 이: null }), /Conflicting/);
}

function checkHandouts(bank, source) {
  const vocabulary = new Set();
  const groups = source.groups.map(group => ({
    ...group,
    items: Object.fromEntries(Object.entries(group.items).reverse())
  })).reverse();
  const reordered = normalizeBank({ ...source, groups });

  for (const lesson of bank.syllabus.lessons.values()) {
    const { id, handout, alsoCore } = lesson;
    const revision = getScope(bank, selection([], [id]));
    const full = scopeIndex(bank, selection([id]));
    assert.deepEqual(ids(getScope(reordered, selection([], [id]))), ids(revision));
    assert.deepEqual(scopeIndex(reordered, selection([id])).activeIds, full.activeIds);
    const assessed = new Set();
    const spellings = [...handout].map(key => bank.lex.get(key).ko);

    assert.deepEqual(
      spellings.sort(), [...HANDOUT[id]].sort(),
      `Lesson ${id}: official handout inventory changed.`
    );
    assert.equal(revision.length, handout.size, `Lesson ${id} handout size.`);

    for (const question of revision) {
      const target = bank.targets.get(question.primaryTargetId);

      assert.equal(target?.kind, "lexical", question.id);
      assert.ok(handout.has(target.lexicalId), question.id);
      assert.ok(full.activeIds.has(question.id), question.id);
      assert.ok(!assessed.has(target.lexicalId), question.id);
      assert.equal(question.stimulus, null, question.id);

      assessed.add(target.lexicalId);
      vocabulary.add(target.lexicalId);
    }

    assert.deepEqual(assessed, handout, `Lesson ${id} handout coverage.`);

    for (const word of alsoCore) {
      assert.ok(full.units.has(`lex:${word}`), `Lesson ${id}: missing ${word}.`);
    }

    for (const rule of REQUIRED_RULES[id]) {
      assert.ok(
        full.byTarget.get(rule)?.size >= 2,
        `Lesson ${id}: insufficient examples for ${rule}.`
      );
    }

    assert.ok(
      full.questions.some(q => q.exerciseKind === "reading"),
      `Lesson ${id}: no reading comprehension.`
    );

    console.log(
      `Lesson ${id}: ${full.questions.length} core questions, `
        + `${handout.size} handout meanings.`
    );
  }

  for (const [lesson, words] of [
    [1, ["snow", "eye", "horse", "speech", "police", "movie-actor"]],
    [2, ["photograph", "keimyung-short"]],
    [3, ["photograph", "have-party"]],
    [4, ["be-located", "not-located", "sino-2"]],
    [7, ["have", "not-have", "wear-head", "this", "that-far"]]
  ]) {
    for (const word of words) {
      assert.ok(
        bank.syllabus.lessons.get(lesson).handout.has(word),
        `Lesson ${lesson}: incorrect handout sense for ${word}.`
      );
    }
  }

  const lessons = [...bank.syllabus.lessons.keys()];
  const all = getScope(bank, selection([], lessons));

  assert.equal(all.length, vocabulary.size, "Duplicate handout assessment.");
  console.log(`Handouts: ${vocabulary.size} distinct assessed meanings.`);
}

function checkScopes(bank) {
  const { midterm, final, lessons } = bank.syllabus;
  const course = [...lessons.keys()];

  assert.deepEqual(midterm, [1, 2, 3]);
  assert.deepEqual(final, [4, 5, 6, 7]);
  assert.deepEqual(course, [1, 2, 3, 4, 5, 6, 7]);

  const recommended = selection(final, midterm);
  assert.deepEqual(defaultScope(bank), recommended);
  assert.deepEqual(allScope(bank), selection(course));

  const midtermIds = ids(getScope(bank, selection(midterm)));
  const finalIds = ids(getScope(bank, selection(final)));
  const expanded = ids(getScope(bank, selection(midterm, [], true)));

  for (const id of ["pl032", "pl039", "ev048", "ev049", "ac020", "ac028"]) {
    assert.ok(!midtermIds.has(id), `${id} unexpectedly became midterm core.`);
    assert.ok(expanded.has(id), `${id} missing from expanded midterm.`);
    assert.ok(finalIds.has(id), `${id} missing from final core.`);
  }

  const earlyWords = ids(getScope(bank, selection([], midterm)));
  const recommendedIds = ids(getScope(bank, recommended));

  assert.deepEqual(recommendedIds, new Set([...finalIds, ...earlyWords]));

  for (const id of ["gr005", "rd004", "mf101"]) {
    assert.ok(!recommendedIds.has(id), `${id} leaked into vocabulary revision.`);
  }

  assert.ok(recommendedIds.has("cp001"));
  assert.ok(recommendedIds.has("hw101"));

  const complete = getScope(bank, allScope(bank, true));

  assert.equal(complete.length, bank.questions.length);
  assert.equal(ids(complete).size, complete.length);

  const handouts = new Map(course.map(id => {
    return [id, ids(getScope(bank, selection([], [id])))];
  }));

  for (const expansion of [false, true]) {
    for (const scope of [
      selection(midterm), selection(final), recommended, allScope(bank),
      selection([], course)
    ]) {
      const index = scopeIndex(bank, { ...scope, expansion });
      for (const [id, examples] of index.byTarget) {
        const record = { successfulExamples: [...examples] };
        assert.deepEqual(
          missingEvidence(bank, bank.targets.get(id), record), [],
          `Insufficient examples for ${id} in lessons ${scope.lessons}.`
        );
      }
    }

    const full = new Map(course.map(id => {
      return [id, ids(getScope(bank, selection([id], [], expansion)))];
    }));

    for (let mask = 1; mask < 3 ** course.length; mask += 1) {
      const scope = selection([], [], expansion);
      const expected = new Set();
      let remaining = mask;

      for (const id of course) {
        const mode = remaining % 3;
        remaining = Math.floor(remaining / 3);

        if (!mode) {
          continue;
        }

        const source = mode === 1 ? handouts : full;
        const destination = mode === 1 ? scope.vocabulary : scope.lessons;
        destination.push(id);

        for (const questionId of source.get(id)) {
          expected.add(questionId);
        }
      }

      const actual = getScope(bank, scope);
      assert.equal(actual.length, expected.size, `Selection ${mask}: size.`);
      assert.ok(
        actual.every(question => expected.has(question.id)),
        `Selection ${mask}: unexpected question.`
      );
    }
  }

  assert.deepEqual(
    normalizeScope(bank, selection([7, 4], [4, 1, 2])),
    selection([4, 7], [1, 2])
  );

  for (const value of [
    selection([]), selection([4, 4]), selection([999999]),
    selection([0]), selection(["4"]), selection([4], [2, 2]),
    selection([4], [], "yes")
  ]) {
    assert.throws(() => normalizeScope(bank, value), /Curriculum/);
  }

  for (const scope of [
    selection(midterm), selection(final), recommended,
    selection([], course), allScope(bank, true)
  ]) {
    const index = scopeIndex(bank, scope);

    const allTopics = bank.syllabus.topics.flatMap(topic => {
      const questions = scopeIndex(bank, scope, topic.value).questions;
      assert.ok(questions.every(question => question.category === topic.value));
      return questions;
    });

    assert.deepEqual(ids(allTopics), index.activeIds);
    assert.equal(allTopics.length, index.questions.length);
  }
}

function checkMidterm(bank) {
  const midterm = ids(getScope(bank, selection([1, 2, 3], [], true)));
  assert.equal(new Set(PRIMARY_VERBS).size, 40);

  for (const verb of PRIMARY_VERBS) {
    for (const tense of ["present", "past"]) {
      const id = `conjugation:${verb}:${tense}`;
      const example = bank.examples.get(id);

      assert.ok(example, `Missing ${id}.`);
      assert.ok(example.questionIds.some(key => {
        const question = bank.byId.get(key);
        return midterm.has(key) && question.exerciseKind === "conjugation"
          && question.lexicalId === verb;
      }), `No direct midterm assessment for ${id}.`);
    }
  }

  const flags = bank.questions.filter(q => q.stimulus?.type === "flag");

  assert.deepEqual(
    new Set(flags.map(q => q.stimulus.country)), new Set(COUNTRIES)
  );

  for (const question of flags) {
    const { country } = question.stimulus;
    const target = bank.targets.get(question.primaryTargetId);

    assert.equal(target.lexicalId, country, question.id);
    assert.equal(question.answer, bank.lex.get(country).ko, question.id);
    assert.notEqual(question.exampleId, `vocabulary:${country}:en-ko`);
    assert.equal(question.vocabularyLessons.length, 0);
  }

  const photo = bank.byId.get("mr306");
  assert.match(photo.answer, /friend took photos yesterday/i);
  assert.match(photo.answer, /speaker is viewing photos now/i);
  assert.doesNotMatch(photo.answer, /looking at it|same photo/i);

  for (const [id, alternative] of [
    ["vf001", "보아요"], ["vf002", "마시어요"], ["vf003", "배우어요"],
    ["vf004", "가르치어요"], ["vf052", "주어요"], ["vf059", "주었어요"]
  ]) {
    const question = bank.byId.get(id);
    if (question.options.includes(alternative)) {
      assert.match(question.prompt, /\bcontracted\b/i, id);
    }
  }
}

function checkAnswerKeys(bank) {
  const expected = {
    gr002: "은",
    gr004: "는",
    gr009: "을",
    gr010: "를",
    gr030: "피에르 씨도 학생이에요.",
    vf001: "봐요",
    vf009: "읽어요",
    vf051: "닫아요",
    vf054: "팔아요",
    mg110: "은 / 는",
    sg405: "이",
    sg410: "가",
    lo409: "에 / 에서",
    lo410: "에 / 에 / 에서",
    pn405: "오른쪽",
    fl401: "삼 층",
    fl406: "2 and 3",
    nu501: "하나",
    nu506: "한",
    nu509: "네",
    ct502: "병",
    ct503: "잔",
    ct509: "물 네 병",
    ta607: "에 / 에서",
    tc602: "14:10",
    tc603: "여덟 시 삼십 분",
    dy603: "월요일",
    su601: "갈까요?",
    su602: "볼까요",
    su604: "만날까요",
    su607: "먹을까요",
    su611: "만들까요?",
    wr701: "입어요",
    wr702: "신어요",
    wr703: "써요",
    eu701: "써요",
    eu702: "커요",
    eu703: "아파요",
    eu704: "바빠요",
    eu705: "나빠요",
    eu706: "예뻐요",
    eu707: "배고파요",
    eu708: "썼어요",
    eu709: "컸어요",
    eu710: "아팠어요",
    eu711: "바빴어요",
    eu712: "나빴어요",
    eu713: "예뻤어요",
    eu714: "배고팠어요",
    eu715: "크고",
    eu716: "쓰고",
    tr707: "들어 보세요",
    px707: "3,500 won",
    rr701: "청바지",
    rr705: "5,000 won",
    pa601: "만났어요",
    pa602: "오후 세 시에 빨래했어요.",
    pa701: "청바지를 샀어요.",
    pa702: "비쌌어요"
  };

  for (const [id, answer] of Object.entries(expected)) {
    assert.equal(bank.byId.get(id)?.answer, answer, `Unexpected answer for ${id}.`);
  }
}

function checkAssessment(bank) {
  for (const [id, target] of [
    ["mc306", "lex:come:ko-en"],
    ["ca604", "time.at"],
    ["sc602", "time.question"],
    ["jn405", "join.nouns"],
    ["or511", "request.order"],
    ["ds513", "desire.reply"],
    ["eu716", "present.eu"],
    ["rr701", null],
    ["rr705", null],
    ["pa601", null],
    ["pa602", null],
    ["pa701", null],
    ["pa702", null]
  ]) {
    assert.equal(bank.byId.get(id)?.primaryTargetId, target, id);
  }

  const come = bank.byId.get("mc306");
  assert.match(come.instruction, /커피숍에 와요/);
  assert.match(come.answer, /comes to the coffee shop/i);
  assert.ok(come.options.every(option => !/[가-힣]/u.test(option)));

  for (const id of [
    "su601", "su602", "su603", "su604", "su607", "su608", "su609",
    "su610", "su611", "su612"
  ]) {
    const question = bank.byId.get(id);
    assert.match(question.instruction, /까요/u, id);
    assert.ok(!question.instruction.includes(question.answer), id);
    assert.match(question.answer, /까요\??$/u, id);
    assert.match(question.explanation, /requested ending/i, id);
  }

  for (const question of bank.questions) {
    if (question.primaryTargetId === "request.order") {
      assert.ok(question.options.some(option => !option.includes("주세요")), question.id);
    }
  }

  const desire = bank.byId.get("eu716");
  assert.doesNotMatch(desire.optionGloss["쓰고"], /and$/i);
  assert.match(desire.optionGloss["쓰고"], /want to wear/i);

  const clocks = bank.targets.get("time.clock");
  assert.deepEqual(new Set(clocks.evidence.keys()), new Set(["minutes", "period"]));

  for (const [name, examples] of clocks.evidence) {
    assert.ok(examples.size >= 2, `Insufficient ${name} clock examples.`);

    for (const id of examples) {
      assert.equal(bank.examples.get(id).evidence, name, id);
      assert.equal(bank.examples.get(id).primaryTargetId, clocks.id, id);
    }
  }

  for (const question of bank.questions) {
    if (question.primaryTargetId === null) {
      assert.equal(question.evidence, null, question.id);
      continue;
    }

    const target = bank.targets.get(question.primaryTargetId);
    assert.ok(target.exampleIds.has(question.exampleId), question.id);

    if (question.evidence !== null) {
      const group = target.evidence.get(question.evidence);
      assert.ok(group.has(question.exampleId), question.id);
    }
  }
}

function checkBlueprints(bank, random) {
  const learning = createState(bank).learning;
  const midterm = selection(bank.syllabus.midterm);
  const final = selection(bank.syllabus.final);

  const plans = [
    [midterm, {
      reading: 3,
      "contextual-application": 3,
      "present-forms": 3,
      "past-forms": 3,
      "particles-identity": 6,
      vocabulary: 12
    }],
    [final, {
      reading: 2,
      "contextual-application": 2,
      "particles-identity": 5,
      "present-forms": 2,
      "past-forms": 2,
      numbers: 3,
      time: 3,
      shopping: 3,
      vocabulary: 8
    }]
  ];

  for (const [scope, expected] of plans) {
    const available = examAvailability(bank, learning, { scope });

    assert.equal(available.syllabus.count, 30);
    assert.equal(available.practised.available, false);
    assert.equal(available.fresh.available, false);

    for (let seed = 1; seed <= 6; seed += 1) {
      const exam = createExam(bank, learning, { scope, random: random(seed) });
      const counts = {};
      const represented = new Set();

      for (const item of exam.items) {
        const question = bank.byId.get(item.id);
        const key = question.examStratum;
        counts[key] = (counts[key] ?? 0) + 1;

        const lesson = scope.lessons.includes(question.lesson)
          ? question.lesson
          : question.coreLessons.find(id => scope.lessons.includes(id));

        represented.add(lesson);
      }

      assert.deepEqual(counts, expected, `Unexpected exam plan: ${scope.lessons}.`);
      assert.deepEqual(represented, new Set(scope.lessons));
    }
  }

  for (const lesson of bank.syllabus.lessons.keys()) {
    for (const scope of [selection([lesson]), selection([], [lesson])]) {
      const index = scopeIndex(bank, scope);
      const exam = createExam(bank, learning, { scope, random: random(lesson) });

      assert.equal(exam.items.length, Math.min(30, index.examples.size));
      assert.ok(exam.items.every(item => index.activeIds.has(item.id)));
      assert.equal(
        new Set(exam.items.map(item => bank.byId.get(item.id).exampleId)).size,
        exam.items.length
      );
    }
  }
}

export function auditCourse(bank, source, random) {
  checkHandouts(bank, source);
  checkScopes(bank);
  checkMidterm(bank);
  checkAnswerKeys(bank);
  checkAssessment(bank);
  checkReadings(bank);
  checkContexts(bank);
  checkBlueprints(bank, random);

  const copy = structuredClone(source);
  copy.readings.학교 = "hak gyo";

  const changed = normalizeBank(copy);
  assert.equal(changed.revision, bank.revision);
  assert.deepEqual(changed.manifest, bank.manifest);

  assert.ok(bank.questions.some(question => {
    return question.exerciseKind === "particle" && question.options.length > 4;
  }), "Missing extended grammar pools.");

  const drills = checkDrills(bank);

  console.log(
    `Structured exercises: ${drills.questions} questions, `
      + `${drills.examples} examples, ${drills.types} stimulus types.`
  );
}
