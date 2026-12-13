import { parseExplanation } from "./bank.js";
import { questionReadings } from "./readings.js";
import { createStimulus } from "./stimuli.js";

export const VIEWS = {
  practice: "Practice",
  exam: "Exam",
  progress: "Progress",
  settings: "Settings"
};

const ICONS = {
  practice: [
    "M12 6.5C9.5 4.6 6 4 2.5 4.8v13.5C6 17.5 9.5 18.1 12 20"
      + "c2.5-1.9 6-2.5 9.5-1.7V4.8C18 4 14.5 4.6 12 6.5Z",
    "M12 6.5V20"
  ],
  exam: [
    "M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12"
      + "a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2",
    "M9.5 3h5A1.5 1.5 0 0 1 16 4.5V7H8V4.5A1.5 1.5 0 0 1 9.5 3Z",
    "m8.5 13.5 2.5 2.5 4.75-5"
  ],
  progress: [
    "M3.5 4v14.5a2 2 0 0 0 2 2h15",
    "m7.5 15 4.25-4.5 3 2.5L21 6.5",
    "M16.5 6.5H21V11"
  ],
  settings: [
    "M3 7.5h3.5M11.5 7.5H21",
    "M6.5 7.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z",
    "M3 16.5h9.5M17.5 16.5H21",
    "M12.5 16.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z"
  ],
  system: [
    "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5"
      + "a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
    "M12 17v3.5M8.5 20.5h7"
  ],
  light: [
    "M16.25 12a4.25 4.25 0 1 1-8.5 0 4.25 4.25 0 1 1 8.5 0Z",
    "M12 2v2M12 20v2M2 12h2M20 12h2",
    "m4.93 4.93 1.42 1.42m11.3 11.3 1.42 1.42",
    "m4.93 19.07 1.42-1.42m11.3-11.3 1.42-1.42"
  ],
  dark: [
    "M20.5 14.1A8.5 8.5 0 0 1 9.9 3.5"
      + " 8.75 8.75 0 1 0 20.5 14.1Z"
  ],
  info: ["M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 1 0 0-19Z", "M12 11v5m0-9v.25"],
  chevron: ["m8 10 4 4 4-4"],
  check: ["m5 12 4 4L19 6"],
  cross: ["m6 6 12 12M18 6 6 18"]
};

const KOREAN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/gu;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const printMedia = window.matchMedia("print");
const mobileHeader = window.matchMedia("(max-width: 60rem)");
const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

let printing = false;
let closeReading = null;
let readingSequence = 0;

function motionAllowed() {
  return !reducedMotion.matches && !printMedia.matches && !printing;
}

export function node(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    if (value !== false && value != null) {
      element.setAttribute(name, value === true ? "" : String(value));
    }
  }

  element.append(...children.flat().filter(child => child != null && child !== false));
  return element;
}

export function button(label, action, className = "button", attributes = {}) {
  const element = node("button", {
    type: "button", class: className, ...attributes
  }, label);
  element.addEventListener("click", action);
  return element;
}

export function heading(text) {
  return node("h1", { class: "view-title", tabindex: "-1" }, text);
}

export function paragraph(text, className = "muted") {
  return node("p", { class: className }, text);
}

export function viewHeader(title, description = null, action = null) {
  return node("header", { class: "view-header" },
    node("div", { class: "view-heading" },
      heading(title),
      description ? paragraph(description, "view-intro") : null
    ),
    action
  );
}

export function icon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");

  for (const [key, value] of Object.entries({
    class: `icon-${name}`,
    viewBox: "0 0 24 24",
    width: 20,
    height: 20,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.7,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false"
  })) {
    svg.setAttribute(key, value);
  }

  for (const d of ICONS[name]) {
    const path = document.createElementNS(namespace, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }

  return svg;
}

function textLanguage(text) {
  const korean = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/u;
  return korean.test(text) && !/[A-Za-z]/u.test(text) ? "ko" : null;
}

function languageText(
  text,
  readings = null,
  slice = (start, end) => document.createTextNode(text.slice(start, end))
) {
  const fragment = document.createDocumentFragment();
  let offset = 0;

  for (const match of text.matchAll(KOREAN)) {
    if (match.index > offset) {
      fragment.append(slice(offset, match.index));
    }

    const token = match[0];
    const end = match.index + token.length;
    const content = slice(match.index, end);

    fragment.append(readings?.get(token)
      ? node("button", {
        type: "button",
        class: "reading-word",
        lang: "ko",
        "data-reading": token,
        "aria-haspopup": "dialog",
        "aria-expanded": "false"
      }, content)
      : node("span", { lang: "ko" }, content));

    offset = end;
  }

  if (offset < text.length) {
    fragment.append(slice(offset, text.length));
  }

  return fragment;
}

export function promptText(text, readings = null) {
  const fragment = document.createDocumentFragment();

  text.split(/(\([ \t\u00a0]+\))/u).forEach((part, index) => {
    if (index % 2 === 0) {
      fragment.append(languageText(part, readings));
    } else {
      fragment.append(node("span", { class: "question-blank" },
        node("span", { "aria-hidden": "true" }, part),
        node("span", { class: "sr-only", lang: "en" }, " blank ")
      ));
    }
  });

  return fragment;
}

function answerLine(
  label, answer, className = "answer-line", readings = null
) {
  return node("p", { class: className },
    node("span", { lang: textLanguage(answer) }, promptText(answer, readings)),
    node("span", { class: "answer-line-label" }, ` (${label})`)
  );
}

export function dateLabel(timestamp) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short", day: "numeric", year: "numeric"
  });
}

export function metric(label, value, detail) {
  return node("div", { class: "metric" },
    node("dt", {}, label),
    node("dd", {}, value),
    node("dd", { class: "metric-detail" }, detail)
  );
}

export function confirmationPanel(message, label, onConfirm, onCancel) {
  return node("div", {
    class: "confirmation", role: "group", "aria-labelledby": "confirmation-message"
  },
    node("p", { id: "confirmation-message" }, message),
    node("div", { class: "actions" },
      button(label, onConfirm, "button danger"),
      button("Cancel", onCancel, "button", { id: "confirm-cancel" })
    )
  );
}

