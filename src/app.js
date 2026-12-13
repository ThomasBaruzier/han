import source from "./data.js";
import { normalizeBank } from "./bank.js";
import {
  EXAM_NAMES, advanceExam, answerExam, createExam, examAvailability, examName,
  mistakeReviewIds, recordExamFeedback, scoreExam
} from "./exams.js";
import {
  createPracticeItem, practiceComplete, presentPractice, questionForItem,
  recordAnswer, recordPresentation, selectQuestion, summarize
} from "./learning.js";
import { allScope, getScope, normalizeScope, scopeIndex } from "./scope.js";
import { createScopePicker, scopeLabel } from "./scope-picker.js";
import {
  MAX_BYTES, cancelPendingSaves, createState, exportState, importState,
  loadState, saveState, watchStateChanges
} from "./storage.js";
import {
  VIEWS, button, confirmationPanel, createQuestionCard, createResultItem,
  createShell, createTopicPicker, dateLabel, heading, icon, metric, node,
  paragraph, viewHeader
} from "./ui.js";

const CONFIRMATION_TARGETS = {
  abandon: "#discard-exam",
  import: "#import-progress",
  recover: "#recover-progress",
  reset: "#reset-progress",
  reload: "#reload-progress",
  save: "#overwrite-progress"
};

const shell = createShell(document.getElementById("app"));
const recentChoices = new Map();

let bank = null;
let state = null;
let originalText = null;
let recovery = null;
let view = "practice";
let renderedView = null;
let visibleQuestion = null;
let visibleResults = null;
let category = null;
let practice = null;
let review = null;
let activeCard = null;
let examSetup = false;
let confirmation = null;
let notice = "";
let noticeRevision = 0;
let navigationRevision = 0;
let warning = null;
let savingPaused = false;
let sessionRevision = 0;
let saveRequest = 0;
let writeOperation = null;
let dirty = false;
let importRevision = 0;
let readingImport = false;

function updateShell() {
  shell.update({ view, warning, savingPaused });
}

function setNotice(message = "") {
  notice = message;
  noticeRevision += 1;
  return noticeRevision;
}

function refreshSettings() {
  if (view !== "settings" || shell.isLeaving) {
    return;
  }

  const active = document.activeElement;
  const focus = shell.main.contains(active)
    ? active.id ? `#${CSS.escape(active.id)}` : true
    : null;

  render({ focus });
}

async function persist(replace = false) {
  dirty = true;
  const request = ++saveRequest;
  const revision = sessionRevision;

  if (savingPaused && !replace) {
    updateShell();
    return { status: "failed", warning };
  }

  let result;
  try {
    result = await saveState(state, { replace });
  } catch {
    result = {
      status: "failed",
      warning: "Your latest changes could not be saved. Export before closing."
    };
  }

  if (revision !== sessionRevision || result.status === "cancelled") {
    return { status: "cancelled", warning: null };
  }

  if (result.status === "saved") {
    if (request === saveRequest) {
      dirty = false;
    }
    if (replace) {
      savingPaused = false;
      warning = null;
    }
  } else {
    const changed = !savingPaused || warning !== result.warning;
    savingPaused = true;
    warning = result.warning;

    if (changed && !writeOperation) {
      refreshSettings();
    }
  }

  updateShell();
  return result;
}

function cancelImport() {
  importRevision += 1;

  if (readingImport) {
    readingImport = false;
    setNotice();
  }
}

function handleStorageChange(message) {
  const hadConfirmation = Boolean(confirmation);
  const wasWriting = Boolean(writeOperation);

  recovery = null;
  cancelImport();
  cancelPendingSaves();
  sessionRevision += 1;
  writeOperation = null;
  savingPaused = true;
  warning = message || "Saved progress changed in another tab. Export this "
    + "session if needed, then reload the saved progress in Settings.";
  confirmation = null;
  setNotice();

  if (!shell.isLeaving && (view === "settings" || hadConfirmation || wasWriting)) {
    render({ focus: true });
  } else {
    updateShell();
  }
}

function include(component, components) {
  components.push(component);
  return component.element;
}

function practiceScope() {
  return review?.scope ?? state.preferences;
}

function ensurePractice() {
  if (practice) {
    return;
  }

  const scope = practiceScope();
  const question = review
    ? bank.byId.get(review.ids[review.index])
    : selectQuestion(bank, state.learning, { scope, category });

  if (question) {
    practice = createPracticeItem(bank, state.learning, question.id, {
      scope,
      recentChoices,
      source: review ? "mistakes" : "practice"
    });
  }
}

