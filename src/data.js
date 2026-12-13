import syllabus from "./data/syllabus.json" with { type: "json" };
import sharedLex from "./data/shared/lex.json" with { type: "json" };
import sharedRules from "./data/shared/rules.json" with { type: "json" };
import sharedPools from "./data/shared/pools.json" with { type: "json" };
import sharedReadings from "./data/shared/readings.json" with { type: "json" };
import midtermLex from "./data/midterm/lex.json" with { type: "json" };
import midtermReadings from "./data/midterm/readings.json" with { type: "json" };
import lesson1 from "./data/midterm/lesson-1.json" with { type: "json" };
import lesson2 from "./data/midterm/lesson-2.json" with { type: "json" };
import lesson3 from "./data/midterm/lesson-3.json" with { type: "json" };
import finalLex from "./data/final/lex.json" with { type: "json" };
import finalReadings from "./data/final/readings.json" with { type: "json" };
import lesson4 from "./data/final/lesson-4.json" with { type: "json" };
import lesson5 from "./data/final/lesson-5.json" with { type: "json" };
import lesson6 from "./data/final/lesson-6.json" with { type: "json" };
import lesson7 from "./data/final/lesson-7.json" with { type: "json" };
import drills from "./content/drills.js";
import { mergeReadings } from "./readings.js";

const lessons = [lesson1, lesson2, lesson3, lesson4, lesson5, lesson6, lesson7];

function combine(...sources) {
  const result = {};

  for (const source of sources) {
    for (const [key, value] of Object.entries(source)) {
      if (Object.hasOwn(result, key)) {
        throw new Error(`Duplicate content ID: ${key}.`);
      }
      result[key] = value;
    }
  }

  return result;
}

const groups = lessons.flatMap(({ lesson, groups }, index) => {
  if (lesson !== index + 1) {
    throw new Error(`Expected lesson ${index + 1}, found ${lesson}.`);
  }
  return groups.map(group => ({ ...group, lesson }));
});

export default {
  syllabus,
  lex: combine(sharedLex, midtermLex, finalLex),
  rules: combine(sharedRules, ...lessons.map(pack => pack.rules ?? {}), drills.rules),
  pools: combine(sharedPools, ...lessons.map(pack => pack.pools ?? {})),
  passages: combine(...lessons.map(pack => pack.passages ?? {})),
  groups: [...groups, ...drills.groups],
  readings: mergeReadings(
    sharedReadings, midtermReadings, finalReadings, drills.readings
  )
};
