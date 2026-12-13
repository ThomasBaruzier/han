import { digitalTime } from "./content/numbers.js";

const SVG = "http://www.w3.org/2000/svg";
const RED = "#c8102e";
const BLUE = "#012169";
const WHITE = "#fff";
const GOLD = "#ffde00";

function svg(tag, attrs, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) {
    element.setAttribute(key, value);
  }
  element.append(...children);
  return element;
}

function graphic(width, height, label, className, ...children) {
  const drawing = svg("svg", {
    class: className,
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    role: "img",
    "aria-label": label,
    focusable: "false"
  }, ...children);
  drawing.style.maxWidth = "100%";
  drawing.style.height = "auto";
  return drawing;
}

function rect(x, y, width, height, fill, extra = {}) {
  return svg("rect", { x, y, width, height, fill, ...extra });
}

function circle(cx, cy, r, fill) {
  return svg("circle", { cx, cy, r, fill });
}

function path(d, fill) {
  return svg("path", { d, fill });
}

function text(x, y, value, size, fill = "currentColor") {
  return svg("text", {
    x, y, fill,
    "text-anchor": "middle",
    "dominant-baseline": "central",
    "font-size": size,
    "font-weight": 600
  }, String(value));
}

function point(cx, cy, radius, degrees) {
  const angle = degrees * Math.PI / 180;
  return [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)];
}

function clock(stimulus) {
  const { hour, minute } = stimulus;
  const start = hour % 12 || 12;
  const end = hour % 12 + 1;
  const short = minute === 0 ? `points to ${start}`
    : minute < 30 ? `is between ${start} and ${end}, nearer ${start}`
      : minute === 30 ? `is halfway between ${start} and ${end}`
        : `is between ${start} and ${end}, nearer ${end}`;
  const long = minute % 5 === 0
    ? `points to ${minute / 5 || 12}`
    : `is ${minute % 5} ticks after ${Math.floor(minute / 5) || 12}`;
  const label = `Clock. The short hand ${short}. The long hand ${long}.`;
  const face = graphic(240, 240, label, "stimulus-clock",
    svg("circle", {
      cx: 120, cy: 120, r: 116, fill: "var(--surface, white)",
      stroke: "currentColor", "stroke-width": 3
    })
  );

  for (let tick = 0; tick < 60; tick += 1) {
    const major = tick % 5 === 0;
    const [x1, y1] = point(120, 120, major ? 99 : 105, tick * 6);
    const [x2, y2] = point(120, 120, 110, tick * 6);
    face.append(svg("line", {
      x1, y1, x2, y2,
      stroke: "currentColor",
      "stroke-width": major ? 2.5 : 1,
      opacity: major ? 1 : 0.55
    }));
    if (major) {
      const [x, y] = point(120, 120, 85, tick * 6);
      face.append(text(x, y, tick / 5 || 12, 17));
    }
  }

  function hand(angle, radius, width, color) {
    const [x2, y2] = point(120, 120, radius, angle);
    return svg("line", {
      x1: 120, y1: 120, x2, y2,
      stroke: color, "stroke-width": width, "stroke-linecap": "round"
    });
  }

  face.append(
    hand((hour % 12) * 30 + minute / 2, 58, 8, "currentColor"),
    hand(minute * 6, 96, 4, "var(--explanation-inspect, currentColor)"),
    circle(120, 120, 6, "currentColor")
  );
  return face;
}

function digital(stimulus) {
  const display = document.createElement("time");
  display.className = "stimulus-digital";
  display.dateTime = digitalTime(stimulus.hour, stimulus.minute);
  display.textContent = display.dateTime;
  return display;
}

function card(x, y, name, primary) {
  const fill = primary ? "var(--accent-soft, #e5eee1)" : "var(--surface, white)";
  const stroke = primary ? "var(--accent, currentColor)" : "currentColor";

  return svg("g", {},
    rect(x - 56, y - 26, 112, 52, fill, {
      rx: 9, stroke, "stroke-width": 2
    }),
    text(x, y, name, 18, stroke)
  );
}