function createMotion(element) {
  let animation = null;

  function cancel() {
    if (animation) {
      animation.onfinish = null;
      animation.cancel();
      animation = null;
    }
  }

  function play(name, onFinish = () => {}) {
    const closing = name === "menu-close";
    const opacity = closing && animation ? getComputedStyle(element).opacity : 1;
    cancel();

    if (
      !motionAllowed() || !element.isConnected || element.hidden
      || typeof element.animate !== "function"
    ) {
      onFinish();
      return;
    }

    const frames = closing
      ? [{ opacity }, { opacity: 0 }]
      : [{ opacity: 0 }, { opacity: 1 }];

    animation = element.animate(frames, {
      duration: closing ? 130 : 170,
      easing: closing ? "ease-in" : EASING,
      fill: "both"
    });

    animation.onfinish = () => {
      cancel();
      onFinish();
    };
  }

  function finish() {
    animation?.finish();
  }

  return { play, cancel, finish };
}

function fontSize() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

function headerInset() {
  if (!mobileHeader.matches) {
    return 0;
  }

  const header = document.querySelector(".site-header");
  if (!header || getComputedStyle(header).position !== "sticky") {
    return 0;
  }

  return Math.max(0, header.getBoundingClientRect().bottom);
}

function overlayBottom(viewport) {
  const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight);
  const header = mobileHeader.matches && document.querySelector(".site-header");
  return header && getComputedStyle(header).position === "fixed"
    ? Math.min(bottom, header.getBoundingClientRect().top) : bottom;
}

function updateHeaderOffset() {
  const size = fontSize();
  const inset = headerInset();
  const offset = `${Math.ceil(inset ? inset + size : size * 1.5)}px`;
  const style = document.documentElement.style;

  if (style.getPropertyValue("--header-offset") !== offset) {
    style.setProperty("--header-offset", offset);
  }
}

function revealQuestion(main) {
  const target = main.querySelector(".question-card") ?? main.querySelector("h1");
  if (!target) {
    return;
  }

  const header = headerInset();
  const inset = header ? header + fontSize() : fontSize() * 1.5;
  const top = target.getBoundingClientRect().top;

  if (top < inset || top > window.innerHeight - 120) {
    window.scrollBy({ top: top - inset, behavior: "auto" });
  }
}

function romanization(segments) {
  const fragment = document.createDocumentFragment();

  segments.forEach((segment, index) => {
    if (index) {
      fragment.append(" ");
    }
    fragment.append(node("span", { class: "reading-syllable" }, segment));
  });

  return fragment;
}

function readingMeaning(bank, control, reading) {
  if (reading.description) {
    const { label, text } = reading.description;
    return node("p", { class: "reading-meaning" },
      label ? node("span", { class: "answer-line-label" }, `${label}: `) : null,
      languageText(text)
    );
  }

  const token = control.dataset.reading;
  const stemId = control.closest("[data-reading-stem]")?.dataset.readingStem;
  const stem = bank.lex.get(stemId);
  const isStem = stem?.ko.endsWith("다") && token === stem.ko.slice(0, -1);
  const contextual = control.closest("[data-reading-lex]")?.dataset.readingLex;
  const entry = bank.lex.get(contextual);
  const ids = isStem ? [stemId]
    : entry && (entry.ko === token || reading.lexicalIds.includes(contextual))
      ? [contextual] : reading.lexicalIds;

  const entries = ids.map(id => bank.lex.get(id)).filter(Boolean);
  if (!entries.length) {
    return null;
  }

  const exact = !isStem && entries.every(value => {
    return value.ko.split(/\s*\/\s*/u).some(spelling => {
      return spelling.replace(/[.!?]+$/u, "") === token;
    });
  });

  const meanings = [...new Set(entries.map(value => value.meaning))];
  return node("p", { class: "reading-meaning" },
    !exact ? node("span", { class: "answer-line-label" }, "Base meaning: ") : null,
    languageText(meanings.join("; "))
  );
}

