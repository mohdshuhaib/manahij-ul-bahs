const STORAGE_KEY = "manahij-ul-bahs-mcq-state-v2";
const SOUND_CACHE_KEY = "manahij-ul-bahs-sound-cache-v1";
const SOUND_CACHE_NAME = "manahij-ul-bahs-feedback-sounds-v1";

const questions = Array.isArray(window.quizQuestions) ? window.quizQuestions : [];
const soundPools = {
  success: ["correct.mp3", "correct1.mp3", "correct2.mp3", "correct3.mp3"],
  error: ["wrong.mp3", "wrong1.mp3", "wrong2.mp3", "wrong3.mp3", "wrong4.mp3", "wrong5.mp3", "wrong6.mp3", "wrong7.mp3", "wrong8.mp3"],
};

let state = {
  order: [],
  optionOrders: {},
  soundQueues: {},
  current: 0,
  answers: {},
  submitted: false,
  sound: true,
};

const feedbackSounds = Object.fromEntries(
  Object.entries(soundPools).map(([type, files]) => [
    type,
    files.map((file) => {
      const sound = new Audio(file);
      sound.preload = "auto";
      sound.load();
      return sound;
    }),
  ])
);

const els = {
  progressText: document.querySelector("#progressText"),
  answeredText: document.querySelector("#answeredText"),
  progressFill: document.querySelector("#progressFill"),
  questionState: document.querySelector("#questionState"),
  questionIndex: document.querySelector("#questionIndex"),
  questionText: document.querySelector("#questionText"),
  optionsGrid: document.querySelector("#optionsGrid"),
  optionNotes: document.querySelector("#optionNotes"),
  previousQuestion: document.querySelector("#previousQuestion"),
  nextQuestion: document.querySelector("#nextQuestion"),
  submitQuiz: document.querySelector("#submitQuiz"),
  refreshQuiz: document.querySelector("#refreshQuiz"),
  resultPanel: document.querySelector("#resultPanel"),
  questionModal: document.querySelector("#questionModal"),
  openQuestionMap: document.querySelector("#openQuestionMap"),
  closeQuestionMap: document.querySelector("#closeQuestionMap"),
  questionNumberGrid: document.querySelector("#questionNumberGrid"),
  soundToggle: document.querySelector("#soundToggle"),
  soundIcon: document.querySelector("#soundIcon"),
  soundLabel: document.querySelector("#soundLabel"),
};

const arabicNumber = new Intl.NumberFormat("ar-EG", { useGrouping: false });

function formatNumber(number) {
  return arabicNumber.format(number);
}

function shuffle(items) {
  if (!crypto?.getRandomValues) {
    return [...items].sort(() => Math.random() - 0.5);
  }

  return [...items]
    .map((item) => ({ item, sort: crypto.getRandomValues(new Uint32Array(1))[0] }))
    .sort((a, b) => a.sort - b.sort)
    .map(({ item }) => item);
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function correctOptionIndex(question) {
  if (Number.isInteger(question.answer)) {
    return question.answer;
  }

  if (Number.isInteger(question.correct)) {
    return question.correct;
  }

  const answerText = normalizeText(question.answer ?? question.correctAnswer);
  return question.options.findIndex((option) => normalizeText(option) === answerText);
}

function optionOrderFor(question) {
  if (!Array.isArray(state.optionOrders[question.id]) || state.optionOrders[question.id].length !== question.options.length) {
    state.optionOrders[question.id] = shuffle(question.options.map((_, index) => index));
  }

  return state.optionOrders[question.id];
}

function orderedQuestions() {
  return state.order.map((id) => questions.find((question) => question.id === id)).filter(Boolean);
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // The quiz remains usable when storage is blocked.
  }
}

function saveSoundCacheStatus(status) {
  try {
    localStorage.setItem(SOUND_CACHE_KEY, JSON.stringify(status));
  } catch {
    // Audio still preloads through the browser cache when localStorage is unavailable.
  }
}

function resetState({ keepSound = true } = {}) {
  const previousSound = state.sound;
  state = {
    order: shuffle(questions.map((question) => question.id)),
    optionOrders: {},
    soundQueues: state.soundQueues || {},
    current: 0,
    answers: {},
    submitted: false,
    sound: keepSound ? previousSound : true,
  };
  questions.forEach((question) => optionOrderFor(question));
}