function preparePresentation() {
  if (view === "practice") {
    ensurePractice();
  }

  if (view !== "exam" || state.exam || examSetup) {
    visibleResults = null;
  }

  const item = view === "practice"
    ? practice
    : view === "exam" && state.exam
      ? state.exam.items[state.exam.index] : null;

  if (item === visibleQuestion) {
    return;
  }

  visibleQuestion = item;

  if (!item) {
    return;
  }

  if (view === "practice") {
    const presented = presentPractice(bank, state.learning, item, {
      recentChoices
    });
    state = { ...state, learning: presented.learning };
    practice = presented.item;
    visibleQuestion = practice;
  } else {
    state = {
      ...state,
      learning: recordPresentation(bank, state.learning, item)
    };
  }

  void persist();
}

function render(options = {}) {
  if (!bank || !state || shell.isLeaving) {
    return;
  }

  activeCard = null;
  preparePresentation();

  const components = [];
  const views = {
    practice: renderPractice,
    exam: renderExam,
    progress: renderProgress,
    settings: renderSettings
  };

  const content = views[view](components);
  shell.render(content, { ...options, components });
  renderedView = view;
  updateShell();
}

function renderQuestion() {
  render({ focus: "#question-title", motion: "question" });
  shell.revealQuestion();
}

function navigate(destination) {
  if (location.hash === `#${destination}`) {
    changeView();
  } else {
    location.hash = destination;
  }
}

function changeView() {
  const requested = location.hash.slice(1);
  const destination = Object.hasOwn(VIEWS, requested) ? requested : "practice";

  if (requested !== destination) {
    history.replaceState(null, "", `#${destination}`);
  }

  navigationRevision += 1;
  cancelImport();
  confirmation = null;

  shell.changeView(() => {
    view = destination;
    render({ focus: "#question-title", top: true });
  }, {
    animate: renderedView !== null && renderedView !== destination
  });
}

function topicChoices() {
  const { byCategory } = scopeIndex(bank, state.preferences);

  return [
    { value: null, label: "All topics" },
    ...bank.syllabus.topics.filter(topic => byCategory.has(topic.value))
  ];
}

function studyControls(components, topics = false) {
  const topicPicker = topics
    ? createTopicPicker(topicChoices(), category, setCategory)
    : null;

  const picker = createScopePicker(bank, state.preferences, changeScope, {
    disabled: Boolean(writeOperation),
    onOpen: () => topicPicker?.close(false, false)
  });

  return node("div", { class: "view-controls" },
    include(picker, components),
    topicPicker ? include(topicPicker, components) : null
  );
}

function changeScope(next) {
  if (shell.isLeaving || writeOperation) {
    return;
  }

  const scope = normalizeScope(bank, next);
  const index = scopeIndex(bank, scope);
  if (!index.questions.length) {
    return;
  }

  const resetTopic = category !== null && !index.byCategory.has(category);

  if (resetTopic) {
    category = null;
  }

  review = null;
  practice = null;
  confirmation = null;
  state = { ...state, preferences: scope };

  render({ focus: "#study-scope", reveal: true });

  if (view !== "practice" || !practice) {
    void persist();
  }

  const label = scopeLabel(bank, scope);
  const count = index.questions.length;
  const quantity = count === 1 ? "1 question" : `${count} questions`;
  const topic = resetTopic ? " All topics selected." : "";

  shell.announce(`Study scope changed to ${label}. ${quantity} available.${topic}`);
}

function setCategory(next) {
  if (shell.isLeaving || (category === next && !review)) {
    return;
  }

  category = next;
  practice = null;
  review = null;
  renderQuestion();
}

function practiceCategory(next) {
  category = next;
  practice = null;
  review = null;
  navigate("practice");
}

function continuePractice() {
  category = null;
  practice = null;
  review = null;
  renderQuestion();
}

function nextPractice(item) {
  if (
    shell.isLeaving || view !== "practice"
    || practice !== item || item.answer === undefined
  ) {
    return;
  }

  if (review) {
    review.index += 1;
  }

  practice = null;
  renderQuestion();
}

function choosePractice(item, answer) {
  if (
    shell.isLeaving || view !== "practice" || practice !== item
    || item.answer !== undefined || item.turn !== state.learning.turn
    || item.presentedAt === null || !activeCard
  ) {
    return;
  }

  const learning = recordAnswer(bank, state.learning, item, answer, {
    scope: practiceScope(),
    category: review ? null : category
  });

  if (learning === state.learning) {
    return;
  }

  item.answer = answer;
  item.feedbackShown = true;
  state = { ...state, learning };
  activeCard.update({ answer });
  activeCard.focusAction();
  void persist();

  const message = answer === item.key
    ? "Correct."
    : answer === null
      ? `No answer selected. The correct answer is ${item.key}.`
      : `Not quite. The correct answer is ${item.key}.`;

  shell.announce(`${message} Next question is ready.`);
}

