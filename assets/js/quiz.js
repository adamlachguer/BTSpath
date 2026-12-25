// Reusable multiple-choice quiz component.
// Usage: renderQuiz(containerElement, quizData, quizId, options)
// quizData format: see data/quizzes/demo-btspath.json
// A question may carry `src` (its quiz id) and `srcTitle` when it comes from another quiz
// (mixed exam, mistakes review). options: { timeLimit (seconds), backHref, backLabel, reviewHref, mistakeId }
// quizId = null: the best score is not saved (mixed modes).

import { icon } from "./icons.js";
import { getQuizBest, setQuizBest, setMistake } from "./store.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LETTERS = ["A", "B", "C", "D", "E", "F"];

// Shuffles the choices of every question (keeps track of the right answer),
// so the correct answer is not always at the same letter.
function shuffleChoices(questions) {
  return questions.map((q) => {
    const order = q.choices.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return { ...q, choices: order.map((i) => q.choices[i]), answer: order.indexOf(q.answer) };
  });
}

export function renderQuiz(root, original, quizId, options = {}) {
  const quiz = { ...original, questions: shuffleChoices(original.questions) };
  let index = 0;
  let answers = []; // index chosen for each question
  let endAt = 0, timer = null;

  const clock = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

  function startTimer() {
    clearInterval(timer);
    if (!options.timeLimit) return;
    endAt = Date.now() + options.timeLimit * 1000;
    timer = setInterval(() => {
      if (!root.isConnected) return clearInterval(timer);
      const left = endAt - Date.now();
      const el = root.querySelector("[data-timer]");
      if (el) { el.textContent = clock(left); el.classList.toggle("low", left < 60000); }
      if (left <= 0) { index = quiz.questions.length; result(true); }
    }, 1000);
  }

  function question() {
    const q = quiz.questions[index];
    const chosen = answers[index];
    const done = chosen !== undefined;
    const pct = Math.round((index / quiz.questions.length) * 100);

    root.innerHTML = `
      <div class="quiz-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${quiz.questions.length}" aria-valuenow="${index}">
        <span style="width:${pct}%"></span>
      </div>
      <p class="quiz-count">Question ${index + 1} / ${quiz.questions.length}
        ${options.timeLimit ? `<span class="quiz-timer" data-timer aria-label="Time left">${clock(endAt - Date.now())}</span>` : ""}</p>
      ${q.srcTitle ? `<p class="quiz-src" lang="fr">${esc(q.srcTitle)}</p>` : ""}
      <h2 class="quiz-question" lang="fr">${esc(q.question)}</h2>
      <div class="choices" role="group" aria-label="Answers" lang="fr">
        ${q.choices.map((c, i) => {
          let state = "";
          if (done && i === q.answer) state = "is-correct";
          else if (done && i === chosen) state = "is-wrong";
          return `<button class="choice ${state}" data-choice="${i}" ${done ? "disabled" : ""}>
            <span class="choice-key">${LETTERS[i]}</span><span>${esc(c)}</span>
            ${state === "is-correct" ? icon("check", 18) : state === "is-wrong" ? icon("x", 18) : ""}
          </button>`;
        }).join("")}
      </div>
      <div class="quiz-feedback" aria-live="polite">
        ${done ? `
          <div class="feedback ${chosen === q.answer ? "good" : "bad"}">
            <strong>${chosen === q.answer ? "Right answer!" : "Not quite."}</strong>
            ${q.explanation ? `<p lang="fr">${esc(q.explanation)}</p>` : ""}
          </div>
          <button class="btn btn-primary" data-next>
            ${index + 1 < quiz.questions.length ? "Next question" : "See my score"} ${icon("arrow", 18)}
          </button>` : `<p class="hint">Tip: you can answer with the keys A, B, C, D.</p>`}
      </div>`;
    if (done) root.querySelector("[data-next]").focus({ preventScroll: true });
  }

  function result(timeUp = false) {
    clearInterval(timer);
    const score = answers.filter((a, i) => a === quiz.questions[i].answer).length;
    const total = quiz.questions.length;
    const pct = Math.round((score / total) * 100);
    const previousBest = quizId ? getQuizBest(quizId) : null;
    if (quizId) setQuizBest(quizId, pct);
    const message = pct === 100 ? "Perfect, everything is right!" : pct >= 70 ? "Very good, keep going." : pct >= 40 ? "Not bad. Read the chapter again and retry." : "Go back to the chapter, then try again.";
    const r = 52, c = 2 * Math.PI * r;

    root.innerHTML = `
      <div class="quiz-result">
        <svg class="ring big" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="${r}" class="ring-track"/>
          <circle cx="60" cy="60" r="${r}" class="ring-value" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}"/>
        </svg>
        <div class="ring-label"><strong>${score}/${total}</strong><span>${pct}%</span></div>
        ${timeUp ? `<p class="muted"><strong>Time is up.</strong> Questions without an answer count as wrong.</p>` : ""}
        <h2>${message}</h2>
        ${previousBest !== null ? `<p class="muted">Previous best score: ${previousBest}%</p>` : ""}
        <div class="row-actions center">
          <button class="btn btn-primary" data-retry>${icon("retry", 18)} Try again</button>
          ${score < total && options.reviewHref ? `<a class="btn btn-ghost" href="${options.reviewHref}">Review my mistakes</a>` : ""}
          <a class="btn btn-ghost" href="${options.backHref || "#/quizzes"}">${esc(options.backLabel || "All quizzes")}</a>
        </div>
      </div>
      <h3 class="review-title">Answers</h3>
      <ol class="review">
        ${quiz.questions.map((q, i) => `
          <li class="${answers[i] === q.answer ? "good" : "bad"}">
            <span class="review-icon">${icon(answers[i] === q.answer ? "check" : "x", 16)}</span>
            <div><p lang="fr">${esc(q.question)}</p>
            ${q.srcTitle ? `<p class="quiz-src" lang="fr">${esc(q.srcTitle)}</p>` : ""}
            ${answers[i] === undefined ? `<p class="muted">No answer.</p>` : ""}
            <p class="muted">Right answer: <span lang="fr">${esc(q.choices[q.answer])}</span></p></div>
          </li>`).join("")}
      </ol>`;
    root.querySelector("[data-retry]").focus({ preventScroll: true });
  }

  function choose(i) {
    if (answers[index] !== undefined || !(i in quiz.questions[index].choices)) return;
    answers[index] = i;
    const q = quiz.questions[index];
    const src = q.src ?? options.mistakeId ?? quizId;
    if (src) setMistake(src, q.question, i !== q.answer);
    question();
  }

  root.onclick = (e) => {
    const choice = e.target.closest("[data-choice]");
    if (choice) return choose(Number(choice.dataset.choice));
    if (e.target.closest("[data-next]")) {
      index += 1;
      return index < quiz.questions.length ? question() : result();
    }
    if (e.target.closest("[data-retry]")) {
      index = 0;
      answers = [];
      quiz.questions = shuffleChoices(original.questions);
      startTimer();
      question();
    }
  };

  // keyboard: A/B/C/D or 1-4 to answer
  const onKey = (e) => {
    if (!root.isConnected) return document.removeEventListener("keydown", onKey);
    if (e.ctrlKey || e.metaKey || e.altKey || /input|textarea|select/i.test(e.target.tagName)) return;
    const k = e.key.toUpperCase();
    const i = LETTERS.indexOf(k) >= 0 ? LETTERS.indexOf(k) : /^[1-6]$/.test(k) ? Number(k) - 1 : -1;
    if (i >= 0 && index < quiz.questions.length) choose(i);
  };
  document.addEventListener("keydown", onKey);

  startTimer();
  question();
}