function createReadingAid(element, bank, readings, showMeanings) {
  let controller = null;
  let popupController = null;
  let trigger = null;
  let popup = null;
  let dismiss = null;
  let motion = null;
  let open = false;
  let disposed = false;

  function removePopup() {
    motion?.cancel();
    popup?.remove();
    popup = null;
    trigger = null;
    dismiss = null;
    motion = null;

    if (closeReading === close) {
      closeReading = null;
    }
  }

  function close(restoreFocus = false, animate = true) {
    if (!popup) {
      return;
    }

    const wasOpen = open;
    open = false;
    popupController?.abort();
    popupController = null;

    trigger?.setAttribute("aria-expanded", "false");
    trigger?.removeAttribute("aria-controls");

    if (
      !disposed && trigger?.isConnected
      && (restoreFocus || popup.contains(document.activeElement))
    ) {
      trigger.focus({ preventScroll: true });
    }

    popup.inert = true;
    popup.setAttribute("aria-hidden", "true");

    if (!animate || !popup.isConnected) {
      removePopup();
    } else if (wasOpen) {
      motion.play("menu-close", removePopup);
    }
  }

  function position() {
    if (!open || !popup) {
      return;
    }
    if (!trigger?.isConnected) {
      close(false, false);
      return;
    }

    const viewport = window.visualViewport;
    const gap = fontSize() * 0.5;
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const left = x + gap;
    const right = x + width - gap;
    const bottom = overlayBottom(viewport) - gap;
    const top = Math.min(Math.max(y, headerInset()) + gap, bottom - gap);
    const bounds = trigger.getBoundingClientRect();

    if (
      bounds.bottom < top || bounds.top > bottom
      || bounds.right < left || bounds.left > right
    ) {
      close();
      return;
    }

    popup.style.setProperty("--reading-viewport-width", `${right - left}px`);
    popup.style.maxHeight = `${Math.max(0, bottom - top)}px`;

    const size = popup.getBoundingClientRect();
    const below = bottom - bounds.bottom - gap;
    const above = bounds.top - top - gap;
    const preferred = size.height <= below || below >= above
      ? bounds.bottom + gap : bounds.top - size.height - gap;

    const horizontal = Math.max(left, Math.min(bounds.left, right - size.width));
    const vertical = Math.max(top, Math.min(preferred, bottom - size.height));

    popup.style.left = `${horizontal}px`;
    popup.style.top = `${vertical}px`;
  }

  function closeOutside(event) {
    if (open && !popup.contains(event.target) && !trigger.contains(event.target)) {
      close();
    }
  }

  function handleKeyboard(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (
      event.key === "Tab" && popup.contains(event.target)
      && (event.shiftKey || event.target === dismiss)
    ) {
      close(true);
      if (event.shiftKey) {
        event.preventDefault();
      }
    }
  }

  function watchPopup() {
    popupController = new AbortController();
    const { signal } = popupController;
    const capture = { signal, capture: true };

    document.addEventListener("pointerdown", closeOutside, capture);
    document.addEventListener("focusin", closeOutside, { signal });
    document.addEventListener("keydown", handleKeyboard, capture);
    window.addEventListener("scroll", position, { ...capture, passive: true });
    window.visualViewport?.addEventListener("resize", position, { signal });
    window.visualViewport?.addEventListener("scroll", position, {
      signal, passive: true
    });
  }

  function openPopup(control) {
    if (disposed || !element.isConnected || element.closest("[inert]")) {
      return;
    }
    if (open && trigger === control) {
      close(true);
      return;
    }

    const token = control.dataset.reading;
    const reading = readings.get(token);

    if (!reading) {
      return;
    }

    closeReading?.(false, false);
    closeReading = close;
    trigger = control;
    open = true;

    const id = `reading-${++readingSequence}`;
    const meaning = showMeanings() ? readingMeaning(bank, control, reading) : null;
    if (meaning) {
      meaning.id = `${id}-meaning`;
    }

    dismiss = button(icon("cross"), () => close(true),
      "text-button reading-close", {
        "aria-label": "Close reading"
      }
    );

    popup = node("div", {
      id,
      class: "reading-popover",
      role: "dialog",
      tabindex: "-1",
      lang: "en",
      "aria-label": "Korean reading",
      "aria-describedby": `${id}-original ${id}-romanization`
        + (meaning ? ` ${id}-meaning` : "")
    },
      node("div", { class: "reading-copy" },
        node("p", {
          id: `${id}-original`, class: "reading-original", lang: "ko"
        }, token),
        node("p", {
          id: `${id}-romanization`, class: "reading-romanization"
        }, romanization(reading.segments)),
        meaning
      ),
      dismiss
    );

    motion = createMotion(popup);
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", id);

    document.body.append(popup);
    position();

    if (open) {
      watchPopup();
      popup.focus({ preventScroll: true });
      motion.play("menu-open");
    }
  }

  function handleClick(event) {
    const control = event.target instanceof Element
      ? event.target.closest(".reading-word") : null;

    if (control && element.contains(control)) {
      event.preventDefault();
      event.stopPropagation();
      openPopup(control);
    }
  }

  return {
    close,
    position,
    finishMotion() {
      motion?.finish();
    },
    mount() {
      if (controller || disposed || !readings?.size) {
        return;
      }

      controller = new AbortController();
      element.addEventListener("click", handleClick, { signal: controller.signal });
    },
    dispose() {
      disposed = true;
      close(false, false);
      controller?.abort();
      controller = null;
    }
  };
}

function explanationPart(kind, text) {
  if (kind === "text") {
    return document.createTextNode(text);
  }

  const formatted = node(kind === "remove" ? "del" : "strong", {
    class: `explanation-${kind}`
  }, text);

  if (kind !== "remove") {
    return formatted;
  }

  return node("span", {},
    node("span", { class: "sr-only", lang: "en" }, " (remove "),
    formatted,
    node("span", { class: "sr-only", lang: "en" }, ") ")
  );
}

function explanationLine(line, readings, stemId) {
  let offset = 0;
  const parts = line.parts.map(part => {
    const start = offset;
    offset += part.text.length;
    return { ...part, start, end: offset };
  });

  const text = line.parts.map(part => part.text).join("");
  const content = languageText(text, readings, (start, end) => {
    const fragment = document.createDocumentFragment();

    for (const part of parts) {
      const from = Math.max(start, part.start);
      const to = Math.min(end, part.end);
      if (from < to) {
        fragment.append(explanationPart(part.kind, text.slice(from, to)));
      }
    }

    return fragment;
  });

  return node("p", {
    class: line.demonstration ? "explanation-demo" : "explanation-line",
    lang: textLanguage(text),
    "data-reading-stem": line.demonstration ? stemId : null
  }, content);
}

function explanationText(text, readings, stemId) {
  const lines = parseExplanation(text);
  if (!lines.length) {
    return null;
  }

  return node("div", { class: "explanation-content" },
    lines.map(line => explanationLine(line, readings, stemId))
  );
}

function meaningRow(entry, options = {}) {
  const {
    form = entry.ko, base = null, correct = false, selected = false, readings = null
  } = options;
  const label = selected ? "your answer" : correct ? "correct answer" : null;

  return node("p", {
    class: `answer-line meaning-line${correct ? " correct-answer" : ""}`,
    "data-reading-lex": entry.id
  },
    node("span", { class: "meaning-form", lang: textLanguage(form) },
      promptText(form, readings)
    ),
    " - ",
    node("span", { class: "meaning-translation" },
      languageText(entry.meaning, readings)
    ),
    base ? node("span", { class: "answer-line-label" },
      " (", languageText(base, readings), ")"
    ) : null,
    label ? node("span", { class: "answer-line-label" }, ` (${label})`) : null,
    selected ? node("span", { class: "sr-only" },
      correct ? " (correct)" : " (incorrect)"
    ) : null
  );
}

function optionMeaning(bank, question, option, answer, readings) {
  const lexicalId = Object.hasOwn(question.optionLex, option)
    ? question.optionLex[option] : null;
  const entry = bank.lex.get(lexicalId);
  const correct = option === question.answer;
  const selected = option === answer;

  if (entry) {
    const canonical = option === entry.ko || option === entry.meaning;
    return meaningRow(entry, {
      form: canonical ? entry.ko : option,
      base: canonical ? null : entry.ko,
      correct,
      selected,
      readings
    });
  }

  if ((correct || selected) && Object.hasOwn(question.optionGloss, option)) {
    return meaningRow({
      ko: option, meaning: question.optionGloss[option]
    }, { correct, selected, readings });
  }

  return null;
}