function extrasSuggestion(topic = null) {
  const scope = state.preferences;

  if (
    scope.expansion || !scope.lessons.length
    || !practiceComplete(bank, state.learning, scope, topic)
  ) {
    return null;
  }

  const core = scopeIndex(bank, scope, topic);
  const expanded = getScope(bank, { ...scope, expansion: true }, topic);

  if (expanded.length <= core.questions.length) {
    return null;
  }

  return node("p", { class: "section-note extras-suggestion" },
    "Core material recalled in practice. ",
    button("Include extra questions", () => {
      changeScope({ ...scope, expansion: true });
    }, "text-button", { disabled: Boolean(writeOperation) })
  );
}

function renderPractice(components) {
  if (review && !practice) {
    const count = review.ids.length;

    return node("section", { class: "practice-view" },
      viewHeader("Review complete"),
      node("div", { class: "panel empty-state" },
        node("h2", {}, "All caught up."),
        paragraph(`${count} ${count === 1 ? "item" : "items"} reviewed.`),
        button("Continue practicing", continuePractice, "button primary")
      )
    );
  }

  const header = review
    ? viewHeader(
      "Review",
      `Question ${review.index + 1} of ${review.ids.length} - ${review.label}`,
      button("End review", continuePractice, "text-button")
    )
    : viewHeader("Practice", null, studyControls(components, true));

  const content = node("section", { class: "practice-view" }, header);

  if (!practice) {
    content.append(node("div", { class: "panel empty-state" },
      node("h2", {}, "No questions in this topic"),
      paragraph("Choose another topic or change your study scope."),
      button("Practice all topics", continuePractice, "button primary")
    ));
    return content;
  }

  const item = practice;
  activeCard = createQuestionCard(bank, item, {
    answer: item.answer,
    readings: bank.readings,
    onAnswer: answer => choosePractice(item, answer),
    onNext: () => nextPractice(item)
  });

  content.append(include(activeCard, components));

  if (!review) {
    const suggestion = extrasSuggestion(category);
    if (suggestion) {
      content.append(suggestion);
    }
  }

  return content;
}

function examLabel(exam) {
  return `${examName(exam.mode, exam.unseen)} - ${scopeLabel(bank, exam.scope)}`;
}

function examBank(item) {
  const question = questionForItem(bank, item);

  if (question === bank.byId.get(item.id)) {
    return bank;
  }
  return { ...bank, byId: new Map([[item.id, question]]) };
}

function openExamSetup() {
  if (state.exam || shell.isLeaving) {
    return;
  }

  examSetup = true;
  confirmation = null;
  render({ focus: true, top: true });
}

function showLastExam() {
  if (shell.isLeaving || state.exam || !state.lastExam) {
    return;
  }

  examSetup = false;
  render({ focus: true, top: true });
}

function startExam(mode) {
  if (shell.isLeaving || view !== "exam" || state.exam) {
    return;
  }

  state = {
    ...state,
    exam: createExam(bank, state.learning, { mode, scope: state.preferences })
  };
  examSetup = false;
  confirmation = null;
  renderQuestion();
}

function renderExam(components) {
  if (state.exam) {
    return renderExamDraft(state.exam, components);
  }
  if (state.lastExam && !examSetup) {
    return renderExamResult(state.lastExam, components);
  }
  return renderExamSetup(components);
}

function examDescription(mode, status) {
  if (mode === "syllabus") {
    return "Samples the selected syllabus, including material you haven't seen.";
  }
  if (mode === "practised") {
    return "Uses only examples you have attempted in practice.";
  }
  if (!status.available) {
    return "Applies skills you have recalled in practice to different examples.";
  }

  const repeated = status.count - status.unseen;

  if (!repeated) {
    return "All examples are new checks of skills you have recalled in practice.";
  }
  if (!status.unseen) {
    return "This review favours examples you have practised less recently, "
      + "with at most three per word or pattern.";
  }

  return `${status.unseen} unseen and ${repeated} previously shown or cued. `
    + "All test skills you have recalled in practice.";
}

function mixedSelection(scope) {
  return scope.lessons.length > 0 && scope.vocabulary.length > 0;
}

function examRequirement(mode, status) {
  const mixed = mixedSelection(state.preferences);

  if (mode === "fresh") {
    return mixed
      ? "Recall a word or pattern from a full lesson to unlock this exam."
      : "Recall a word or pattern in practice to unlock this exam.";
  }

  if (mode === "practised") {
    if (status.introduced < status.required) {
      return `${status.introduced}/${status.required} meanings and patterns `
        + "introduced. Keep practising.";
    }

    if (status.count) {
      const progress = `${status.ready}/${status.count} eligible examples ready.`;
      return mixed
        ? `${progress} Practise more of the full lessons.`
        : `${progress} Keep practising.`;
    }
  }

  return "No questions are available for this selection.";
}