function position({ subject, reference, relation }) {
  const subjectCard = (x, y) => card(x, y, subject, true);
  const referenceCard = (x, y) => card(x, y, reference, false);

  if (relation === "left" || relation === "right") {
    const left = relation === "left";
    const order = left ? [subject, reference] : [reference, subject];
    return graphic(320, 100, `From left to right: ${order.join(", ")}.`,
      "stimulus-position",
      subjectCard(left ? 78 : 242, 50),
      referenceCard(left ? 242 : 78, 50)
    );
  }

  if (relation === "above" || relation === "below") {
    const above = relation === "above";
    const order = above ? [subject, reference] : [reference, subject];
    return graphic(320, 176, `From top to bottom: ${order.join(", ")}.`,
      "stimulus-position",
      subjectCard(160, above ? 43 : 133),
      referenceCard(160, above ? 133 : 43)
    );
  }

  if (relation === "inside" || relation === "outside") {
    const inside = relation === "inside";
    const label = inside
      ? `The outline labeled ${reference} surrounds ${subject}.`
      : `The outline labeled ${reference} does not surround ${subject}.`;
    const center = inside ? 160 : 88;
    return graphic(320, 166, label, "stimulus-position",
      rect(center - 78, 8, 156, 150, "none", {
        rx: 12, stroke: "currentColor", "stroke-width": 2
      }),
      text(center, 35, reference, 18),
      subjectCard(inside ? center : 247, inside ? 99 : 83)
    );
  }

  const front = relation === "in-front";
  const near = front ? subject : reference;
  const far = front ? reference : subject;
  const label = `Two overlapping cards. ${near} covers part of ${far}.`;

  return graphic(320, 170, label, "stimulus-position",
    rect(73, 12, 174, 107, "var(--surface, white)", {
      rx: 10, stroke: "currentColor", "stroke-width": 2
    }),
    text(160, 43, far, 18),
    rect(93, 71, 134, 86, "var(--accent-soft, #e5eee1)", {
      rx: 10, stroke: "var(--accent, currentColor)", "stroke-width": 3
    }),
    text(160, 114, near, 18)
  );
}

function star(x, y, radius, fill, points = 5, rotation = 0) {
  const coords = [];
  const inner = points === 5 ? 0.382 : 0.444;

  for (let i = 0; i < points * 2; i += 1) {
    const angle = rotation + i * 180 / points;
    const [px, py] = point(x, y, radius * (i % 2 ? inner : 1), angle);
    coords.push(`${px.toFixed(3)},${py.toFixed(3)}`);
  }

  return svg("polygon", { points: coords.join(" "), fill });
}

function stripes(colors, vertical = false) {
  const size = (vertical ? 300 : 200) / colors.length;
  return colors.map((color, index) => vertical
    ? rect(index * size, 0, size + 0.1, 200, color)
    : rect(0, index * size, 300, size + 0.1, color)
  );
}

function unionJack() {
  return svg("g", {},
    rect(0, 0, 300, 150, BLUE),
    path(
      "M0 0H33.54L300 133.23V150H266.46L0 16.77Z"
        + "M300 0H266.46L0 133.23V150H33.54L300 16.77Z",
      WHITE
    ),
    path(
      "M0 0L150 75H127.64L0 11.18Z"
        + "M300 0H277.64L127.64 75H150Z"
        + "M300 150L150 75H172.36L300 138.82Z"
        + "M0 150H22.36L172.36 75H150Z",
      RED
    ),
    rect(125, 0, 50, 150, WHITE),
    rect(0, 50, 300, 50, WHITE),
    rect(135, 0, 30, 150, RED),
    rect(0, 60, 300, 30, RED)
  );
}

