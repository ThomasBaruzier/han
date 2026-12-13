import { allScope, defaultScope, getScope, normalizeScope } from "./scope.js";
import { button, icon, node, promptText } from "./ui.js";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const compactScreen = window.matchMedia("(max-width: 40rem)");

const LESSON_MODES = [
  ["off", "Off"],
  ["vocabulary", "Vocab"],
  ["full", "Full"]
];

function ranges(ids) {
  const parts = [];

  for (let index = 0; index < ids.length; index += 1) {
    const first = ids[index];

    while (ids[index + 1] === ids[index] + 1) {
      index += 1;
    }

    parts.push(first === ids[index] ? String(first) : `${first}-${ids[index]}`);
  }

  return parts.join(", ");
}

function sameIds(first, second) {
  return first.length === second.length && first.every(id => second.includes(id));
}

function sameMaterial(first, second) {
  return sameIds(first.lessons, second.lessons)
    && sameIds(first.vocabulary, second.vocabulary);
}

function presetsFor(bank) {
  const { midterm, final } = bank.syllabus;
  const all = allScope(bank).lessons;
  const handouts = all.filter(id => bank.syllabus.lessons.get(id).handout.size);
  const recommended = defaultScope(bank);

  return [
    {
      id: "midterm",
      label: "Midterm",
      detail: `Lessons ${ranges(midterm)}`,
      lessons: midterm,
      vocabulary: []
    },
    {
      id: "final",
      label: "Final",
      detail: `Lessons ${ranges(final)}`,
      lessons: final,
      vocabulary: []
    },
    {
      id: "recommended",
      label: "Final + vocabulary",
      short: "Final + vocab",
      detail: `Lessons ${ranges(final)} and vocabulary from ${ranges(midterm)}`,
      lessons: recommended.lessons,
      vocabulary: recommended.vocabulary
    },
    {
      id: "all",
      label: "Entire course",
      detail: `Lessons ${ranges(all)}`,
      lessons: all,
      vocabulary: []
    },
    {
      id: "vocabulary",
      label: "Vocabulary only",
      detail: `Vocabulary from lessons ${ranges(handouts)}`,
      lessons: [],
      vocabulary: handouts
    }
  ];
}

function customLabel(scope) {
  const parts = [];

  if (scope.lessons.length) {
    const label = scope.lessons.length === 1 ? "Lesson" : "Lessons";
    parts.push(`${label} ${ranges(scope.lessons)}`);
  }
  if (scope.vocabulary.length) {
    parts.push(`Vocabulary ${ranges(scope.vocabulary)}`);
  }

  return parts.join(" + ");
}

function selectionLabel(presets, scope, compact = false) {
  const preset = presets.find(item => sameMaterial(item, scope));
  let label;

  if (preset) {
    label = compact ? preset.short ?? preset.label : preset.label;
  } else {
    label = compact ? "Custom" : customLabel(scope);
  }

  return scope.expansion && scope.lessons.length ? `${label} + extras` : label;
}

export function scopeLabel(bank, scope) {
  return selectionLabel(presetsFor(bank), scope);
}

function lessonTable(bank, controls) {
  const head = node("tr", {},
    node("th", { scope: "col" }, "Lesson"),
    LESSON_MODES.map(([, label]) => node("th", { scope: "col" }, label))
  );

  const body = node("tbody");

  for (const lesson of bank.syllabus.lessons.values()) {
    const { id, label, handout } = lesson;
    const row = node("tr", {},
      node("th", { scope: "row" },
        node("span", { class: "scope-lesson-number" }, `${id}. `),
        promptText(label)
      )
    );

    const inputs = {};

    for (const [mode, name] of LESSON_MODES) {
      const description = mode === "vocabulary" ? "Vocabulary only" : name;
      const input = node("input", {
        type: "radio",
        name: `lesson-${id}`,
        value: mode,
        disabled: mode === "vocabulary" && !handout.size,
        "aria-label": `Lesson ${id}: ${description}`
      });

      inputs[mode] = input;
      row.append(node("td", {},
        node("label", { class: "scope-cell" }, input)
      ));
    }

    controls.set(id, inputs);
    body.append(row);
  }

  return node("table", { class: "scope-table" },
    node("caption", { class: "sr-only" }, "Choose how to study each lesson"),
    node("thead", {}, head),
    body
  );
}

function presetRow(preset, input) {
  const recommended = preset.id === "recommended";

  return node("label", { class: "scope-preset" },
    input,
    node("span", { class: "scope-preset-copy" },
      node("span", { class: "scope-preset-title" },
        node("strong", {}, preset.label),
        recommended
          ? node("span", { class: "scope-badge" }, "Recommended") : null
      ),
      node("span", { class: "scope-preset-detail" }, preset.detail)
    )
  );
}