function examMode(mode, status) {
  const title = examName(mode, status.available ? status.unseen : undefined);
  const count = status.count;
  const quantity = `${count} ${count === 1 ? "question" : "questions"}`;

  return node("section", {
    class: "exam-mode",
    "aria-labelledby": `${mode}-exam-title`
  },
    node("h2", { id: `${mode}-exam-title` }, title),
    paragraph(examDescription(mode, status)),
    status.available
      ? button(`Start exam - ${quantity}`, () => startExam(mode),
        mode === "syllabus" ? "button primary" : "button", {
          "aria-label": `Start ${title.toLowerCase()}, ${quantity}`
        })
      : node("p", {
        id: `${mode}-exam-status`,
        class: "section-note",
        tabindex: "-1"
      }, icon("info"), `Locked - ${examRequirement(mode, status)}`)
  );
}

function renderExamSetup(components) {
  const scope = state.preferences;
  const available = examAvailability(bank, state.learning, { scope });

  return node("section", { class: "exam-view" },
    viewHeader("Exam", null, studyControls(components)),
    node("section", { class: "panel exam-intro" },
      paragraph("No timer. Resume anytime. Answers are revealed after finishing."),
      Object.keys(EXAM_NAMES).map(mode => examMode(mode, available[mode]))
    ),
    state.lastExam
      ? node("div", { class: "actions" },
        button("View last results", showLastExam)
      ) : null
  );
}

function discardExam() {
  state = { ...state, exam: null };
  confirmation = null;
  examSetup = true;
  void persist();
  render({ focus: true, top: true });
}

function renderExamDraft(exam, components) {
  const progress = node("div", {
    class: "exam-progress",
    role: "progressbar",
    "aria-label": "Questions answered",
    "aria-valuemin": 0,
    "aria-valuemax": exam.items.length,
    "aria-valuenow": exam.responses.length
  });

  const fill = node("span", { class: "exam-progress-fill" });
  fill.style.width = `${exam.responses.length / exam.items.length * 100}%`;
  progress.append(fill);

  const item = exam.items[exam.index];
  activeCard = createQuestionCard(examBank(item), item, {
    mode: "exam",
    answer: exam.responses[exam.index]?.answer,
    last: exam.index === exam.items.length - 1,
    onAnswer: answer => chooseExam(item, answer),
    onNext: () => nextExam(item)
  });

  return node("section", { class: "exam-view" },
    viewHeader(
      "Exam",
      examLabel(exam),
      node("span", { class: "exam-position" },
        `${exam.index + 1} / ${exam.items.length}`
      )
    ),
    progress,
    include(activeCard, components),
    node("div", { class: "exam-actions" },
      button("Discard exam", () => ask("abandon"), "text-button", {
        id: "discard-exam"
      }),
      confirm(
        "abandon",
        "Discard this unfinished exam? Its answers and score will not be kept.",
        discardExam,
        "Discard exam"
      )
    )
  );
}

function chooseExam(item, answer) {
  const exam = state.exam;

  if (
    shell.isLeaving || view !== "exam" || !exam
    || exam.items[exam.index] !== item
    || exam.responses.length !== exam.index || !activeCard || confirmation
  ) {
    return;
  }

  const result = answerExam(bank, state.learning, exam, exam.index, answer);
  if (result.exam === exam) {
    return;
  }

  state = { ...state, ...result };
  activeCard.update({ answer });
  activeCard.focusAction();
  void persist();

  const count = state.exam.responses.length;
  const progress = shell.main.querySelector(".exam-progress");
  progress.setAttribute("aria-valuenow", count);
  progress.firstElementChild.style.width = `${count / exam.items.length * 100}%`;

  const last = count === exam.items.length;
  const message = answer === null ? "Marked as not sure." : "Answer recorded.";

  shell.announce(
    `${message} ${
      last ? "You can now finish the exam." : "Next question is ready."
    }`
  );
}

function nextExam(item) {
  const exam = state.exam;

  if (
    shell.isLeaving || view !== "exam" || !exam || confirmation
    || exam.items[exam.index] !== item || exam.responses.length <= exam.index
  ) {
    return;
  }

  const next = advanceExam(exam);

  if (next.completedAt === null) {
    state = { ...state, exam: next };
    renderQuestion();
    return;
  }

  state = { ...state, exam: null, lastExam: next };
  examSetup = false;
  void persist();
  render({ focus: true, top: true });
}

function exposeExamItem(item, index, questionId) {
  const exam = state.lastExam;

  if (
    shell.isLeaving || view !== "exam" || examSetup || state.exam
    || !exam || exam.items[index] !== item || item.id !== questionId
  ) {
    return;
  }

  const result = recordExamFeedback(bank, state.learning, exam, questionId);
  state = { ...state, learning: result.learning, lastExam: result.exam };
  void persist();
}