function explanationContent(
  bank, question, answer, options = question.options, readings = null
) {
  const explained = new Set(options.flatMap(option => {
    return Object.hasOwn(question.optionLex, option)
      ? [question.optionLex[option]] : [];
  }));

  const lines = [
    ...question.meaningRefs.filter(id => !explained.has(id)).map(id => {
      return meaningRow(bank.lex.get(id), { readings });
    }),
    ...options.map(option => {
      return optionMeaning(bank, question, option, answer, readings);
    }).filter(Boolean)
  ];

  const meanings = lines.length
    ? node("div", {
      class: "answer-meanings", role: "group", "aria-label": "Answer meanings"
    }, lines) : null;

  const explanation = explanationText(
    question.explanation,
    readings,
    question.exerciseKind === "conjugation" ? question.lexicalId : null
  );

  if (!meanings && !explanation) {
    return null;
  }

  const meaningsFirst = question.exerciseKind === "vocabulary"
    || question.meaningRefs.length > 0
    || Object.keys(question.optionGloss).length > 0;

  return meaningsFirst
    ? node("div", {}, meanings, explanation)
    : node("div", {}, explanation, meanings);
}

function questionMaterial(question, readings, result = false) {
  const passage = question.passage
    ? node("p", {
      class: result ? "result-passage" : "question-passage",
      lang: textLanguage(question.passage)
    }, icon("info"), node("span", {}, promptText(question.passage, readings)))
    : null;

  const stimulus = createStimulus(question.stimulus, text => {
    return promptText(text, readings);
  });

  return [passage, stimulus];
}

function createAnswerLayout(answers, choices, measurements) {
  let observer = null;
  let frame = null;
  let mounted = false;
  let disposed = false;

  function measure() {
    if (disposed || !answers.isConnected || !choices.length) {
      return;
    }

    const number = value => parseFloat(value) || 0;
    const gridStyle = getComputedStyle(answers);
    const style = getComputedStyle(choices[0].control);
    const gridWidth = answers.getBoundingClientRect().width;
    const columnWidth = (gridWidth - number(gridStyle.columnGap)) / 2;
    const available = columnWidth
      - number(style.paddingLeft)
      - number(style.paddingRight)
      - number(style.borderLeftWidth)
      - number(style.borderRightWidth)
      - number(style.columnGap)
      - choices[0].key.getBoundingClientRect().width;

    const fits = available > 0 && choices.every((choice, index) => {
      return !/[\r\n]/u.test(choice.option)
        && measurements[index].getBoundingClientRect().width <= available - 2;
    });

    answers.classList.toggle("answers-two-column", fits);
  }

  function refresh() {
    if (disposed || !mounted || frame !== null) {
      return;
    }

    frame = requestAnimationFrame(() => {
      frame = null;
      measure();
    });
  }

  function mount() {
    if (mounted || disposed) {
      return;
    }

    mounted = true;
    measure();

    if ("ResizeObserver" in window) {
      observer = new ResizeObserver(refresh);
      observer.observe(answers);
      measurements.forEach(measurement => observer.observe(measurement));
    }
  }

  function dispose() {
    disposed = true;
    observer?.disconnect();

    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
  }

  return { mount, refresh, dispose };
}

function answerAppearance(question, option, answer, mode) {
  if (answer === undefined) {
    return null;
  }

  if (mode === "exam") {
    return option === answer
      ? { kind: "selected", label: "Selected", icon: "check" } : null;
  }

  if (option === question.answer) {
    return {
      kind: "correct",
      label: option === answer ? "Your answer, correct" : "Correct answer",
      icon: "check"
    };
  }

  if (answer === null) {
    return {
      kind: "eliminated",
      label: "Not the correct answer. No answer selected",
      icon: "cross"
    };
  }

  return option === answer
    ? { kind: "incorrect", label: "Your answer, incorrect", icon: "cross" } : null;
}