function korea() {
  const center = svg("g", { transform: "translate(150 100) rotate(33.69)" },
    circle(0, 0, 50, "#cd2e3a"),
    path(
      "M-50 0A25 25 0 0 0 0 0A25 25 0 0 1 50 0A50 50 0 0 1-50 0Z",
      "#0047a0"
    )
  );

  function trigram(x, y, rotation, broken) {
    const group = svg("g", {
      transform: `translate(${x} ${y}) rotate(${rotation})`
    });
    for (let i = 0; i < 3; i += 1) {
      const left = i * 12.5 - 16.67;
      if (broken.includes(i)) {
        group.append(
          rect(left, -25, 8.33, 22.92, "#000"),
          rect(left, 2.08, 8.33, 22.92, "#000")
        );
      } else {
        group.append(rect(left, -25, 8.33, 50, "#000"));
      }
    }
    return group;
  }

  return [
    rect(0, 0, 300, 200, WHITE), center,
    trigram(73.73, 49.15, 33.69, []),
    trigram(226.27, 150.85, 33.69, [0, 1, 2]),
    trigram(226.27, 49.15, -33.69, [0, 2]),
    trigram(73.73, 150.85, -33.69, [1])
  ];
}

function china() {
  const elements = [rect(0, 0, 300, 200, "#de2910"), star(50, 50, 30, GOLD)];
  for (const [x, y] of [[100, 20], [120, 40], [120, 70], [100, 90]]) {
    const angle = Math.atan2(50 - x, y - 50) * 180 / Math.PI;
    elements.push(star(x, y, 10, GOLD, 5, angle));
  }
  return elements;
}

function usa() {
  const elements = [rect(0, 0, 300, 158, WHITE)];
  const stripe = 158 / 13;

  for (let row = 0; row < 13; row += 2) {
    elements.push(rect(0, row * stripe, 300, stripe, "#b31942"));
  }

  elements.push(rect(0, 0, 120, 7 * stripe, "#0a3161"));
  for (let row = 0; row < 9; row += 1) {
    const even = row % 2 === 0;
    for (let col = 0; col < (even ? 6 : 5); col += 1) {
      elements.push(star(
        (even ? 10 : 20) + 20 * col, (row + 1) * stripe * 0.7, 3.75, WHITE
      ));
    }
  }
  return elements;
}

function canada() {
  return [
    rect(0, 0, 300, 150, WHITE),
    rect(0, 0, 75, 150, "#d52b1e"),
    rect(225, 0, 75, 150, "#d52b1e"),
    path(
      "M150 13L160 32Q162 36 165 34L175 29L169 61Q168 66 172 63"
        + "L186 48L189 56Q190 58 193 57L211 54L205 73Q204 76 207 77"
        + "L214 80L181 107Q178 109 180 113L183 121L155 117"
        + "Q152 116 152 120L153 141H147L148 120Q148 116 145 117"
        + "L117 121L120 113Q122 109 119 107L86 80L93 77Q96 76 95 73"
        + "L89 54L107 57Q110 58 111 56L114 48L128 63Q132 66 131 61"
        + "L125 29L135 34Q138 36 140 32Z",
      "#d52b1e"
    )
  ];
}

function australia() {
  return [
    rect(0, 0, 300, 150, BLUE),
    svg("g", { transform: "scale(.5)" }, unionJack()),
    star(75, 112.5, 22.5, WHITE, 7),
    star(225, 125, 10.7, WHITE, 7),
    star(187.5, 65.6, 10.7, WHITE, 7),
    star(225, 25, 10.7, WHITE, 7),
    star(258.3, 55.6, 10.7, WHITE, 7),
    star(240, 81.3, 6.25, WHITE)
  ];
}

function brazil() {
  const stars = [
    [135, 128], [130, 133], [128, 120], [119, 124], [112, 119],
    [140, 131], [154, 145], [158, 140], [166, 137], [171, 140],
    [178, 137], [183, 130], [187, 125], [178, 124], [173, 129],
    [166, 127], [163, 119], [155, 123], [148, 121], [150, 112],
    [144, 115], [134, 110], [121, 108], [112, 102], [148, 136],
    [151, 153], [167, 83]
  ];

  return [
    rect(0, 0, 300, 210, "#009739"),
    path("M25.5 105L150 25.5L274.5 105L150 184.5Z", "#ffdf00"),
    circle(150, 105, 52.5, "#012169"),
    path("M99 92Q155 82 201 117L198 126Q155 92 98 101Z", WHITE),
    ...stars.map(([x, y], i) => star(x, y, i % 3 === 0 ? 2.6 : 1.8, WHITE))
  ];
}