function startMistakeReview() {
  const exam = state.lastExam;

  if (shell.isLeaving || !exam || state.exam) {
    return;
  }

  const ids = mistakeReviewIds(bank, exam);
  if (!ids.length) {
    return;
  }

  const active = scopeIndex(bank, exam.scope).activeIds;
  const scope = ids.every(id => active.has(id)) ? exam.scope : allScope(bank, true);

  review = {
    ids,
    index: 0,
    scope,
    label: scopeLabel(bank, exam.scope)
  };
  practice = null;
  category = null;
  navigate("practice");
}

function presentResults(exam, missed) {
  if (visibleResults === exam.items) {
    return;
  }

  visibleResults = exam.items;
  if (!missed.length) {
    return;
  }

  const learning = missed.reduce((current, { index }) => {
    return recordPresentation(bank, current, exam.items[index], {
      promptOnly: true
    });
  }, state.learning);

  state = { ...state, learning };
  void persist();
}

function renderExamResult(exam, components) {
  const score = scoreExam(exam);
  presentResults(exam, score.missed);

  const mistakes = score.missed.map(missed => {
    const item = exam.items[missed.index];

    return include(createResultItem(
      examBank(item), item, exam.responses[missed.index], {
        number: missed.index + 1,
        readings: bank.readings,
        onFeedback: id => exposeExamItem(item, missed.index, id)
      }
    ), components);
  });

  return node("section", { class: "exam-view" },
    viewHeader("Results", `${examLabel(exam)} - ${dateLabel(exam.completedAt)}`),
    node("section", {
      class: "panel exam-summary",
      "aria-label": "Exam score"
    },
      paragraph("Correct answers", "section-label"),
      node("p", { class: "exam-score" },
        node("strong", {}, score.correct),
        node("span", {}, `/ ${score.total}`)
      ),
      paragraph(
        score.missed.length
          ? `${score.incorrect} incorrect - ${score.unknown} not sure`
          : "All correct. Nice work.",
        score.missed.length ? "muted" : "success-text"
      ),
      node("div", { class: "actions" },
        score.missed.length
          ? button("Review mistakes", startMistakeReview, "button primary") : null,
        button(
          "Start new exam", openExamSetup,
          score.missed.length ? "button" : "button primary"
        )
      )
    ),
    mistakes.length
      ? node("section", { class: "content-section" },
        node("h2", {}, "Missed questions"),
        node("div", { class: "panel results-list" }, mistakes)
      ) : null
  );
}

function acquisitionLabel(summary) {
  return summary.acquiredPercent === null
    ? "No separately tracked targets"
    : `${summary.acquiredPercent}% recalled in practice`;
}

function learningRow(label, summary) {
  const count = `${summary.acquired} of ${summary.total} items`;

  return node("li", {},
    node("div", { class: "topic-row" },
      node("div", { class: "topic-copy" },
        node("strong", {}, label),
        node("span", { class: "topic-detail" },
          `${acquisitionLabel(summary)} - ${count}`
        ),
        node("span", { class: "topic-detail" },
          `${summary.remembered} remembered later`
        )
      )
    )
  );
}

function topicProgressRow(item) {
  const acquisition = acquisitionLabel(item);
  const detail = `${item.introduced} of ${item.total} introduced - `
    + `${item.remembered} remembered later`;
  const coverage = `${item.coverage.attempted} of `
    + `${item.coverage.total} examples attempted`;

  return node("li", {},
    button([
      node("span", { class: "topic-copy" },
        node("strong", {}, item.category),
        node("span", { class: "topic-detail" }, acquisition),
        item.total ? node("span", { class: "topic-detail" }, detail) : null,
        node("span", { class: "topic-detail" }, coverage)
      ),
      node("span", { class: "row-arrow", "aria-hidden": "true" }, "→")
    ], () => practiceCategory(item.category), "topic-row", {
      "aria-label": `Practice ${item.category}. ${acquisition}. `
        + (item.total ? `${detail}. ` : "") + `${coverage}.`
    })
  );
}

function lastExamPanel(exam) {
  return node("section", { class: "panel last-exam" },
    node("div", {},
      node("h2", {}, "Last exam"),
      paragraph(examLabel(exam), "section-label"),
      paragraph(dateLabel(exam.completedAt), "section-note"),
      examScoreLine(exam)
    ),
    !state.exam ? button("View results", () => {
      examSetup = false;
      navigate("exam");
    }) : null
  );
}

function examScoreLine(exam) {
  const score = scoreExam(exam);
  return paragraph(`${score.correct} of ${score.total} correct`, "exam-total");
}