export function createQuestionCard(bank, item, options = {}) {
  const {
    mode = "practice", onAnswer = () => {}, onNext = () => {}
  } = options;
  const question = bank.byId.get(item.id);

  if (!question || !["practice", "exam"].includes(mode)) {
    throw new Error("A question card requires a known question and valid mode.");
  }

  const exam = mode === "exam";
  const readings = exam
    ? null : questionReadings(question, options.readings ?? bank.readings);
  const order = [...item.options];
  const instruction = question.instruction;
  const isReading = Boolean(question.passage)
    || instruction.includes("\n") || instruction.length > 120;
  const meaningsFirst = question.exerciseKind === "vocabulary"
    || question.meaningRefs.length > 0;

  let answer = options.answer;
  let last = Boolean(options.last);
  let disposed = false;
  let submitting = false;
  let explanationAnswer;

  const status = node("p", {
    class: "question-status", id: "question-status", hidden: true
  });
  const answers = node("div", {
    class: "answers", role: "group", "aria-label": "Answer choices"
  });

  const measurements = order.map(option => {
    return node("span", {
      class: "answer-text answer-width", lang: textLanguage(option)
    }, promptText(option));
  });

  const measurementContainer = node("div", {
    class: "answer-measure", "aria-hidden": "true"
  }, measurements);

  function answerButton(option, index) {
    return button([], () => choose(option), "answer-button", {
      "data-choice": index + 1, "aria-keyshortcuts": index + 1
    });
  }

  const choices = order.map((option, index) => {
    const key = node("span", { class: "answer-key", "aria-hidden": "true" });
    const text = node("span", {
      class: "answer-text",
      lang: textLanguage(option),
      "data-reading-lex": Object.hasOwn(question.optionLex, option)
        ? question.optionLex[option] : null
    });
    const note = node("span", { class: "sr-only", lang: "en" });
    const control = answerButton(option, index);

    control.append(key, text, note);
    answers.append(control);
    return { control, key, text, note, option, index };
  });

  const action = button("I don't know", () => {
    if (disposed || !element.isConnected || element.closest("[inert]")) {
      return;
    }
    if (answer === undefined) {
      choose(null);
    } else {
      onNext();
    }
  }, "button question-action", { id: "question-action" });

  const explanation = exam ? null : node("section", {
    class: "panel explanation-card",
    "aria-labelledby": "explanation-title",
    hidden: true
  });

  const [passage, stimulus] = questionMaterial(question, readings);
  if (passage) {
    passage.id = "question-passage";
  }
  if (stimulus) {
    stimulus.id = "question-stimulus";
  }

  const title = node("h2", {
    id: "question-title",
    class: isReading ? "question-prompt is-reading" : "question-prompt",
    tabindex: "-1",
    lang: textLanguage(instruction),
    "aria-describedby": passage?.id,
    "aria-details": stimulus?.id
  }, promptText(instruction, readings));

  const card = node("section", {
    class: "question-card panel",
    "aria-labelledby": title.id
  },
    node("div", { class: "question-meta" },
      node("span", { class: "question-topic" }, question.category),
      status
    ),
    title,
    passage,
    stimulus,
    answers,
    node("div", { class: "question-actions" }, action),
    measurementContainer
  );

  const element = node("div", {
    class: "question-stack", "data-reading-lex": question.lexicalId
  }, card, explanation);

  const layout = createAnswerLayout(answers, choices, measurements);
  const reader = createReadingAid(element, bank, readings, () => answer !== undefined);
  const feedbackMotion = createMotion(explanation ?? status);

  function choose(value) {
    if (
      disposed || submitting || !element.isConnected || element.closest("[inert]")
      || answer !== undefined
    ) {
      return;
    }

    submitting = true;
    try {
      onAnswer(value);
    } finally {
      submitting = false;
    }
  }

  function paintStatus() {
    status.hidden = answer === undefined;
    status.className = "question-status";

    if (answer === undefined) {
      status.textContent = "";
    } else if (exam) {
      status.textContent = answer === null ? "Marked as not sure" : "Answer recorded";
      status.classList.add("is-saved");
    } else if (answer === question.answer) {
      status.textContent = "Correct";
      status.classList.add("is-correct");
    } else if (answer === null) {
      status.textContent = "No answer selected";
      status.classList.add("is-revealed");
    } else {
      status.textContent = "Not quite";
      status.classList.add("is-incorrect");
    }
  }

  function paintChoices() {
    const answered = answer !== undefined;

    for (const choice of choices) {
      const { option, index, key, text, note } = choice;
      const appearance = answerAppearance(question, option, answer, mode);
      const wasAnswered = choice.control.tagName !== "BUTTON";

      if (answered !== wasAnswered) {
        const replacement = answered ? node("div") : answerButton(option, index);
        replacement.append(key, text, note);
        choice.control.replaceWith(replacement);
        choice.control = replacement;
      }

      choice.control.className = "answer-button"
        + (answered ? " is-answered" : "")
        + (appearance ? ` is-${appearance.kind}` : "");

      key.replaceChildren(appearance ? icon(appearance.icon) : String(index + 1));
      text.replaceChildren(promptText(option, answered ? readings : null));
      note.textContent = appearance ? `. ${appearance.label}.` : "";
    }
  }

  function paintAction() {
    if (answer === undefined) {
      action.textContent = "I don't know";
      action.className = "button question-action";
      action.setAttribute("data-choice", "0");
      action.setAttribute("aria-keyshortcuts", "0");
      return;
    }

    action.textContent = exam && last ? "Finish exam" : "Next question";
    action.className = "button primary question-action next-button";
    action.removeAttribute("data-choice");
    action.setAttribute("aria-keyshortcuts", "Enter");
  }

  function paintExplanation() {
    if (!explanation) {
      return;
    }
    if (answer === undefined) {
      explanation.hidden = true;
      return;
    }

    if (explanationAnswer !== answer) {
      const content = explanationContent(bank, question, answer, order, readings);
      explanation.replaceChildren();

      if (content) {
        explanation.append(
          node("h2", { id: "explanation-title" },
            meaningsFirst ? "Answer meanings" : "Why this answer?"
          ),
          content
        );
      }

      explanationAnswer = answer;
    }

    explanation.hidden = !explanation.childElementCount;
  }

  function paint() {
    paintStatus();
    paintChoices();
    paintAction();
    paintExplanation();
  }

  function update(next = {}) {
    if (disposed) {
      return;
    }

    const wasAnswered = answer !== undefined;
    reader.close(false, false);

    if (Object.hasOwn(next, "answer")) {
      answer = next.answer;
    }
    if (Object.hasOwn(next, "last")) {
      last = Boolean(next.last);
    }

    paint();
    layout.refresh();

    if (!wasAnswered && answer !== undefined && element.isConnected) {
      feedbackMotion.play("reveal");
    }
  }

  paint();

  return {
    element,
    update,
    mount() {
      layout.mount();
      reader.mount();
    },
    refresh() {
      layout.refresh();
      reader.position();
    },
    finishMotion() {
      reader.finishMotion();
      feedbackMotion.finish();
    },
    focusAction() {
      if (!disposed && action.isConnected) {
        action.focus({ preventScroll: true });
      }
    },
    dispose() {
      disposed = true;
      layout.dispose();
      reader.dispose();
      feedbackMotion.cancel();
    }
  };
}

function resultAnswerLines(bank, question, answer, readings) {
  const values = [...new Set([answer, question.answer])].filter(value => {
    return value !== null;
  });

  return values.flatMap(value => {
    const lexicalId = Object.hasOwn(question.optionLex, value)
      ? question.optionLex[value] : null;

    if (bank.lex.has(lexicalId) || Object.hasOwn(question.optionGloss, value)) {
      return [];
    }

    const correct = value === question.answer;
    const selected = value === answer;
    const line = answerLine(
      selected ? "your answer" : "correct answer",
      value,
      correct ? "answer-line correct-answer" : "answer-line",
      readings
    );

    if (selected) {
      line.append(node("span", { class: "sr-only" },
        correct ? " (correct)" : " (incorrect)"
      ));
    }

    return [line];
  });
}