function loadState() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    resetState();
    saveState();
    return;
  }

  try {
    const parsed = JSON.parse(saved);
    const validIds = new Set(questions.map((question) => question.id));
    state = {
      ...state,
      ...parsed,
      order: Array.isArray(parsed.order) ? parsed.order.filter((id) => validIds.has(id)) : [],
      optionOrders: parsed.optionOrders && typeof parsed.optionOrders === "object" ? parsed.optionOrders : {},
      soundQueues: parsed.soundQueues && typeof parsed.soundQueues === "object" ? parsed.soundQueues : {},
      answers: parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {},
    };

    const missing = questions.map((question) => question.id).filter((id) => !state.order.includes(id));
    state.order = [...state.order, ...shuffle(missing)];
    questions.forEach((question) => optionOrderFor(question));
  } catch {
    resetState();
  }
}

function nextSoundIndex(type) {
  const pool = soundPools[type];
  if (!Array.isArray(pool) || !pool.length) return -1;

  if (!Array.isArray(state.soundQueues[type]) || !state.soundQueues[type].length) {
    state.soundQueues[type] = shuffle(pool.map((_, index) => index));
  }

  const next = state.soundQueues[type].shift();
  saveState();
  return next;
}

function playTone(type) {
  if (!state.sound || !feedbackSounds[type]) return;

  const nextIndex = nextSoundIndex(type);
  const source = feedbackSounds[type][nextIndex];
  if (!source) return;

  const sound = source.cloneNode();
  sound.volume = 0.75;
  sound.play().catch(() => {});
}

async function cacheFeedbackSounds() {
  const files = Object.values(soundPools).flat();

  if (!("caches" in window)) {
    saveSoundCacheStatus({ cached: false, reason: "cache-api-unavailable", files });
    return;
  }

  try {
    const cache = await caches.open(SOUND_CACHE_NAME);
    for (const file of files) {
      try {
        const cached = await cache.match(file);
        if (!cached) {
          const response = await fetch(file, { cache: "force-cache" });
          if (response.ok) await cache.put(file, response);
        }
      } catch {
        // One missing or interrupted sound should not block the rest of the quiz.
      }
    }
    saveSoundCacheStatus({ cached: true, files, updatedAt: new Date().toISOString() });
  } catch {
    saveSoundCacheStatus({ cached: false, reason: "cache-failed", files });
  }
}

function warmFeedbackSounds() {
  window.setTimeout(() => {
    cacheFeedbackSounds();
  }, 1200);
}

function unlockAudio() {
  if (!state.sound) return;
  Object.values(feedbackSounds)
    .flat()
    .forEach((sound) => {
      sound.load();
    });
  document.removeEventListener("pointerdown", unlockAudio);
  document.removeEventListener("keydown", unlockAudio);
}

document.addEventListener("pointerdown", unlockAudio, { once: true });
document.addEventListener("keydown", unlockAudio, { once: true });

function renderSoundToggle() {
  els.soundToggle.classList.toggle("is-muted", !state.sound);
  els.soundToggle.setAttribute("aria-label", state.sound ? "إيقاف الصوت" : "تشغيل الصوت");
  els.soundToggle.setAttribute("title", state.sound ? "إيقاف الصوت" : "تشغيل الصوت");
  els.soundIcon.textContent = state.sound ? "♪" : "×";
  els.soundLabel.textContent = state.sound ? "الصوت يعمل" : "الصوت متوقف";
}

function currentQuestion() {
  return orderedQuestions()[state.current];
}

function updateSubmitState() {
  const allAnswered = questions.length > 0 && questions.every((question) => state.answers[question.id] !== undefined);
  els.submitQuiz.disabled = !allAnswered;
}

function renderNotes(question) {
  const selected = state.answers[question.id];
  if (selected === undefined) {
    els.optionNotes.hidden = true;
    els.optionNotes.innerHTML = "";
    return;
  }

  const correctIndex = correctOptionIndex(question);
  const isCorrect = selected === correctIndex;
  const explanation = question.explanation || question.notes?.[selected] || "";

  els.optionNotes.hidden = false;
  els.optionNotes.innerHTML = `
    <p class="note-title">${isCorrect ? "إجابة صحيحة" : "الإجابة تحتاج إلى مراجعة"}</p>
    <p>${explanation || `الإجابة الصحيحة: ${question.options[correctIndex] || "غير محددة"}`}</p>
  `;
}

function renderEmptyState() {
  els.questionState.textContent = "لا توجد أسئلة";
  els.questionIndex.textContent = "٠٠";
  els.questionText.textContent = "أضف الأسئلة داخل ملف questions-data.js لبدء الاختبار.";
  els.optionsGrid.innerHTML = "";
  els.optionNotes.hidden = true;
  els.previousQuestion.disabled = true;
  els.nextQuestion.disabled = true;
  els.submitQuiz.disabled = true;
  renderProgress();
}