function renderProgress(components) {
  const scope = state.preferences;
  const summary = summarize(bank, state.learning, { scope });
  const recent = summary.recent;
  const accuracy = recent.total >= 5
    ? `${Math.round(recent.accuracy * 100)}%` : "-";

  return node("section", { class: "progress-view" },
    viewHeader("Progress", null, studyControls(components)),
    node("section", {
      class: summary.due
        ? "panel stats-panel has-review-footer" : "panel stats-panel",
      "aria-labelledby": "stats-title"
    },
      node("h2", { id: "stats-title" }, "Selected material"),
      node("dl", { class: "metrics" },
        metric(
          "Meanings introduced", summary.lexical.introduced,
          `of ${summary.lexical.total} word meanings and expressions`
        ),
        metric(
          "Patterns introduced", summary.grammar.introduced,
          `of ${summary.grammar.total} grammar patterns and foundations`
        ),
        metric(
          "Review accuracy", accuracy,
          recent.total
            ? `${recent.correct} of ${recent.total} delayed checks correct`
            : "No recent delayed checks"
        )
      ),
      summary.due
        ? node("div", { class: "stats-footer" },
          node("p", { class: "review-count" },
            node("strong", {}, summary.due),
            ` ${summary.due === 1 ? "item" : "items"} worth revisiting`
          ),
          button("Practice", () => practiceCategory(null), "text-button", {
            "aria-label": "Practice all topics"
          })
        ) : null
    ),
    paragraph(
      "Review accuracy uses recent delayed practice checks, not exam scores. "
        + "A percentage appears after five checks.",
      "section-note"
    ),
    node("section", { class: "content-section" },
      node("h2", {}, "Learning and remembering"),
      paragraph(acquisitionLabel(summary), "section-label"),
      node("ul", { class: "panel topic-list" },
        learningRow("Words and expressions", summary.lexical),
        summary.grammar.total
          ? learningRow("Grammar and foundations", summary.grammar) : null
      ),
      paragraph(
        "Practice recall can improve in one sitting. Remembered later "
          + "requires successful checks after breaks. Shared meanings are "
          + "introduced once. Recall reflects the selected practice directions.",
        "section-note"
      ),
      summary.grammar.total
        ? paragraph(
          "Some patterns need successful answers across different examples. "
            + "Use All topics for the widest range of practice.",
          "section-note"
        ) : null,
      paragraph(
        `${summary.coverage.attempted} of ${summary.coverage.total} examples `
          + `attempted. ${summary.coverage.unresolved} still need correction.`,
        "section-note"
      )
    ),
    extrasSuggestion(),
    node("section", { class: "content-section" },
      node("h2", {}, "Practice by topic"),
      node("ul", { class: "panel topic-list" },
        summary.categories.map(topicProgressRow)
      )
    ),
    state.exam
      ? node("section", { class: "panel last-exam" },
        node("div", {},
          node("h2", {}, "Exam in progress"),
          paragraph(examLabel(state.exam), "section-label"),
          paragraph(
            `${state.exam.responses.length} of ${state.exam.items.length} answered`,
            "exam-total"
          )
        ),
        button("Resume exam", () => navigate("exam"))
      ) : null,
    state.lastExam ? lastExamPanel(state.lastExam) : null
  );
}

function ask(kind, value = null) {
  if (shell.isLeaving || (writeOperation && kind !== "abandon")) {
    return;
  }

  cancelImport();
  confirmation = { kind, value };
  setNotice();

  render({ focus: "#confirm-cancel" });
  shell.main.querySelector(".confirmation")?.scrollIntoView({
    block: "nearest", behavior: "auto"
  });
}

function confirm(kind, message, action, label) {
  const request = confirmation;
  if (request?.kind !== kind) {
    return null;
  }

  return confirmationPanel(message, label,
    () => {
      if (confirmation === request && !shell.isLeaving) {
        action(request.value);
      }
    },
    () => {
      if (confirmation !== request || shell.isLeaving) {
        return;
      }

      cancelImport();
      confirmation = null;
      const target = kind === "recover" && request.value.text ? "import" : kind;
      render({ focus: CONFIRMATION_TARGETS[target] ?? true });
    }
  );
}

async function saveReplacement(success, failure, replace = true) {
  if (writeOperation) {
    return;
  }

  cancelImport();
  cancelPendingSaves();
  sessionRevision += 1;
  confirmation = null;
  savingPaused = false;
  warning = null;

  const operation = {
    notice: setNotice("Saving progress..."),
    navigation: navigationRevision
  };

  writeOperation = operation;
  render({ focus: "#settings-status", reveal: true });

  const result = await persist(replace);

  if (writeOperation !== operation) {
    return;
  }

  if (result.status === "saved") {
    recovery = null;
  }

  writeOperation = null;
  const ownsNotice = operation.notice === noticeRevision;

  if (ownsNotice) {
    setNotice(
      result.status === "saved" ? success
        : result.status === "failed" ? failure
          : "Saving was cancelled. Export this session if needed."
    );
  }

  if (
    ownsNotice && view === "settings"
    && operation.navigation === navigationRevision
  ) {
    render({ focus: "#settings-status", reveal: true });
  } else if (view === "settings") {
    refreshSettings();
  } else if (!shell.isLeaving && shell.main.querySelector("#study-scope")) {
    render();
  }
}