export function createResultItem(bank, item, response, options = {}) {
  const {
    number = 1,
    readings: sourceReadings = bank.readings,
    onFeedback = () => {}
  } = options;
  const question = bank.byId.get(item.id);

  if (!question) {
    throw new Error("An exam result requires a known question.");
  }

  const readings = questionReadings(question, sourceReadings);
  const correct = response.answer === question.answer;
  const status = response.answer === null ? "Not sure"
    : correct ? "Correct" : "Incorrect";
  const explanation = node("div", { class: "result-explanation" });
  const statusText = node("span", { class: "result-status" }, `${status} - Show answer`);
  const summary = node("summary", {
    "aria-label": `Question ${number}: ${status}. Show answer`
  }, statusText, icon("chevron"));
  const details = node("details", { class: "result-details" }, summary, explanation);

  const element = node("section", {
    class: "result-item", "data-reading-lex": question.lexicalId
  },
    node("div", { class: "result-heading" },
      node("h3", {
        class: "result-question", lang: textLanguage(question.instruction)
      }, promptText(`${number}. ${question.instruction}`, readings)),
      questionMaterial(question, readings, true)
    ),
    details
  );

  const reader = createReadingAid(element, bank, readings, () => details.open);
  const motion = createMotion(explanation);
  let open = false;
  let disposed = false;

  function handleToggle() {
    if (disposed || open === details.open) {
      return;
    }

    open = details.open;
    reader.close(false, false);

    const action = open ? "Hide answer" : "Show answer";
    statusText.textContent = `${status} - ${action}`;
    summary.setAttribute("aria-label", `Question ${number}: ${status}. ${action}`);

    if (!open || !element.isConnected) {
      motion.cancel();
      return;
    }

    if (!explanation.childElementCount) {
      explanation.append(...resultAnswerLines(bank, question, response.answer, readings));

      const content = explanationContent(
        bank, question, response.answer, item.options, readings
      );
      if (content) {
        explanation.append(content);
      }
    }

    onFeedback(question.id);
    motion.play("reveal");
  }

  details.addEventListener("toggle", handleToggle);

  return {
    element,
    mount: reader.mount,
    refresh: reader.position,
    finishMotion() {
      reader.finishMotion();
      motion.finish();
    },
    dispose() {
      disposed = true;
      reader.dispose();
      motion.cancel();
      details.removeEventListener("toggle", handleToggle);
    }
  };
}

export function createTopicPicker(values, value, onChange, options = {}) {
  const { id = "practice-topic", label = "Practice topic" } = options;

  if (!values.length) {
    throw new Error("A topic picker requires at least one option.");
  }

  let selected = Math.max(0, values.findIndex(item => item.value === value));
  let index = selected;
  let open = false;
  let search = "";
  let searchTimer = null;
  let controller = null;
  let disposed = false;

  const triggerLabel = node("span", { class: "topic-trigger-label" });
  const trigger = button([triggerLabel, icon("chevron")], () => {
    if (open) {
      close(true);
    } else {
      openMenu();
    }
  }, "topic-trigger", {
    id,
    role: "combobox",
    "aria-haspopup": "listbox",
    "aria-controls": `${id}-options`,
    "aria-expanded": "false",
    "aria-autocomplete": "none"
  });

  const menu = node("div", {
    id: `${id}-options`,
    class: "topic-menu",
    role: "listbox",
    "aria-label": `${label}s`,
    "aria-hidden": "true",
    inert: true,
    hidden: true
  });

  const element = node("div", { class: "topic-select" }, trigger, menu);
  const motion = createMotion(menu);

  const controls = values.map((item, optionIndex) => {
    const control = node("div", {
      class: "topic-option",
      id: `${id}-option-${optionIndex}`,
      role: "option"
    }, node("span", {}, item.label), icon("check"));

    control.addEventListener("click", () => choose(optionIndex));
    control.addEventListener("pointermove", event => {
      if (event.pointerType === "mouse" && open && index !== optionIndex) {
        highlight(optionIndex, false);
      }
    });

    menu.append(control);
    return control;
  });

  function paintSelection() {
    triggerLabel.textContent = values[selected].label;
    trigger.setAttribute("aria-label", `${label}: ${values[selected].label}`);

    controls.forEach((control, optionIndex) => {
      const active = optionIndex === selected;
      control.classList.toggle("is-selected", active);
      control.setAttribute("aria-selected", String(active));
    });
  }

  function position() {
    if (disposed || !open || !element.isConnected) {
      return;
    }

    const size = fontSize();
    const bounds = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = Math.max(headerInset(), viewport?.offsetTop ?? 0);
    const bottom = overlayBottom(viewport);

    if (bounds.bottom < top || bounds.top > bottom) {
      close(false, false);
      return;
    }

    const below = Math.max(0, bottom - bounds.bottom - size);
    const above = Math.max(0, bounds.top - top - size);
    const desired = Math.min(menu.scrollHeight + 2, size * 20);
    const up = below < desired && above > below;

    menu.classList.toggle("opens-up", up);
    menu.style.maxHeight = `${Math.min(size * 20, up ? above : below)}px`;
  }

  function highlight(next, scroll = true) {
    index = Math.max(0, Math.min(next, controls.length - 1));

    controls.forEach((control, optionIndex) => {
      control.classList.toggle("is-highlighted", optionIndex === index);
    });

    const control = controls[index];
    trigger.setAttribute("aria-activedescendant", control.id);

    if (scroll) {
      const top = control.offsetTop;
      const bottom = top + control.offsetHeight;
      if (top < menu.scrollTop) {
        menu.scrollTop = top;
      } else if (bottom > menu.scrollTop + menu.clientHeight) {
        menu.scrollTop = bottom - menu.clientHeight;
      }
    }
  }

  function openMenu(next = selected) {
    if (disposed || !element.isConnected || element.closest("[inert]")) {
      return;
    }

    const wasOpen = open;
    closeReading?.(false, false);
    motion.cancel();
    trigger.focus({ preventScroll: true });
    open = true;
    menu.hidden = false;
    menu.inert = false;
    menu.removeAttribute("aria-hidden");
    trigger.setAttribute("aria-expanded", "true");

    position();
    if (!open) {
      return;
    }

    highlight(next);
    if (!wasOpen) {
      motion.play("menu-open");
    }
  }

  function close(restoreFocus = false, animate = true) {
    const wasOpen = open;
    open = false;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    clearTimeout(searchTimer);
    search = "";

    if (!disposed && restoreFocus && trigger.isConnected) {
      trigger.focus({ preventScroll: true });
    }

    menu.inert = true;
    menu.setAttribute("aria-hidden", "true");

    if (!animate || !element.isConnected) {
      motion.cancel();
      menu.hidden = true;
    } else if (wasOpen) {
      motion.play("menu-close", () => {
        menu.hidden = true;
      });
    }
  }

  function choose(next) {
    if (disposed || !open || !element.isConnected) {
      return;
    }

    selected = next;
    paintSelection();
    close(true);
    onChange(values[selected].value);
  }

  function searchOptions(character) {
    if (!open) {
      openMenu();
    }
    if (!open) {
      return;
    }

    clearTimeout(searchTimer);
    search += character.toLocaleLowerCase();
    const repeated = [...search].every(letter => letter === search[0]);
    const query = repeated ? search[0] : search;
    const start = query.length === 1 ? index + 1 : index;

    for (let offset = 0; offset < values.length; offset += 1) {
      const next = (start + offset) % values.length;

      if (values[next].label.toLocaleLowerCase().startsWith(query)) {
        highlight(next);
        break;
      }
    }

    searchTimer = setTimeout(() => {
      search = "";
    }, 650);
  }

  function handleKeyboard(event) {
    if (event.ctrlKey || event.metaKey || event.isComposing || disposed) {
      return;
    }

    const { key } = event;

    if (event.altKey) {
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        if (key === "ArrowDown") {
          openMenu();
        } else {
          close(true);
        }
      }
      return;
    }

    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      if (open) {
        highlight(index + (key === "ArrowDown" ? 1 : -1));
      } else {
        openMenu();
      }
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      openMenu(key === "Home" ? 0 : values.length - 1);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (event.repeat) {
        return;
      }
      if (open) {
        choose(index);
      } else {
        openMenu();
      }
    } else if (key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (key === "Tab") {
      close();
    } else if (key.length === 1) {
      event.preventDefault();
      searchOptions(key);
    }
  }

  function closeOutside(event) {
    if (open && !element.contains(event.target)) {
      close();
    }
  }

  menu.addEventListener("pointerdown", event => {
    if (open && event.pointerType === "mouse" && event.button === 0) {
      event.preventDefault();
    }
  });

  trigger.addEventListener("keydown", handleKeyboard);
  paintSelection();

  return {
    element,
    close,
    position,
    refresh: position,
    finishMotion: motion.finish,
    mount() {
      if (controller || disposed) {
        return;
      }

      controller = new AbortController();
      const { signal } = controller;
      document.addEventListener("pointerdown", closeOutside, { signal });
      document.addEventListener("focusin", closeOutside, { signal });
      window.visualViewport?.addEventListener("resize", position, { signal });
      window.visualViewport?.addEventListener("scroll", position, {
        signal, passive: true
      });
    },
    dispose() {
      disposed = true;
      close(false, false);
      controller?.abort();
      controller = null;
    }
  };
}