const FLAGS = {
  korea: [200, "White, a red and blue circle and four black trigrams.", korea],
  japan: [200, "A single red circle centered on white.", () => [
    rect(0, 0, 300, 200, WHITE), circle(150, 100, 60, "#bc002d")
  ]],
  china: [200, "Red, one large yellow star and four smaller ones.", china],
  usa: [158, "Red and white stripes with a blue corner of white stars.", usa],
  uk: [150, "Red and white upright and diagonal crosses on blue.", () => [
    unionJack()
  ]],
  france: [200, "Vertical blue, white and red bands.", () => {
    return stripes(["#000091", WHITE, "#e1000f"], true);
  }],
  germany: [180, "Horizontal black, red and gold bands.", () => [
    rect(0, 0, 300, 60, "#000"), rect(0, 60, 300, 60, "#d00"),
    rect(0, 120, 300, 60, "#ffce00")
  ]],
  finland: [183.33, "White with a blue cross offset towards the left.", () => [
    rect(0, 0, 300, 183.33, WHITE),
    rect(83.33, 0, 50, 183.33, "#002f6c"),
    rect(0, 66.67, 300, 50, "#002f6c")
  ]],
  russia: [200, "Horizontal white, blue and red bands.", () => {
    return stripes([WHITE, "#0039a6", "#d52b1e"]);
  }],
  canada: [150, "A red maple leaf on white between red side panels.", canada],
  australia: [150, "Blue, a corner of crosses and six white stars.", australia],
  brazil: [210, "A yellow diamond and a blue starry globe on green.", brazil],
  thailand: [200, "Red, white, wide blue, white and red horizontal bands.", () => {
    return stripes(["#a51931", WHITE, "#2d2a4a", "#2d2a4a", WHITE, "#a51931"]);
  }],
  vietnam: [200, "A single large yellow star centered on red.", () => [
    rect(0, 0, 300, 200, "#da251d"), star(150, 100, 60, "#ff0")
  ]]
};

function flag({ country }) {
  if (!Object.hasOwn(FLAGS, country)) {
    throw new Error(`Unknown flag: ${country}.`);
  }
  const [height, label, draw] = FLAGS[country];
  const drawing = graphic(300, height, `Flag. ${label}`, "stimulus-flag", ...draw());
  drawing.style.forcedColorAdjust = "none";
  return drawing;
}

function table(stimulus, renderText) {
  const { type, title, headings, rows } = stimulus;
  const wrap = document.createElement("div");
  wrap.className = "stimulus-scroll";
  wrap.style.overflowX = "auto";
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", `${title || type} table`);

  const element = document.createElement("table");
  element.className = `stimulus-table stimulus-${type}`;

  if (title) {
    element.createCaption().append(renderText(title));
  }

  const header = element.createTHead().insertRow();
  for (const value of headings) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.append(renderText(value));
    header.append(cell);
  }

  const body = element.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      row.insertCell().append(renderText(value));
    }
  }

  wrap.append(element);
  return wrap;
}

export function createStimulus(stimulus, renderText) {
  if (!stimulus) {
    return null;
  }

  const container = document.createElement("div");
  container.className = "question-stimulus";
  container.lang = "en";

  switch (stimulus.type) {
    case "flag":
      container.append(flag(stimulus));
      break;
    case "clock":
      container.append(clock(stimulus));
      break;
    case "digital":
      container.append(digital(stimulus));
      break;
    case "position":
      container.append(position(stimulus));
      break;
    default:
      container.append(table(stimulus, renderText));
  }

  return container;
}