function replaceState(next, success, failure, replace = true) {
  if (writeOperation) {
    return;
  }

  state = next;
  category = null;
  practice = null;
  review = null;
  visibleQuestion = null;
  visibleResults = null;
  examSetup = false;
  recentChoices.clear();
  void saveReplacement(success, failure, replace);
}

function reloadProgress() {
  cancelPendingSaves();
  sessionRevision += 1;
  dirty = false;
  location.reload();
}

function saveRecovery() {
  if (!savingPaused) {
    return null;
  }

  return node("div", { class: "save-recovery" },
    node("h3", {}, "Choose which progress to keep"),
    paragraph("Export a backup before replacing either version."),
    node("div", { class: "actions" },
      button("Reload saved progress", () => ask("reload"), "button", {
        id: "reload-progress"
      }),
      button("Save this session", () => ask("save"), "button", {
        id: "overwrite-progress"
      })
    ),
    confirm(
      "reload",
      "Reload the latest saved progress? Unsaved changes in this session "
        + "will be lost.",
      reloadProgress,
      "Reload saved progress"
    ),
    confirm(
      "save",
      "Replace the browser save with this session? This may overwrite "
        + "changes made in another tab.",
      () => saveReplacement(
        "Progress saved.",
        "This session could not be saved. Export before closing."
      ),
      "Replace saved progress"
    )
  );
}

function recoveryPrompt() {
  if (confirmation?.kind !== "recover") {
    return null;
  }

  const { omitted, text } = confirmation.value;
  const source = text ? "this file" : "the original browser save";

  return node("div", {},
    text ? button("Download original file", () => downloadSnapshot(
      () => text, "han-original-import", "Original file download started."
    ), "button") : null,
    confirm(
      "recover",
      `Replace this session and browser save with progress from ${source}? `
        + "Learning, preferences and compatible exams will be kept. "
        + `The following cannot be retained: ${omitted.join(" ")}`,
      candidate => replaceState(
        candidate.state,
        "Progress recovered without incompatible exams.",
        "Recovered into this session only. Export before closing.",
        "recover"
      ),
      "Recover and replace progress"
    )
  );
}

function originalSavePanel() {
  if (originalText === null) {
    return null;
  }

  return node("div", { class: "save-recovery" },
    node("h3", {}, "Original saved data"),
    paragraph(
      "This saved data could not be loaded. You can download an unchanged "
        + "copy until you close or reload this page."
    ),
    node("div", { class: "actions" },
      button("Download original saved data", downloadOriginal, "button", {
        id: "download-original"
      }),
      recovery
        ? button("Recover progress", () => ask("recover", recovery), "button", {
          id: "recover-progress", disabled: Boolean(writeOperation)
        }) : null
    )
  );
}

window.addEventListener("storage", event => {
  if (event.key !== "han:theme" && event.key !== null) {
    return;
  }

  try {
    if (event.storageArea !== localStorage) {
      return;
    }
    applyTheme(localStorage.getItem("han:theme"));
  } catch {
    return;
  }

  const value = document.documentElement.dataset.preference;
  const radio = document.getElementById(`theme-${value}`);
  if (radio) {
    radio.checked = true;
  }
});

function appearanceControl() {
  const options = ["System", "Light", "Dark"].map(label => {
    const value = label.toLowerCase();
    const input = node("input", {
      type: "radio", name: "theme", value, id: `theme-${value}`, class: "sr-only",
      checked: value === document.documentElement.dataset.preference
    });
    return node("label", {}, input, icon(value), label);
  });

  const group = node("fieldset", {
    class: "appearance", "aria-labelledby": "appearance-title"
  }, options);

  group.addEventListener("change", event => {
    const { value } = event.target;
    applyTheme(value);
    try {
      if (value === "system") {
        localStorage.removeItem("han:theme");
      } else {
        localStorage.setItem("han:theme", value);
      }
    } catch {}
  });
  return group;
}