function createEditor(bank, presets, current, cancel, commit, reposition) {
  const radios = new Map();
  const lessons = new Map();

  const presetList = node("fieldset", { class: "scope-presets" },
    node("legend", { class: "sr-only" }, "Choose a preset")
  );

  for (const preset of presets) {
    const input = node("input", {
      type: "radio",
      name: "scope-preset",
      value: preset.id
    });

    radios.set(preset.id, input);
    presetList.append(presetRow(preset, input));
  }

  const summary = node("summary", {},
    node("span", {}, "Customize lessons"),
    icon("chevron")
  );

  const custom = node("details", { class: "scope-custom" },
    summary,
    node("p", { class: "scope-help", id: "scope-help" },
      "Vocab includes only the handout. Full includes the lesson and its handout."
    ),
    lessonTable(bank, lessons)
  );

  const extras = node("input", {
    type: "checkbox",
    "aria-describedby": "scope-extras-help"
  });

  const extrasRow = node("label", { class: "scope-extras" },
    node("span", { class: "scope-extras-copy" },
      node("strong", {}, "Include extra questions"),
      node("span", {
        class: "scope-preset-detail",
        id: "scope-extras-help"
      }, "Supplementary practice for full lessons.")
    ),
    extras
  );

  const preview = node("p", {
    class: "scope-preview",
    role: "status",
    "aria-atomic": "true"
  });

  const apply = node("button", {
    type: "submit",
    class: "button primary scope-apply"
  }, "Apply");

  const form = node("form", { class: "scope-form" },
    node("header", { class: "scope-heading" },
      node("h2", { id: "scope-title" }, "Study scope"),
      button(icon("cross"), cancel, "text-button scope-close", {
        "aria-label": "Close without applying changes"
      })
    ),
    node("div", { class: "scope-content" },
      presetList,
      custom,
      extrasRow
    ),
    node("footer", { class: "scope-footer" },
      preview,
      node("div", { class: "scope-actions" },
        button("Cancel", cancel, "text-button"),
        apply
      )
    )
  );

  const dialog = node("dialog", {
    class: "scope-dialog",
    id: "scope-dialog",
    "aria-labelledby": "scope-title"
  }, form);

  let draft = null;
  let outside = false;

  function selectMaterial(scope) {
    for (const [id, inputs] of lessons) {
      const mode = scope.lessons.includes(id) ? "full"
        : scope.vocabulary.includes(id) ? "vocabulary" : "off";
      inputs[mode].checked = true;
    }
  }

  function update() {
    const full = [];
    const vocabulary = [];

    for (const [id, inputs] of lessons) {
      if (inputs.full.checked) {
        full.push(id);
      } else if (inputs.vocabulary.checked) {
        vocabulary.push(id);
      }
    }

    extras.disabled = full.length === 0;
    if (extras.disabled) {
      extras.checked = false;
    }

    for (const preset of presets) {
      radios.get(preset.id).checked = sameMaterial(preset, {
        lessons: full,
        vocabulary
      });
    }

    if (!full.length && !vocabulary.length) {
      draft = null;
      apply.disabled = true;
      preview.textContent = "Select at least one lesson.";
      reposition();
      return;
    }

    draft = normalizeScope(bank, {
      lessons: full,
      vocabulary,
      expansion: extras.checked
    });

    const count = getScope(bank, draft).length;
    apply.disabled = count === 0;
    preview.textContent = `${count} ${count === 1 ? "question" : "questions"}`;
    reposition();
  }

  form.addEventListener("change", event => {
    if (event.target.name === "scope-preset") {
      const preset = presets.find(item => item.id === event.target.value);
      selectMaterial(preset);
    }

    update();
  });

  form.addEventListener("submit", event => {
    event.preventDefault();

    if (!draft || apply.disabled) {
      return;
    }

    if (sameMaterial(current, draft) && current.expansion === draft.expansion) {
      cancel();
    } else {
      commit(draft);
    }
  });

  custom.addEventListener("toggle", reposition);

  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    cancel();
  });

  dialog.addEventListener("pointerdown", event => {
    outside = event.target === dialog && event.button === 0;
  });

  dialog.addEventListener("pointercancel", () => {
    outside = false;
  });

  dialog.addEventListener("click", event => {
    if (outside && event.target === dialog) {
      cancel();
    }
    outside = false;
  });

  selectMaterial(current);
  extras.checked = current.expansion;
  update();

  const selected = presets.find(preset => sameMaterial(preset, current));
  custom.open = !selected;

  const initialFocus = selected ? radios.get(selected.id) : summary;
  initialFocus.autofocus = true;

  return { dialog, initialFocus };
}