function renderQuestion() {
  const ordered = orderedQuestions();
  if (!ordered.length) {
    renderEmptyState();
    return;
  }

  if (state.current >= ordered.length) state.current = Math.max(0, ordered.length - 1);
  const question = currentQuestion();
  const selected = state.answers[question.id];
  const correctIndex = correctOptionIndex(question);
  const optionOrder = optionOrderFor(question);

  els.questionState.textContent = selected === undefined ? "اختر الإجابة الصحيحة" : selected === correctIndex ? "تمت الإجابة بشكل صحيح" : "تم اختيار إجابة خاطئة";
  els.questionIndex.textContent = formatNumber(state.current + 1).padStart(2, "٠");
  els.questionText.textContent = question.question;
  els.previousQuestion.disabled = state.current === 0;
  els.nextQuestion.disabled = state.current === ordered.length - 1;
  els.optionsGrid.innerHTML = optionOrder
    .map((originalIndex, displayIndex) => {
      const option = question.options[originalIndex];
      const isSelected = selected === originalIndex;
      const reveal = selected !== undefined;
      const resultClass = reveal && originalIndex === correctIndex ? "is-correct" : reveal && isSelected ? "is-wrong" : "";
      return `
        <button class="option-btn ${isSelected ? "is-selected" : ""} ${resultClass}" type="button" data-option="${originalIndex}" ${reveal ? "disabled" : ""}>
          <span class="option-letter">${formatNumber(displayIndex + 1)}</span>
          <span>${option}</span>
        </button>
      `;
    })
    .join("");

  renderNotes(question);
  renderProgress();
  updateSubmitState();
  saveState();
}

function renderProgress() {
  const ordered = orderedQuestions();
  const answeredCount = questions.filter((question) => state.answers[question.id] !== undefined).length;
  const progress = ordered.length ? ((state.current + 1) / ordered.length) * 100 : 0;
  els.progressText.textContent = ordered.length ? `السؤال ${formatNumber(Math.min(state.current + 1, ordered.length))} من ${formatNumber(ordered.length)}` : "لا توجد أسئلة";
  els.answeredText.textContent = `تمت الإجابة عن ${formatNumber(answeredCount)} من ${formatNumber(questions.length)}`;
  els.progressFill.style.width = `${progress}%`;
}

function renderQuestionMap() {
  const ordered = orderedQuestions();
  els.questionNumberGrid.innerHTML = ordered
    .map((question, index) => {
      const classes = [
        "number-btn",
        state.answers[question.id] !== undefined ? "is-answered" : "",
        index === state.current ? "is-current" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<button class="${classes}" type="button" data-question="${index}">${formatNumber(index + 1)}</button>`;
    })
    .join("");
}

function selectOption(index) {
  const question = currentQuestion();
  if (!question || state.submitted || state.answers[question.id] !== undefined) return;

  const correctIndex = correctOptionIndex(question);
  state.answers[question.id] = index;
  playTone(index === correctIndex ? "success" : "error");
  renderQuestion();
}

function submitQuiz() {
  if (!questions.every((question) => state.answers[question.id] !== undefined)) return;

  const correct = questions.filter((question) => state.answers[question.id] === correctOptionIndex(question)).length;
  state.submitted = true;
  els.resultPanel.hidden = false;
  els.resultPanel.innerHTML = `
    <strong>النتيجة النهائية</strong>
    <span>${formatNumber(correct)} / ${formatNumber(questions.length)}</span>
  `;
  playTone("success");
  saveState();
}

function refreshQuiz() {
  resetState();
  els.resultPanel.hidden = true;
  saveState();
  renderQuestion();
}

els.optionsGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-option]");
  if (!button) return;
  selectOption(Number(button.dataset.option));
});

els.previousQuestion.addEventListener("click", () => {
  state.current = Math.max(0, state.current - 1);
  renderQuestion();
});

els.nextQuestion.addEventListener("click", () => {
  const lastIndex = orderedQuestions().length - 1;
  state.current = Math.min(lastIndex, state.current + 1);
  renderQuestion();
});

els.submitQuiz.addEventListener("click", submitQuiz);
els.refreshQuiz.addEventListener("click", refreshQuiz);

els.openQuestionMap.addEventListener("click", () => {
  renderQuestionMap();
  els.questionModal.showModal();
});

els.closeQuestionMap.addEventListener("click", () => els.questionModal.close());

els.questionNumberGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-question]");
  if (!button) return;
  state.current = Number(button.dataset.question);
  els.questionModal.close();
  renderQuestion();
});

els.soundToggle.addEventListener("click", () => {
  state.sound = !state.sound;
  renderSoundToggle();
  saveState();
});

loadState();
renderSoundToggle();
renderQuestion();
warmFeedbackSounds();
if (state.submitted) submitQuiz();