function renderSettings() {
  const busy = Boolean(writeOperation);
  const fileInput = node("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
    disabled: busy,
    "aria-label": "Import progress file"
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) {
      void prepareImport(file);
    }
    fileInput.value = "";
  });

  return node("section", { class: "settings-view" },
    viewHeader("Settings"),
    node("div", { class: "panel settings-panel" },
      node("section", { class: "settings-section" },
        node("h2", { id: "appearance-title" }, "Appearance"),
        appearanceControl()
      ),
      node("section", { class: "settings-section" },
        node("h2", {}, "Backups"),
        paragraph(
          "Progress is saved in this browser. Export a backup before switching "
            + "devices or replacing your saved progress."
        ),
        typeof globalThis.navigator?.locks?.request !== "function"
          ? paragraph(
            "This browser cannot coordinate saves between tabs. Use only one "
              + "Han tab at a time to avoid overwriting progress.",
            "section-note"
          ) : null,
        node("div", { class: "actions" },
          button("Export this session", downloadProgress, "button primary", {
            id: "export-progress"
          }),
          button("Import progress", () => fileInput.click(), "button", {
            id: "import-progress", disabled: busy
          })
        ),
        fileInput,
        originalSavePanel(),
        recoveryPrompt(),
        confirm(
          "import",
          "Replace your current progress with this file? Export a backup "
            + "first if you want to keep what you have.",
          imported => replaceState(
            imported,
            "Progress imported.",
            "Progress imported into this session, but not saved. "
              + "Export a backup before closing."
          ),
          "Replace progress"
        ),
        saveRecovery()
      ),
      node("section", { class: "settings-section" },
        node("h2", {}, "Reset progress"),
        paragraph(
          "Clear practice history, exam results and preferences for all lessons."
        ),
        node("div", { class: "actions" },
          button("Reset all progress", () => ask("reset"), "button danger", {
            id: "reset-progress", disabled: busy
          })
        ),
        confirm(
          "reset",
          "Delete all progress in this session and the browser save? "
            + "Export a backup first if you might want it later.",
          () => replaceState(
            createState(bank),
            "Progress reset.",
            "Progress reset in this session, but the browser save could not "
              + "be replaced."
          ),
          "Delete all progress"
        )
      )
    ),
    node("p", {
      id: "settings-status",
      class: "settings-status",
      role: "status",
      tabindex: "-1"
    }, notice)
  );
}

async function prepareImport(file) {
  if (writeOperation || shell.isLeaving || view !== "settings") {
    return;
  }

  cancelImport();
  const revision = importRevision;
  readingImport = true;
  confirmation = null;
  setNotice("Reading progress file...");
  render({ focus: "#settings-status", reveal: true });

  let text;

  try {
    if (file.size > MAX_BYTES) {
      throw new Error("The progress file is too large.");
    }

    text = await file.text();
    if (revision !== importRevision || view !== "settings") {
      return;
    }

    const imported = importState(text, bank);
    readingImport = false;
    ask("import", imported);
  } catch (error) {
    if (revision !== importRevision || view !== "settings") {
      return;
    }

    readingImport = false;
    if (error.recovery) {
      ask("recover", { ...error.recovery, text });
      return;
    }

    setNotice(error.message);
    render({ focus: "#settings-status", reveal: true });
  }
}

function downloadSnapshot(getText, prefix, message) {
  cancelImport();
  let link = null;
  let url = null;

  try {
    const blob = new Blob([getText()], { type: "application/json" });
    url = URL.createObjectURL(blob);

    const date = new Date().toISOString().slice(0, 10);
    link = node("a", {
      href: url,
      download: `${prefix}-${date}.json`
    });
    document.body.append(link);
    link.click();
    setNotice(message);
  } catch (error) {
    setNotice(
      `The download could not be started. ${error.message || "Please try again."}`
    );
  } finally {
    link?.remove();
    if (url) {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  render({ focus: "#settings-status", reveal: true });
}

function downloadProgress() {
  downloadSnapshot(
    () => exportState(state),
    "han-progress",
    "Your session backup download has started."
  );
}

function downloadOriginal() {
  if (originalText !== null) {
    downloadSnapshot(
      () => originalText,
      "han-original-save",
      "The original saved data download has started."
    );
  }
}

function guardUnsavedChanges(event) {
  if (dirty) {
    event.preventDefault();
    event.returnValue = "";
  }
}

function start() {
  shell.render(node("div", {
    class: "loading", role: "status"
  }, paragraph("Loading questions...")));

  try {
    bank = normalizeBank(source);

    const loaded = loadState(bank);
    state = loaded.state;
    originalText = loaded.originalText;
    recovery = loaded.recovery;
    warning = loaded.warning;
    savingPaused = Boolean(warning);

    changeView();
    watchStateChanges(handleStorageChange);
    window.addEventListener("hashchange", changeView);
    window.addEventListener("beforeunload", guardUnsavedChanges);
  } catch (error) {
    cancelPendingSaves();
    sessionRevision += 1;
    bank = null;
    state = null;
    activeCard = null;
    visibleQuestion = null;
    visibleResults = null;
    renderedView = null;
    dirty = false;

    shell.render(node("section", { class: "panel empty-state" },
      heading("Unable to load the practice tool"),
      paragraph(error.message),
      paragraph(
        "Use static hosting or a local HTTP server instead of opening "
          + "index.html directly. Check that all application files are present."
      ),
      button("Try again", () => location.reload(), "button primary")
    ), { focus: true });

    document.title = "Unable to load - Han";
  }
}

start();