export function createScopePicker(bank, current, onApply, options = {}) {
  const { disabled = false, onOpen = () => {} } = options;
  const presets = presetsFor(bank);
  const title = selectionLabel(presets, current);
  const compact = selectionLabel(presets, current, true);

  const trigger = button([
    node("span", { class: "scope-trigger-label" }, compact),
    icon("chevron")
  ], open, "scope-trigger", {
    id: "study-scope",
    disabled,
    title,
    "aria-label": `Study scope: ${title}. Change study scope`,
    "aria-haspopup": "dialog",
    "aria-expanded": "false"
  });

  const element = node("div", { class: "scope-picker" }, trigger);

  let editor = null;
  let animation = null;
  let controller = null;
  let closing = false;
  let disposed = false;

  function position() {
    const dialog = editor?.dialog;

    if (!dialog?.open || closing || disposed) {
      return;
    }

    const viewport = window.visualViewport;
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? window.innerHeight;
    const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const gap = Math.min(16, Math.max(8, width * 0.025));
    const available = Math.max(0, width - 2 * gap);
    const maximum = Math.max(0, height - 2 * gap);

    dialog.style.width = `${Math.min(available, 26 * size)}px`;
    dialog.style.maxHeight = `${maximum}px`;

    const bounds = trigger.getBoundingClientRect();
    const panelWidth = dialog.offsetWidth;
    const panelHeight = dialog.offsetHeight;
    const right = x + width - gap;
    const bottom = y + height - gap;

    let left;
    let top;

    if (compactScreen.matches) {
      left = x + (width - panelWidth) / 2;
      top = y + (height - panelHeight) / 2;
    } else {
      const below = bounds.bottom + 8;
      const above = bounds.top - panelHeight - 8;

      left = bounds.right - panelWidth;
      top = below + panelHeight <= bottom || above < y + gap ? below : above;
    }

    left = Math.max(x + gap, Math.min(left, right - panelWidth));
    top = Math.max(y + gap, Math.min(top, bottom - panelHeight));

    dialog.style.left = `${Math.round(left)}px`;
    dialog.style.top = `${Math.round(top)}px`;
  }

  function stopAnimation() {
    if (animation) {
      animation.onfinish = null;
      animation.cancel();
      animation = null;
    }
  }

  function animate(opening, finish) {
    stopAnimation();

    const dialog = editor.dialog;
    if (
      reducedMotion.matches
      || typeof dialog.animate !== "function"
      || document.hidden
    ) {
      finish();
      return;
    }

    const offset = compactScreen.matches ? 4 : -4;
    const hidden = { opacity: 0, transform: `translateY(${offset}px)` };
    const visible = { opacity: 1, transform: "translateY(0)" };

    animation = dialog.animate(
      opening ? [hidden, visible] : [visible, hidden],
      {
        duration: opening ? 170 : 130,
        easing: opening ? "cubic-bezier(0.22, 1, 0.36, 1)" : "ease-in",
        fill: "both"
      }
    );

    animation.onfinish = () => {
      stopAnimation();
      finish();
    };
  }

  function remove(restoreFocus) {
    stopAnimation();
    controller?.abort();
    controller = null;

    const dialog = editor?.dialog;
    editor = null;
    closing = false;

    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");

    if (dialog?.open) {
      dialog.close();
    }
    dialog?.remove();

    if (restoreFocus && !disposed && trigger.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  }

  function close(restoreFocus = true, animated = true, next = null) {
    if (!editor) {
      return;
    }

    if (!animated || disposed) {
      remove(restoreFocus);
      return;
    }

    if (closing) {
      return;
    }

    closing = true;
    editor.dialog.classList.add("is-closing");

    animate(false, () => {
      remove(restoreFocus);

      if (next && !disposed && element.isConnected) {
        onApply(next);
      }
    });
  }

  function open() {
    if (disposed || editor || disabled || !element.isConnected) {
      return;
    }

    onOpen();

    editor = createEditor(
      bank,
      presets,
      current,
      () => close(),
      next => close(false, true, next),
      position
    );

    const { dialog, initialFocus } = editor;
    controller = new AbortController();
    const { signal } = controller;

    element.append(dialog);
    trigger.setAttribute("aria-controls", dialog.id);
    trigger.setAttribute("aria-expanded", "true");

    dialog.showModal();
    position();
    initialFocus.focus({ preventScroll: true });

    window.visualViewport?.addEventListener("resize", position, { signal });
    window.visualViewport?.addEventListener("scroll", position, {
      signal, passive: true
    });

    reducedMotion.addEventListener("change", () => {
      if (reducedMotion.matches) {
        animation?.finish();
      }
    }, { signal });

    window.addEventListener("beforeprint", () => close(false, false), { signal });

    animate(true, () => {});
  }

  return {
    element,
    close,
    position,
    refresh: position,
    dispose() {
      disposed = true;
      remove(false);
    }
  };
}