export function createShell(root) {
  const controller = new AbortController();
  const { signal } = controller;

  let components = [];
  let view = "practice";
  let warningMessage = "";
  let announcementTimer = null;
  let headerObserver = null;
  let contentMotion = null;
  let screenChange = null;
  let screenAnimation = null;
  let disposed = false;

  const main = node("main", { id: "main", class: "main", tabindex: "-1" });
  const banner = node("div", { class: "save-warning", role: "status", hidden: true });
  const nav = node("nav", { class: "top-nav", "aria-label": "Main navigation" });
  const announcer = node("div", {
    class: "sr-only", role: "status", "aria-live": "polite", "aria-atomic": "true"
  });

  for (const [name, label] of Object.entries(VIEWS)) {
    nav.append(node("a", { href: `#${name}`, class: "nav-link" },
      icon(name), node("span", {}, label)
    ));
  }

  const skip = node("a", { href: "#main", class: "skip-link" }, "Skip to content");
  skip.addEventListener("click", event => {
    event.preventDefault();
    finishScreen();
    updateHeaderOffset();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start", behavior: "auto" });
  }, { signal });

  const brand = node("a", {
    href: "#practice", class: "brand", "aria-label": "Han, Korean practice"
  },
    node("span", { class: "brand-mark", lang: "ko", "aria-hidden": "true" }, "한"),
    node("span", { class: "brand-copy" },
      node("span", { class: "brand-name" }, "Han."),
      node("span", { class: "brand-subtitle" }, "Korean practice")
    )
  );
  const header = node("header", { class: "site-header" }, brand, nav);

  root.replaceChildren(
    skip,
    node("div", { class: "app-shell" },
      header, node("div", { class: "workspace" }, banner, main)
    ),
    announcer
  );

  function clearAnnouncement() {
    clearTimeout(announcementTimer);
    announcementTimer = null;
    announcer.textContent = "";
  }

  function announce(message) {
    if (disposed || screenChange?.phase === "out") {
      return;
    }

    clearAnnouncement();
    announcementTimer = setTimeout(() => {
      announcer.replaceChildren(languageText(message));
      announcementTimer = null;
    }, 50);
  }

  function paintNavigation(destination) {
    for (const link of nav.querySelectorAll("a")) {
      const active = link.getAttribute("href") === `#${destination}`;
      link.classList.toggle("is-active", active);

      if (active) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    }
  }

  function update(options = {}) {
    if (disposed) {
      return;
    }

    const nextView = Object.hasOwn(VIEWS, options.view) ? options.view : view;
    const changedView = nextView !== view;
    view = nextView;
    document.title = `${VIEWS[view]} - Han`;
    paintNavigation(screenChange?.view ?? view);

    const warning = options.warning ?? "";
    const message = warning
      ? warning + (options.savingPaused ? " Autosaving is paused." : "") : "";

    banner.hidden = !message;
    if (message !== warningMessage || changedView) {
      warningMessage = message;
      banner.replaceChildren();

      if (message) {
        banner.append(node("span", {}, message));
        if (view !== "settings") {
          banner.append(node("a", { href: "#settings" }, "Open Settings"));
        }
      }
    }
  }

  function stopScreenAnimation() {
    if (screenAnimation) {
      screenAnimation.onfinish = null;
      screenAnimation.cancel();
      screenAnimation = null;
    }
  }

  function cancelScreen() {
    screenChange = null;
    stopScreenAnimation();
    main.inert = false;
    main.style.removeProperty("opacity");
    paintNavigation(view);
  }

  function fadeScreen(request, from, to, duration, finish) {
    stopScreenAnimation();
    main.style.opacity = String(from);

    if (!motionAllowed() || typeof main.animate !== "function" || duration <= 0) {
      finish();
      return;
    }

    screenAnimation = main.animate([{ opacity: from }, { opacity: to }], {
      duration, easing: EASING, fill: "both"
    });

    screenAnimation.onfinish = () => {
      if (screenChange === request && !disposed) {
        finish();
      }
    };
  }

  function commitScreen(request, animate = true) {
    if (screenChange !== request || disposed) {
      return;
    }

    stopScreenAnimation();
    main.style.opacity = "0";
    main.inert = false;
    request.phase = "swap";

    try {
      request.commit();
    } catch (error) {
      cancelScreen();
      throw error;
    }

    if (screenChange !== request) {
      return;
    }
    if (!animate || !motionAllowed()) {
      cancelScreen();
      return;
    }

    request.phase = "in";
    fadeScreen(request, 0, 1, 220, cancelScreen);
  }

  function finishScreen() {
    if (screenChange?.phase === "out") {
      commitScreen(screenChange, false);
    } else if (screenChange?.phase === "in") {
      cancelScreen();
    }
  }

  function closeOverlays() {
    closeReading?.(false, false);
    components.forEach(component => component.close?.(false, false));
  }

  function changeView(commit, options = {}) {
    if (disposed) {
      return;
    }

    const requested = location.hash.slice(1);
    const destination = Object.hasOwn(VIEWS, requested) ? requested : view;
    const animate = options.animate !== false
      && motionAllowed()
      && Boolean(main.firstElementChild)
      && typeof main.animate === "function";

    if (screenChange?.phase === "out" && animate) {
      screenChange.commit = commit;
      screenChange.view = destination;
      paintNavigation(destination);
      return;
    }

    const opacity = Number.parseFloat(getComputedStyle(main).opacity) || 0;
    cancelScreen();
    clearAnnouncement();
    contentMotion?.cancel();
    contentMotion = null;
    closeOverlays();
    paintNavigation(destination);

    if (!animate) {
      commit();
      return;
    }

    const request = { commit, view: destination, phase: "out" };
    screenChange = request;
    main.inert = true;

    fadeScreen(request, opacity, 0, Math.round(80 * opacity), () => {
      commitScreen(request);
    });
  }

  function disposeComponents() {
    contentMotion?.cancel();
    contentMotion = null;

    for (const component of components) {
      component.dispose?.();
    }
    components = [];
  }

  function render(content, options = {}) {
    if (disposed) {
      return;
    }
    if (screenChange?.phase === "out") {
      cancelScreen();
    }

    const {
      components: nextComponents = [],
      focus = null,
      reveal = false,
      top = false,
      motion = null
    } = options;

    clearAnnouncement();
    disposeComponents();
    main.replaceChildren(content);
    components = [...nextComponents];
    components.forEach(component => component.mount?.());
    updateHeaderOffset();

    const target = focus === true
      ? main.querySelector("h1")
      : typeof focus === "string"
        ? main.querySelector(focus) ?? main.querySelector("h1")
        : null;

    if (target) {
      target.focus({ preventScroll: true });
      if (reveal && !top) {
        target.scrollIntoView({ block: "nearest", behavior: "auto" });
      }
    }

    if (top) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }

    if (motion === "question" && !screenChange) {
      const animated = main.querySelector(".question-stack") ?? main.firstElementChild;

      if (animated) {
        contentMotion = createMotion(animated);
        contentMotion.play("question");
      }
    }
  }

  function refresh() {
    if (!disposed) {
      updateHeaderOffset();
      components.forEach(component => component.refresh?.());
    }
  }

  function handleScroll() {
    components.forEach(component => component.position?.());
  }

  function handleKeyboard(event) {
    if (
      event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
      || event.isComposing || !(event.target instanceof Element)
    ) {
      return;
    }

    const { key, target } = event;
    if (key !== "Enter" && !/^[0-4]$/.test(key)) {
      return;
    }

    if (
      main.inert || printing || printMedia.matches
      || !["practice", "exam"].includes(view)
      || main.querySelector("dialog[open], .confirmation:not([hidden])")
      || document.querySelector(".reading-popover:not([inert])")
      || target.closest(
        "input, select, textarea, [contenteditable], .view-controls, "
          + "dialog, [role='dialog'], [role='listbox'], [role='combobox']"
      )
    ) {
      return;
    }

    const card = main.querySelector(".question-card");
    if (!card) {
      return;
    }

    if (event.repeat) {
      if (key === "Enter" && target.closest(".answer-button, .question-action")) {
        event.preventDefault();
      }
      return;
    }

    let action = null;

    if (key === "Enter") {
      if (!target.closest("button, a, summary")) {
        action = card.querySelector(".next-button");
      }
    } else if (card.contains(target)) {
      action = card.querySelector(`[data-choice="${key}"]`);
    }

    if (action && !action.disabled) {
      event.preventDefault();
      action.click();
    }
  }

  function handleMotionPreference() {
    if (!motionAllowed()) {
      finishScreen();
      contentMotion?.finish();
      components.forEach(component => component.finishMotion?.());
    }
  }

  function beforePrint() {
    printing = true;
    closeOverlays();
    finishScreen();
    contentMotion?.cancel();
    components.forEach(component => component.finishMotion?.());
  }

  function afterPrint() {
    printing = false;
    refresh();
  }

  function handleControlFocus(event) {
    if (
      closeReading && event.target instanceof Element
      && event.target.closest(".view-controls")
    ) {
      closeReading(false, false);
    }
  }

  if ("ResizeObserver" in window) {
    headerObserver = new ResizeObserver(refresh);
    headerObserver.observe(header);
  }

  main.addEventListener("focusin", handleControlFocus, { signal });
  window.addEventListener("resize", refresh, { signal });
  window.addEventListener("scroll", handleScroll, { signal, passive: true });
  window.addEventListener("beforeprint", beforePrint, { signal });
  window.addEventListener("afterprint", afterPrint, { signal });
  document.addEventListener("keydown", handleKeyboard, { signal });
  reducedMotion.addEventListener("change", handleMotionPreference, { signal });
  printMedia.addEventListener("change", handleMotionPreference, { signal });

  if (document.fonts) {
    document.fonts.ready.then(refresh);
    document.fonts.addEventListener("loadingdone", refresh, { signal });
  }

  update();
  updateHeaderOffset();

  return {
    main,
    update,
    render,
    changeView,
    announce,
    get isLeaving() {
      return screenChange?.phase === "out";
    },
    revealQuestion() {
      if (!disposed && !main.inert) {
        revealQuestion(main);
      }
    },
    dispose() {
      disposed = true;
      cancelScreen();
      clearAnnouncement();
      disposeComponents();
      controller.abort();
      headerObserver?.disconnect();
      root.replaceChildren();
    }
  };
}
