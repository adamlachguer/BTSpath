// BTSPath — main application: loads the data, routes between pages, renders views.
// Pages (hash routes): #/  #/subject/LINUX  #/quizzes  #/quiz/<id>  #/exam/LINUX/S3  #/review/LINUX  #/examens/LINUX (national exams)  #/plan  #/request  #/about

import { icon, LOGO, SUBJECT_ICON } from "./icons.js";
import * as store from "./store.js";
import { renderQuiz } from "./quiz.js";
import { renderLab } from "./terminal.js";
import { REQUEST_FORM_URL, REQUEST_EMAIL } from "./config.js";
import { viewSubnet, mountSubnet, handleSubnetEvent } from "./subnet.js";

const app = document.getElementById("app");
let manifest, quizIndex, labIndex, examIndex;

// ---------- helpers ----------

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function getJSON(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function formatSize(bytes) {
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1).replace(".", ",") + " Mo";
  return Math.max(1, Math.round(bytes / 1024)) + " Ko";
}

function semesterLabel(sem) {
  const m = sem.match(/^S(\d)(?:-S(\d))?$/);
  if (!m) return sem;
  return m[2] ? `Semestres ${m[1]} – ${m[2]}` : `Semestre ${m[1]}`;
}

const subjectById = (id) => manifest.subjects.find((s) => s.id === id);
const resourcesOf = (id) => manifest.resources.filter((r) => r.subject === id);
// Some chapters have two quizzes: index entries then carry "level": "normal" or "avance".
const LEVELS = { normal: "Niveau normal", avance: "Niveau avancé" };
// First quiz of each level for a chapter.
const quizzesForChapter = (resId) => {
  const list = quizIndex.quizzes.filter((q) => q.chapterId === resId);
  return list.filter((q, i) => list.findIndex((x) => x.level === q.level) === i);
};
const labForChapter = (resId) => labIndex.labs.find((l) => l.chapterId === resId);

function stats(list) {
  const total = list.length;
  const revised = list.filter((r) => store.getStatus(r.id) === "revised").length;
  const learning = list.filter((r) => store.getStatus(r.id) === "learning").length;
  return { total, revised, learning, todo: total - revised - learning, pct: total ? Math.round((revised / total) * 100) : 0 };
}

function progressBar(s, label) {
  const r = s.total ? (s.revised / s.total) * 100 : 0;
  const l = s.total ? (s.learning / s.total) * 100 : 0;
  return `<div class="bar" role="img" aria-label="${esc(label)} : ${s.revised} révisé(s), ${s.learning} en cours sur ${s.total}">
    <span class="bar-revised" style="width:${r}%"></span><span class="bar-learning" style="width:${l}%"></span>
  </div>`;
}

function ring(pct, size = 132) {
  const r = 52, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="${r}" class="ring-track"/>
    <circle cx="60" cy="60" r="${r}" class="ring-value" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}"/>
  </svg>`;
}

function emptyState(iconName, title, text, action = "") {
  return `<div class="empty">
    <div class="empty-icon">${icon(iconName, 28)}</div>
    <h3>${title}</h3><p>${text}</p>${action}
  </div>`;
}

function resourceActions(r) {
  const canPreview = r.type === "pdf";
  const quizzes = quizzesForChapter(r.id);
  const lab = labForChapter(r.id);
  return `
    ${canPreview
      ? `<a class="btn btn-primary btn-sm" href="${r.path}" target="_blank" rel="noopener" data-open="${r.id}">${icon("external", 16)} Ouvrir</a>`
      : ""}
    <a class="btn ${canPreview ? "btn-ghost" : "btn-primary"} btn-sm" href="${r.path}" download="${esc(r.filename)}" data-open="${r.id}" aria-label="Télécharger ${esc(r.filename)}">${icon("download", 16)}${canPreview ? "" : " Télécharger"}</a>
    ${quizzes.map((q) => `<a class="btn btn-accent btn-sm" href="#/quiz/${q.id}">${icon("quiz", 16)} Quiz${q.level ? ` ${q.level === "avance" ? "avancé" : "normal"}` : ""}</a>`).join("")}
    ${lab ? `<a class="btn btn-term btn-sm" href="#/lab/${lab.id}">${icon("terminal", 16)} Terminal</a>` : ""}`;
}

// ---------- layout chrome ----------

const NAV = [
  { href: "#/", label: "Accueil", icon: "home", match: (p) => p === "" },
  { href: "#/subject/NETWORK", label: "Network", icon: "network", match: (p) => p === "subject/NETWORK" },
  { href: "#/subject/LINUX", label: "Linux", icon: "terminal", match: (p) => p === "subject/LINUX" },
  { href: "#/subject/SEP", label: "SEP", icon: "monitor", match: (p) => p === "subject/SEP" },
  { href: "#/examens", label: "Exams", icon: "file", match: (p) => p.startsWith("examens") },
  { href: "#/quizzes", label: "Quiz", icon: "quiz", match: (p) => /^(quiz|quizzes|lab|exam|review)(\/|$)/.test(p) },
];

function renderChrome(path) {
  const links = NAV.map((n) => {
    const active = n.match(path) ? ' aria-current="page"' : "";
    return { desktop: `<a href="${n.href}"${active}>${n.label}</a>`, mobile: `<a href="${n.href}"${active}>${icon(n.icon, 22)}<span>${n.label}</span></a>` };
  });
  const cur = (p) => (path === p ? ' aria-current="page"' : "");
  document.getElementById("nav").innerHTML = links.map((l) => l.desktop).join("") +
    `<a href="#/plan"${cur("plan")}>Planning</a><a href="#/tools"${cur("tools")}>Outils</a><a href="#/about"${cur("about")}>À propos</a>`;
  document.getElementById("tabbar").innerHTML = links.map((l) => l.mobile).join("");
}

function applyTheme() {
  const saved = store.getTheme();
  if (saved) document.documentElement.dataset.theme = saved;
  else delete document.documentElement.dataset.theme;
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  const btn = document.getElementById("theme-toggle");
  btn.innerHTML = icon(dark ? "sun" : "moon", 20);
  btn.setAttribute("aria-label", dark ? "Passer au thème clair" : "Passer au thème sombre");
  return dark;
}

// ---------- views ----------

function viewHome() {
  const all = stats(manifest.resources);
  const last = store.getLast();
  const lastRes = last && manifest.resources.find((r) => r.id === last.id);
  const realQuizzes = quizIndex.quizzes.filter((q) => !q.demo).length;

  const subjectCards = manifest.subjects.map((s) => {
    const list = resourcesOf(s.id);
    const st = stats(list);
    return `<a class="subject-card" href="#/subject/${s.id}" data-subject="${s.id}">
      <div class="subject-top">
        <span class="subject-icon">${icon(SUBJECT_ICON[s.id], 24)}</span>
        <span class="subject-go">${icon("arrow", 20)}</span>
      </div>
      <h3>${esc(s.name)}</h3>
      <p class="muted">${esc(s.full)}</p>
      ${list.length ? `
        <p class="subject-meta"><strong>${list.length}</strong> ressources · ${s.semesters.length} ${s.semesters.length > 1 ? "dossiers de semestre" : "dossier de semestre"}</p>
        ${progressBar(st, s.name)}
        <p class="subject-progress"><span>${st.revised} révisé${st.revised > 1 ? "s" : ""}</span><span>${st.learning} en cours</span></p>`
      : `<p class="subject-meta">Aucune ressource pour l'instant.</p>`}
    </a>`;
  }).join("");

  return `
  <section class="hero">
    <div class="container hero-inner">
      <div class="hero-text">
        <p class="eyebrow">Plateforme indépendante · Étudiants BTS au Maroc</p>
        <h1>Ton parcours vers la réussite <span class="nowrap">en BTS<span class="dot">.</span></span></h1>
        <p class="hero-sub">Your path to BTS success. Retrouve tes cours, suis tes révisions chapitre par chapitre et entraîne-toi avec des quiz.</p>
        <div class="hero-actions">
          ${lastRes
            ? `<a class="btn btn-accent btn-lg" href="#/subject/${lastRes.subject}">${icon("book", 20)} Continuer : ${esc(subjectById(lastRes.subject).name)}</a>`
            : `<a class="btn btn-accent btn-lg" href="#subjects" data-scroll="subjects">${icon("book", 20)} Choisir une matière</a>`}
          <button class="btn btn-on-dark btn-lg" data-search>${icon("search", 20)} Rechercher</button>
        </div>
        <dl class="hero-stats">
          <div><dt>Ressources</dt><dd>${manifest.resources.length}</dd></div>
          <div><dt>Matières</dt><dd>${manifest.subjects.length}</dd></div>
          <div><dt>Quiz de chapitre</dt><dd>${realQuizzes}</dd></div>
        </dl>
      </div>
      <div class="hero-card" aria-label="Ta progression">
        ${streakBadge()}
        <div class="ring-wrap">${ring(all.pct)}<div class="ring-label"><strong>${all.pct}%</strong><span>révisé</span></div></div>
        <ul class="legend">
          <li><span class="sw sw-revised"></span>Révisés <strong>${all.revised}</strong></li>
          <li><span class="sw sw-learning"></span>En cours <strong>${all.learning}</strong></li>
          <li><span class="sw sw-todo"></span>Pas commencés <strong>${all.todo}</strong></li>
        </ul>
        <p class="hero-card-note">${all.revised + all.learning === 0
          ? "Marque tes chapitres « En cours » ou « Révisé » pour suivre ta progression."
          : "Progression enregistrée sur cet appareil."}</p>
        <a class="hero-card-link" href="#/progress">Ma progression · sauvegarder ${icon("arrow", 14)}</a>
      </div>
    </div>
  </section>

  ${planBand()}

  <section class="container section" id="subjects">
    <div class="section-head">
      <h2>Tes matières</h2>
      <p class="muted">Ressources classées par semestre et par chapitre.</p>
    </div>
    <div class="subject-grid">${subjectCards}</div>
  </section>

  <section class="container section">
    <div class="tiles">
      <div class="tile">
        <span class="tile-icon">${icon("clock", 22)}</span>
        <h3>Reprendre</h3>
        ${lastRes
          ? `<p class="tile-strong">${esc(lastRes.label)}</p>
             <p class="muted">${esc(subjectById(lastRes.subject).name)} · ${semesterLabel(lastRes.semester)}</p>
             <div class="row-actions">${resourceActions(lastRes)}</div>`
          : `<p class="muted">Les ressources que tu ouvres apparaîtront ici pour y revenir en un clic.</p>`}
      </div>
      <a class="tile tile-link" href="#/quizzes">
        <span class="tile-icon">${icon("quiz", 22)}</span>
        <h3>Quiz</h3>
        <p class="muted">${realQuizzes
          ? `${realQuizzes} quiz de chapitre disponible${realQuizzes > 1 ? "s" : ""}.`
          : "Les quiz de chapitre arrivent progressivement. Une démo est disponible pour découvrir le format."}</p>
        <span class="tile-cta">Voir les quiz ${icon("arrow", 16)}</span>
      </a>
      <a class="tile tile-link" href="#/tools">
        <span class="tile-icon">${icon("calc", 22)}</span>
        <h3>Calculateur IPv4</h3>
        <p class="muted">Sous-réseaux, masques et VLSM calculés instantanément, avec le détail en binaire.</p>
        <span class="tile-cta">Ouvrir l'outil ${icon("arrow", 16)}</span>
      </a>
      <a class="tile tile-link" href="#/request">
        <span class="tile-icon">${icon("request", 22)}</span>
        <h3>Une ressource manque ?</h3>
        <p class="muted">Indique la matière et le chapitre qui ont besoin de nouvelles ressources.</p>
        <span class="tile-cta">Faire une demande ${icon("arrow", 16)}</span>
      </a>
    </div>
  </section>`;
}

// subject page keeps its filters while you stay on it
const filters = { subject: null, sem: "all", q: "", type: "all", status: "all" };

function viewSubject(id) {
  const s = subjectById(id);
  if (!s) return viewNotFound();
  if (filters.subject !== id) Object.assign(filters, { subject: id, sem: "all", q: "", type: "all", status: "all" });

  const list = resourcesOf(id);
  const types = [...new Set(list.map((r) => r.type))];

  return `
  <section class="subject-hero" data-subject="${id}">
    <div class="container">
      <a class="crumb" href="#/">${icon("back", 16)} Accueil</a>
      <div class="subject-head">
        <span class="subject-icon lg">${icon(SUBJECT_ICON[id], 30)}</span>
        <div>
          <h1>${esc(s.name)}</h1>
          <p class="muted">${esc(s.full)}</p>
        </div>
        <div class="subject-stats" id="subject-stats">${subjectStats(list, s)}</div>
      </div>
    </div>
  </section>

  <section class="container section-tight">
    ${id === "NETWORK" ? `<a class="callout" href="#/tools">${icon("calc", 20)}<span><strong>Calculateur IPv4 et VLSM</strong> — vérifie tes exercices d'adressage.</span>${icon("arrow", 18)}</a>` : ""}
    ${list.length ? `
    <div class="toolbar">
      <div class="tabs" role="tablist" aria-label="Semestre">
        ${["all", ...s.semesters].map((sem) => `<button role="tab" aria-selected="${filters.sem === sem}" data-sem="${sem}">${sem === "all" ? "Tout" : esc(sem)}</button>`).join("")}
      </div>
      <div class="filters">
        <label class="field search-field">${icon("search", 18)}
          <input type="search" id="lib-q" placeholder="Rechercher dans ${esc(s.name)}…" value="${esc(filters.q)}" aria-label="Rechercher">
        </label>
        ${types.length > 1 ? `<select id="lib-type" aria-label="Type de fichier">
          <option value="all">Tous les types</option>
          ${types.map((t) => `<option value="${t}" ${filters.type === t ? "selected" : ""}>${t.toUpperCase()}</option>`).join("")}
        </select>` : ""}
        <select id="lib-status" aria-label="Statut">
          <option value="all">Tous les statuts</option>
          ${store.STATUSES.map((st) => `<option value="${st.id}" ${filters.status === st.id ? "selected" : ""}>${st.label}</option>`).join("")}
        </select>
      </div>
    </div>
    <div id="library"></div>` : emptyState("inbox", "Aucune ressource pour l'instant",
      `Les cours de ${esc(s.name)} n'ont pas encore été ajoutés.`,
      `<a class="btn btn-primary" href="#/request">Demander une ressource</a>`)}
  </section>`;
}

function subjectStats(list, s) {
  const st = stats(list);
  return `<div class="stat"><strong>${list.length}</strong><span>ressources</span></div>
    <div class="stat"><strong>${st.revised}<small>/${st.total}</small></strong><span>révisés</span></div>
    <div class="stat-bar">${progressBar(st, s.name)}<span class="muted">${st.pct}% révisé · ${st.learning} en cours</span></div>`;
}

function renderLibrary() {
  const box = document.getElementById("library");
  if (!box) return;
  const q = norm(filters.q.trim());
  const items = resourcesOf(filters.subject).filter((r) =>
    (filters.sem === "all" || r.semester === filters.sem) &&
    (filters.type === "all" || r.type === filters.type) &&
    (filters.status === "all" || store.getStatus(r.id) === filters.status) &&
    (!q || norm(r.label + " " + r.filename).includes(q)));

  if (!items.length) {
    box.innerHTML = emptyState("search", "Aucun résultat", "Aucune ressource ne correspond à ces filtres.",
      `<button class="btn btn-ghost" data-reset>Réinitialiser les filtres</button>`);
    return;
  }

  const groups = {};
  items.forEach((r) => (groups[r.semester] ||= []).push(r));
  box.innerHTML = Object.entries(groups).map(([sem, rs]) => `
    <div class="sem-group">
      <h2 class="sem-title">${semesterLabel(sem)} <span class="count">${rs.length}</span></h2>
      <ul class="res-list">${rs.map(resourceRow).join("")}</ul>
    </div>`).join("");
}

function resourceRow(r) {
  const status = store.getStatus(r.id);
  const badge = r.chapterNumber ?? icon(r.type === "pdf" ? "file" : "slides", 18);
  return `<li class="res status-${status}" data-id="${r.id}">
    <span class="res-num">${badge}</span>
    <div class="res-main">
      <h3>${esc(r.label)}</h3>
      <p class="res-file" title="${esc(r.filename)}">${esc(r.filename)}</p>
      <div class="chips">
        <span class="chip chip-${r.type}">${r.type.toUpperCase()}</span>
        <span class="chip">${formatSize(r.sizeBytes)}</span>
        ${r.type !== "pdf" ? `<span class="chip">Téléchargement</span>` : ""}
        ${r.duplicateOf ? `<span class="chip" title="Même fichier que dans un autre semestre">Identique à un autre semestre</span>` : ""}
      </div>
    </div>
    <div class="seg" role="group" aria-label="Statut de ${esc(r.label)}">
      ${store.STATUSES.map((st) => `<button data-status="${st.id}" aria-pressed="${status === st.id}">${st.id === "revised" ? icon("check", 14) : ""}${st.label}</button>`).join("")}
    </div>
    <div class="res-actions">${resourceActions(r)}</div>
  </li>`;
}

const subjectOf = (e) => manifest.resources.find((r) => r.id === e.chapterId)?.subject;
const subjectQuizzes = (subjectId) => quizIndex.quizzes.filter((q) => !q.demo && subjectOf(q) === subjectId);

// Mistakes are saved under the first quiz id that uses a file (some files have two index entries).
const mistakeId = (file) => quizIndex.quizzes.find((q) => q.file === file).id;

// Loads the questions of several quizzes. Each question keeps its quiz id (src) and title.
// Two index entries can share one file: its questions are taken once.
async function loadQuestions(entries) {
  const seen = new Set();
  const unique = entries.filter((e) => !seen.has(e.file) && seen.add(e.file));
  const files = await Promise.all(unique.map((e) => getJSON(`data/quizzes/${e.file}`)));
  return files.flatMap((f, i) => f.questions.map((q) => ({ ...q, src: mistakeId(unique[i].file), srcTitle: unique[i].title })));
}

// ---------- quiz page: one row per chapter, search + filters ----------

// The page keeps its filters while you move between subjects and quizzes.
const quizFilters = { subject: "", q: "", show: "all" };
const GOOD_SCORE = 80;
const QUIZ_SHOW = {
  all: "Tout afficher",
  todo: "Pas encore faits",
  improve: `À améliorer (moins de ${GOOD_SCORE} %)`,
  good: `Réussis (${GOOD_SCORE} % et plus)`,
  lab: "Avec terminal guidé",
};

// Rows: the levels of a chapter's quiz and its guided terminal are grouped together.
let quizRowsCache = null;
function quizRows() {
  if (quizRowsCache) return quizRowsCache;
  const rows = new Map();
  const add = (e, kind) => {
    const pos = manifest.resources.findIndex((r) => r.id === e.chapterId);
    if (pos < 0 || e.demo) return;
    const same = [...rows.values()].filter((x) => x.r.id === e.chapterId);
    let row = kind === "labs" ? same[0] : same.find((x) => x.title === e.title);
    if (!row) {
      const r = manifest.resources[pos];
      // a second quiz on the same file (e.g. "Synthèse") is not the chapter itself: no number
      const num = same.length ? null : r.chapterNumber ?? (Number(r.id.match(/-ch(?:ap|p)?-?(\d+)/)?.[1]) || null);
      row = { title: e.title, r, pos, num, extra: same.length > 0, quizzes: [], labs: [] };
      rows.set(`${e.chapterId}|${e.title}`, row);
    }
    row[kind].push(e);
  };
  quizIndex.quizzes.forEach((q) => add(q, "quizzes"));
  labIndex.labs.forEach((l) => add(l, "labs"));
  quizRowsCache = [...rows.values()].sort((a, b) =>
    manifest.subjects.findIndex((s) => s.id === a.r.subject) - manifest.subjects.findIndex((s) => s.id === b.r.subject) ||
    a.r.semester.localeCompare(b.r.semester) || (a.num ?? 99) - (b.num ?? 99) || a.pos - b.pos);
  quizRowsCache.forEach((row) => {
    row.hay = norm([row.title, row.r.label, row.r.subject, subjectById(row.r.subject).name, row.r.semester, semesterLabel(row.r.semester),
      row.num ? `chapitre ${row.num} ch${row.num} chap${row.num}` : "",
      ...row.quizzes.map((q) => (q.level ? LEVELS[q.level] : "")), ...row.labs.map((l) => `terminal ${l.title}`)].join(" "));
  });
  return quizRowsCache;
}

// Text of every question (file -> list), loaded once, at the first search.
let questionTexts = null, questionTextsLoading = null;
function loadQuestionTexts() {
  return questionTextsLoading ||= (async () => {
    const files = [...new Set(quizIndex.quizzes.filter((q) => !q.demo).map((q) => q.file))];
    const texts = {};
    await Promise.all(files.map(async (f) => {
      try {
        const quiz = await getJSON(`data/quizzes/${f}`);
        // wrong choices are left out: they would match unrelated chapters
        texts[f] = quiz.questions.map((q) => norm(`${q.question} ${q.choices[q.answer]} ${q.explanation || ""}`));
      } catch { /* offline and never opened: search by title still works */ }
    }));
    questionTexts = texts;
  })();
}

// Every word must be there. Numbers must match exactly ("chapitre 1" is not "chapitre 10").
const hasWords = (text, words) => words.every((w) =>
  /^\d+$/.test(w) ? new RegExp(`(^|[^0-9])${w}([^0-9]|$)`).test(text) : text.includes(w));

const rowScores = (row) => row.quizzes.map((q) => store.getQuizBest(q.id));
const isRowDone = (row) => row.quizzes.length > 0 && rowScores(row).every((b) => b !== null);

function passesShow(row) {
  const scores = rowScores(row);
  if (quizFilters.show === "todo") return scores.some((b) => b === null);
  if (quizFilters.show === "improve") return scores.some((b) => b !== null && b < GOOD_SCORE);
  if (quizFilters.show === "good") return scores.some((b) => b !== null && b >= GOOD_SCORE);
  if (quizFilters.show === "lab") return row.labs.length > 0;
  return true;
}

// Rows that pass the filters, whatever the subject. hits = questions that contain the searched words.
function searchQuizRows() {
  const q = norm(quizFilters.q.trim());
  const words = q.split(/\s+/).filter(Boolean);
  return quizRows().filter(passesShow).map((row) => {
    const files = [...new Set(row.quizzes.map((x) => x.file))];
    const hits = q.length >= 3 && questionTexts
      ? files.reduce((n, f) => n + (questionTexts[f] || []).filter((t) => hasWords(t, words)).length, 0) : 0;
    return { row, hits, byTitle: hasWords(row.hay, words) };
  }).filter((m) => m.byTitle || m.hits);
}

function quizButton(q) {
  const best = store.getQuizBest(q.id);
  const label = q.level === "avance" ? "Avancé" : q.level === "normal" ? "Normal" : "Quiz";
  const state = best === null ? "" : best >= GOOD_SCORE ? " is-good" : " is-low";
  return `<a class="qbtn${state}" href="#/quiz/${q.id}" aria-label="${esc(q.title)} — ${label === "Quiz" ? "quiz" : `quiz ${label.toLowerCase()}`}${best !== null ? `, meilleur score ${best} %` : ", pas encore fait"}">
    ${icon("quiz", 16)} ${label}${best !== null ? ` <strong>${best}%</strong>` : ""}</a>`;
}

function labButton(l) {
  const p = store.getLab(l.id);
  return `<a class="qbtn qbtn-term" href="#/lab/${l.id}" aria-label="Terminal guidé : ${esc(l.title)}">
    ${icon("terminal", 16)} Terminal${p?.done ? ` ${icon("check", 14)}` : p?.index ? ` <strong>étape ${p.index + 1}</strong>` : ""}</a>`;
}

function quizRow({ row, hits }, showPlace) {
  const label = row.r.label.replace(/^Chapitre \d+(\s·\s)?/, "");
  const sub = [
    showPlace ? `${subjectById(row.r.subject).name} · ${semesterLabel(row.r.semester)}` : "",
    !row.extra && label && norm(label) !== norm(row.title) ? label : "",
  ].filter(Boolean).join(" · ");
  return `<li class="qrow${isRowDone(row) ? " is-done" : ""}" data-subject="${row.r.subject}">
    <span class="res-num"${row.num ? ` title="Chapitre ${row.num}"` : ""}>${row.num ?? icon("book", 18)}</span>
    <div class="qrow-main">
      <h3>${esc(row.title)}</h3>
      ${sub ? `<p class="muted">${esc(sub)}</p>` : ""}
      ${hits ? `<p class="qrow-hits">${hits} question${hits > 1 ? "s" : ""} sur « ${esc(quizFilters.q.trim())} »</p>` : ""}
    </div>
    <div class="qrow-actions">${row.quizzes.map(quizButton).join("")}${row.labs.map(labButton).join("")}</div>
  </li>`;
}

const rowList = (list, showPlace) => `<ul class="qrows">${list.map((m) => quizRow(m, showPlace)).join("")}</ul>`;

function renderQuizList() {
  const box = document.getElementById("quiz-results");
  if (!box) return;
  const f = quizFilters;
  const searching = f.q.trim() !== "";
  const all = searchQuizRows();
  const list = all.filter((m) => !f.subject || m.row.r.subject === f.subject);

  // tab counts follow the search, so you see which subject has results
  document.querySelectorAll("[data-qcount]").forEach((el) => {
    el.textContent = all.filter((m) => !el.dataset.qcount || m.row.r.subject === el.dataset.qcount).length;
  });
  const active = searching || f.show !== "all";
  const loading = f.q.trim().length >= 3 && !questionTexts;
  document.getElementById("quiz-status").innerHTML = active
    ? `${list.length} chapitre${list.length > 1 ? "s" : ""} trouvé${list.length > 1 ? "s" : ""}${loading ? " · recherche dans les questions…" : ""}
       <button type="button" class="link-btn" data-qreset>Tout effacer</button>` : "";

  if (!list.length) {
    box.innerHTML = loading ? "" : emptyState("search", "Aucun résultat",
      all.length ? "Rien dans cette matière, mais il y a des résultats ailleurs." : "Essaie un autre mot ou enlève les filtres.",
      all.length ? `<a class="btn btn-primary" href="#/quizzes">Voir toutes les matières (${all.length})</a>`
        : `<button type="button" class="btn btn-ghost" data-qreset>Tout effacer</button>`);
    return;
  }

  if (searching) {
    const titles = list.filter((m) => m.byTitle), inside = list.filter((m) => !m.byTitle).sort((a, b) => b.hits - a.hits);
    box.innerHTML = [["Chapitres", titles], ["Trouvé dans les questions", inside]].filter(([, l]) => l.length).map(([name, l]) =>
      `<div class="sem-group"><h2 class="sem-title">${name} <span class="count">${l.length}</span></h2>${rowList(l, true)}</div>`).join("");
    return;
  }

  const groups = new Map();
  list.forEach((m) => {
    const key = `${m.row.r.subject}/${m.row.r.semester}`;
    groups.set(key, [...(groups.get(key) || []), m]);
  });
  box.innerHTML = [...groups].map(([key, l]) => {
    const [subject, sem] = key.split("/");
    const done = l.filter((m) => isRowDone(m.row)).length;
    // all subjects at once: semesters start closed, so the page stays short
    return `<details class="qgroup" data-subject="${subject}"${f.subject || active ? " open" : ""}>
      <summary><span class="subject-icon sm">${icon(SUBJECT_ICON[subject], 16)}</span>
        <h2>${f.subject ? "" : `${esc(subjectById(subject).name)} · `}${semesterLabel(sem)}</h2>
        <span class="qgroup-done">${done}/${l.length} fait${done > 1 ? "s" : ""}</span></summary>
      ${rowList(l, false)}
      <a class="btn btn-ghost btn-sm" href="#/exam/${subject}/${esc(sem)}">${icon("clock", 16)} Examen blanc — ${semesterLabel(sem)}</a>
    </details>`;
  }).join("");
}

function updateQuizSearch() {
  renderQuizList();
  if (quizFilters.q.trim().length >= 3 && !questionTexts) loadQuestionTexts().then(renderQuizList);
}

// Guided chooser: subject -> semester -> chapter -> buttons to open the quiz.
const quizPick = { subject: "", sem: "", row: "" };

function pickerHTML() {
  const p = quizPick;
  const rows = quizRows();
  const ofSubject = rows.filter((x) => x.r.subject === p.subject);
  const sems = [...new Set(ofSubject.map((x) => x.r.semester))];
  const chapters = ofSubject.filter((x) => x.r.semester === p.sem);
  const row = p.row === "" ? null : rows[Number(p.row)];
  const step = (n, key, label, hint, options, enabled) => `<label class="pick-step${p[key] !== "" ? " is-done" : ""}">
      <span><b>${n}</b> ${label}</span>
      <select data-pick="${key}" ${enabled ? "" : "disabled"}>
        <option value="">${hint}</option>
        ${options.map(([v, text]) => `<option value="${v}" ${String(v) === p[key] ? "selected" : ""}>${esc(text)}</option>`).join("")}
      </select>
    </label>`;
  return `<h2>Trouver mon quiz</h2>
    <div class="pick-steps">
      ${step(1, "subject", "Matière", "Choisis la matière", manifest.subjects.map((s) => [s.id, s.name]), true)}
      ${step(2, "sem", "Semestre", "Choisis le semestre", sems.map((x) => [x, semesterLabel(x)]), p.subject)}
      ${step(3, "row", "Quiz", "Choisis le quiz", chapters.map((x) => [rows.indexOf(x), `${x.num ? `${x.num}. ` : ""}${x.title}`]), p.sem)}
    </div>
    <div class="pick-go" aria-live="polite">${row
      ? `<p><strong>${esc(row.title)}</strong> — clique pour commencer :</p><div class="qrow-actions">${row.quizzes.map(quizButton).join("")}${row.labs.map(labButton).join("")}</div>`
      : ""}</div>`;
}

function updatePicker(key, value) {
  const keys = ["subject", "sem", "row"];
  quizPick[key] = value;
  keys.slice(keys.indexOf(key) + 1).forEach((k) => { quizPick[k] = ""; }); // next steps start again
  const box = document.getElementById("quiz-picker");
  box.innerHTML = pickerHTML();
  box.querySelector(`[data-pick="${key}"]`).focus();
}

const shuffled = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// Number of different wrong questions saved for a subject.
function mistakeCount(subjectId) {
  const m = store.getMistakes();
  const keys = new Set();
  subjectQuizzes(subjectId).forEach((q) => (m[q.id] || []).forEach((text) => keys.add(`${q.file}|${text}`)));
  return keys.size;
}

function practiceLinks(subjects) {
  const one = subjects.length === 1;
  const errors = subjects.map((s) => ({ s, n: mistakeCount(s.id) })).filter((x) => one || x.n);
  return `<div class="practice">
      ${one ? `<a class="practice-link" href="#/exam/${subjects[0].id}">${icon("clock", 20)}<span><strong>Examen blanc</strong><small>Questions mélangées d'un semestre</small></span></a>` : ""}
      ${errors.map(({ s, n }) => `<a class="practice-link" href="#/review/${s.id}">${icon("retry", 20)}<span><strong>Revoir mes erreurs${one ? "" : ` — ${esc(s.name)}`}</strong><small>${n ? `${n} question${n > 1 ? "s" : ""} à refaire` : "Aucune erreur pour l'instant"}</small></span></a>`).join("")}
    </div>`;
}

function viewQuizzes(subjectId) {
  const s = subjectById(subjectId);
  const f = quizFilters;
  f.subject = s ? s.id : "";
  if (s && quizPick.subject !== s.id) Object.assign(quizPick, { subject: s.id, sem: "", row: "" });
  const demo = quizIndex.quizzes.filter((q) => q.demo);
  const tab = (id, name) => `<a class="tab" ${f.subject === id ? `aria-current="page"` : ""} href="#/quizzes${id ? `/${id}` : ""}">${esc(name)} <span class="count" data-qcount="${id}"></span></a>`;

  return `<section class="container section page quiz-page">
    <div class="section-head">
      <h1>Quiz</h1>
      <p class="muted">Choisis ton quiz étape par étape, ou cherche un mot. Ce ne sont pas des sujets officiels d'examen BTS.</p>
    </div>
    <div class="quiz-picker card" id="quiz-picker">${pickerHTML()}</div>
    <h2 class="block-title">Ou chercher dans tous les quiz</h2>
    <div class="quiz-tools" role="search">
      <label class="field search-field">${icon("search", 20)}
        <input type="search" id="quiz-q" placeholder="Ex. : RAID, chapitre 4, mdadm, VLAN…" value="${esc(f.q)}" aria-label="Rechercher un quiz" autocomplete="off">
      </label>
      <nav class="tabs" aria-label="Matière">${tab("", "Tout")}${manifest.subjects.map((x) => tab(x.id, x.name)).join("")}</nav>
      <div class="filters">
        <select id="quiz-show" aria-label="Afficher">
          ${Object.entries(QUIZ_SHOW).map(([id, label]) => `<option value="${id}" ${f.show === id ? "selected" : ""}>${label}</option>`).join("")}
        </select>
      </div>
    </div>
    ${practiceLinks(s ? [s] : manifest.subjects)}
    <p class="quiz-status" id="quiz-status" role="status"></p>
    <div id="quiz-results"></div>
    ${demo.length ? `<p class="muted quiz-demo">Nouveau ici ? ${demo.map((q) => `<a href="#/quiz/${q.id}">${esc(q.title)}</a>`).join(" · ")}</p>` : ""}
  </section>`;
}

async function viewLab(id) {
  const entry = labIndex.labs.find((l) => l.id === id);
  if (!entry) return (app.innerHTML = viewNotFound());
  const lab = await getJSON(`data/labs/${entry.file}`);
  const chapter = manifest.resources.find((r) => r.id === lab.chapterId);
  app.innerHTML = `<section class="container section page lab-page">
    <a class="crumb" href="#/subject/${chapter?.subject || ""}">${icon("back", 16)} ${chapter ? esc(subjectById(chapter.subject).name) : "Retour"}</a>
    <div class="quiz-head">
      <span class="badge-term">${icon("terminal", 14)} Terminal guidé${chapter ? ` · ${esc(chapter.label)}` : ""}</span>
      <h1>${esc(lab.title)}</h1>
      <p class="muted">Simulation : seules les commandes du chapitre sont reconnues. Pour tout tester, utilise une vraie machine Linux.</p>
    </div>
    <div id="lab"></div>
  </section>`;
  renderLab(document.getElementById("lab"), lab, id);
}

async function viewQuiz(id) {
  const entry = quizIndex.quizzes.find((q) => q.id === id);
  if (!entry) return viewNotFound();
  const quiz = await getJSON(`data/quizzes/${entry.file}`);
  app.innerHTML = `<section class="container section page narrow">
    <a class="crumb" href="#/quizzes${subjectOf(entry) ? `/${subjectOf(entry)}` : ""}">${icon("back", 16)} Tous les quiz</a>
    <div class="quiz-head">
      ${quiz.demo ? `<span class="badge-demo">Démonstration — pas un sujet officiel</span>` : ""}
      ${LEVELS[entry.level] ? `<span class="badge-demo">${LEVELS[entry.level]}</span>` : ""}
      <h1>${esc(quiz.title)}</h1>
      ${quiz.description ? `<p class="muted">${esc(quiz.description)}</p>` : ""}
    </div>
    <div class="quiz card" id="quiz"></div>
  </section>`;
  const s = subjectById(subjectOf(entry));
  renderQuiz(document.getElementById("quiz"), quiz, id, { mistakeId: mistakeId(entry.file), reviewHref: s && !entry.demo ? `#/review/${s.id}` : "" });
}

// Shows a quiz made of mixed questions (exam or review) on its own page.
function showMixedQuiz(s, title, description, questions, options) {
  app.innerHTML = `<section class="container section page narrow">
    <a class="crumb" href="#/quizzes/${s.id}">${icon("back", 16)} Quiz ${esc(s.name)}</a>
    <div class="quiz-head">
      <h1>${esc(title)}</h1>
      <p class="muted">${esc(description)}</p>
    </div>
    <div class="quiz card" id="quiz"></div>
  </section>`;
  renderQuiz(document.getElementById("quiz"), { title, questions }, null, { reviewHref: `#/review/${s.id}`, ...options });
}

function viewExam(subjectId, semester) {
  const s = subjectById(subjectId);
  const quizzes = s ? subjectQuizzes(s.id) : [];
  if (!quizzes.length) return viewNotFound();
  const sems = [...new Set(quizzes.map((q) => manifest.resources.find((r) => r.id === q.chapterId)?.semester).filter(Boolean))].sort();
  return `<section class="container section page narrow">
    <a class="crumb" href="#/quizzes/${s.id}">${icon("back", 16)} Quiz ${esc(s.name)}</a>
    <div class="quiz-head">
      <h1>Examen blanc — ${esc(s.name)}</h1>
      <p class="muted">Des questions tirées au hasard dans les quiz des chapitres d'un semestre. Ce n'est pas un sujet officiel d'examen BTS.</p>
    </div>
    <form class="form card" id="exam-form" data-subject="${s.id}">
      <div class="grid-2">
        <label>Semestre
          <select name="semester">
            ${sems.map((x) => `<option value="${esc(x)}" ${x === semester ? "selected" : ""}>${esc(semesterLabel(x))}</option>`).join("")}
          </select>
        </label>
        <label>Nombre de questions
          <select name="count">
            ${[10, 20, 30, 40].map((n) => `<option value="${n}" ${n === 20 ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </label>
      </div>
      <label class="check"><input type="checkbox" name="timer" checked> Chronomètre : 1 minute par question</label>
      <button class="btn btn-primary" type="submit">Commencer l'examen ${icon("arrow", 18)}</button>
      <p class="form-status" id="exam-status" role="status"></p>
    </form>
  </section>`;
}

async function startExam(form) {
  const s = subjectById(form.dataset.subject);
  const fd = new FormData(form);
  const sem = fd.get("semester");
  const entries = subjectQuizzes(s.id).filter((q) => manifest.resources.find((r) => r.id === q.chapterId)?.semester === sem);
  const questions = shuffled(await loadQuestions(entries)).slice(0, Number(fd.get("count")));
  if (!questions.length) { document.getElementById("exam-status").textContent = "Aucune question pour ce choix."; return; }
  showMixedQuiz(s, `Examen blanc — ${s.name} · ${semesterLabel(sem)}`,
    `${questions.length} questions. Chaque question indique son chapitre.`,
    questions, { timeLimit: fd.get("timer") ? questions.length * 60 : 0, backHref: `#/exam/${s.id}/${sem}`, backLabel: "Nouvel examen" });
}

async function viewReview(subjectId) {
  const s = subjectById(subjectId);
  if (!s) return (app.innerHTML = viewNotFound());
  const m = store.getMistakes();
  const entries = subjectQuizzes(s.id).filter((q) => m[q.id]?.length);
  const wrong = new Set(entries.flatMap((q) => m[q.id].map((text) => `${q.file}|${text}`)));
  const fileOf = Object.fromEntries(quizIndex.quizzes.map((q) => [q.id, q.file]));
  const questions = (await loadQuestions(entries)).filter((q) => wrong.has(`${fileOf[q.src]}|${q.question}`));
  if (!questions.length) {
    app.innerHTML = `<section class="container section">${emptyState("check", "Aucune erreur à revoir",
      `Les questions que tu rates dans les quiz ${s.name} apparaîtront ici.`,
      `<a class="btn btn-primary" href="#/quizzes/${s.id}">Voir les quiz ${esc(s.name)}</a>`)}</section>`;
    return;
  }
  showMixedQuiz(s, `Revoir mes erreurs — ${s.name}`,
    `${questions.length} question${questions.length > 1 ? "s" : ""} ratée${questions.length > 1 ? "s" : ""}. Une bonne réponse retire la question de la liste.`,
    shuffled(questions), { backHref: `#/quizzes/${s.id}`, backLabel: `Quiz ${s.name}` });
}

// ---------- national exams (#/examens). Not the same as #/exam, which is the mock exam. ----------

// Newest year first. sort() changes the list it works on, so filter() first gives us a copy.
// b.year - a.year is positive when b is newer: then b goes before a.
const examsOf = (subjectId) => examIndex.exams.filter((x) => x.subject === subjectId).sort((a, b) => b.year - a.year);

function examFile(x, kind) {
  const file = x[kind];
  const isExam = kind === "enonce";
  const name = isExam ? "Exam" : "Solution";
  if (!file) return `<span class="exam-missing">${name}: not available</span>`;
  return `<a class="btn ${isExam ? "btn-primary" : "btn-solution"} btn-sm" href="${file.path}" target="_blank" rel="noopener"
    aria-label="${name} ${esc(subjectById(x.subject).name)} ${x.year} (PDF)">${icon(isExam ? "file" : "check", 16)} ${name}</a>`;
}

function examRow(x) {
  const done = store.isExamDone(x.id);
  return `<li class="exam-row${done ? " is-done" : ""}">
    <h2 class="exam-year">${x.year}</h2>
    <div class="exam-files">${examFile(x, "enonce")}${examFile(x, "corrige")}</div>
    <label class="exam-check"><input type="checkbox" data-exam-done="${x.id}"${done ? " checked" : ""}> Done<span class="sr-only"> (${x.year})</span></label>
  </li>`;
}

function viewExams(subjectId) {
  const s = subjectById(subjectId) || manifest.subjects[0];
  const list = examsOf(s.id);
  return `<section class="container section page narrow exams-page">
    <div class="section-head">
      <h1>National exams</h1>
      <p class="muted">Real BTS national exams from past years. Try the exam first, then open the solution to check your work.</p>
    </div>
    <nav class="tabs" aria-label="Subject">
      ${manifest.subjects.map((x) => `<a class="tab" ${x.id === s.id ? `aria-current="page"` : ""} href="#/examens/${x.id}">${esc(x.name)}</a>`).join("")}
    </nav>
    ${list.length ? `<ul class="exam-list">${list.map(examRow).join("")}</ul>` : emptyState("inbox", "No exams yet", "The exams of this subject are not available yet.")}
    <p class="muted exam-source">Source of the files: hhcours.com, national exam centre. The PDFs are in French.</p>
  </section>`;
}

function viewRequest() {
  const configured = REQUEST_FORM_URL || REQUEST_EMAIL;
  return `<section class="container section page narrow">
    <div class="section-head">
      <h1>Demander une ressource</h1>
      <p class="muted">Un chapitre manque ou n'a pas assez de supports ? Dis-le-nous.</p>
    </div>
    ${configured ? "" : `<div class="note warn">${icon("info", 18)}<p><strong>La collecte des demandes n'est pas encore activée.</strong> Ta demande n'est envoyée nulle part pour l'instant : tu peux la copier et la transmettre directement.</p></div>`}
    <form class="card form" id="request-form">
      <div class="grid-2">
        <label>Matière
          <select name="subject" required>
            ${manifest.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}
          </select>
        </label>
        <label>Semestre
          <select name="semester">${["S1", "S2", "S3", "S4"].map((s) => `<option>${s}</option>`).join("")}</select>
        </label>
      </div>
      <label>Chapitre
        <select name="chapter" id="req-chapter"></select>
      </label>
      <label>Type de besoin
        <select name="need">
          <option>Cours manquant</option><option>Exercices / TD</option><option>Examens des années précédentes</option><option>Corrections</option><option>Autre</option>
        </select>
      </label>
      <label>Précisions <span class="muted">(facultatif)</span>
        <textarea name="message" rows="4" maxlength="800" placeholder="Ex. : il manque le chapitre 19, ou des exercices sur le VLSM."></textarea>
      </label>
      <div class="row-actions">
        ${REQUEST_FORM_URL ? `<button class="btn btn-primary" type="submit">${icon("external", 18)} Continuer vers le formulaire</button>`
          : REQUEST_EMAIL ? `<button class="btn btn-primary" type="submit">${icon("request", 18)} Envoyer par e-mail</button>` : ""}
        <button class="btn ${configured ? "btn-ghost" : "btn-primary"}" type="button" data-copy>${icon("copy", 18)} Copier la demande</button>
      </div>
      <p class="form-status" id="req-status" aria-live="polite"></p>
    </form>
  </section>`;
}

function fillChapterSelect() {
  const form = document.getElementById("request-form");
  if (!form) return;
  const subject = form.subject.value, sem = form.semester.value;
  const chapters = resourcesOf(subject).filter((r) => r.semester.split("-").includes(sem) && !r.duplicateOf);
  form.chapter.innerHTML = chapters.map((r) => `<option>${esc(r.label)}</option>`).join("") +
    `<option value="Chapitre non listé">Chapitre non listé / autre</option>`;
}

function requestText(form) {
  const d = Object.fromEntries(new FormData(form));
  return { d, text: `Demande BTSPath\nMatière : ${d.subject}\nSemestre : ${d.semester}\nChapitre : ${d.chapter}\nBesoin : ${d.need}\n${d.message ? "Précisions : " + d.message : ""}`.trim() };
}

function viewAbout() {
  return `<section class="container section page narrow prose">
    <h1>À propos de BTSPath</h1>
    <p class="lead">BTSPath aide les étudiants BTS au Maroc à trouver leurs ressources, organiser leurs révisions et s'entraîner sur leurs matières.</p>
    <div class="about-grid">
      <div class="tile"><span class="tile-icon">${icon("book", 22)}</span><h3>Ressources</h3><p class="muted">Les supports de cours sont classés par matière, semestre et chapitre.</p></div>
      <div class="tile"><span class="tile-icon">${icon("check", 22)}</span><h3>Suivi</h3><p class="muted">Marque chaque chapitre « Pas commencé », « En cours » ou « Révisé ».</p></div>
      <div class="tile"><span class="tile-icon">${icon("quiz", 22)}</span><h3>Quiz</h3><p class="muted">Des quiz par chapitre, ajoutés progressivement.</p></div>
    </div>
    <h2>Ta progression</h2>
    <p>Ta progression et tes scores sont enregistrés uniquement dans ce navigateur, sur cet appareil (<em>localStorage</em>). Ils ne sont pas synchronisés entre tes appareils et ne sont visibles par personne d'autre. Si tu effaces les données du navigateur, ils disparaissent.</p>
    <h2>Indépendance</h2>
    <p>BTSPath est une plateforme indépendante. Elle n'est affiliée à aucun établissement, organisme ou administration. Les quiz ne sont pas des sujets officiels d'examen.</p>
    <p>Le contenu de la bibliothèque reflète uniquement les fichiers réellement disponibles : elle n'est pas forcément complète.</p>
    <p class="muted">Dernière mise à jour de la bibliothèque : ${esc(manifest.generated)}.</p>
  </section>`;
}

function viewProgress() {
  const all = stats(manifest.resources);
  const rows = manifest.subjects.map((s) => {
    const list = resourcesOf(s.id);
    const sems = s.semesters.map((sem) => {
      const st = stats(list.filter((r) => r.semester === sem));
      return `<li><span>${semesterLabel(sem)}</span>${progressBar(st, sem)}<span class="muted">${st.revised}/${st.total}</span></li>`;
    }).join("");
    const st = stats(list);
    return `<div class="card progress-card" data-subject="${s.id}">
      <div class="progress-head">
        <span class="subject-icon">${icon(SUBJECT_ICON[s.id], 22)}</span>
        <div><h3>${esc(s.name)}</h3><p class="muted">${st.revised} révisé${st.revised > 1 ? "s" : ""} · ${st.learning} en cours · ${st.todo} pas commencé${st.todo > 1 ? "s" : ""}</p></div>
        <strong class="progress-pct">${st.pct}%</strong>
      </div>
      <ul class="sem-bars">${sems}</ul>
    </div>`;
  }).join("");

  return `<section class="container section page">
    <div class="section-head">
      <h1>Ma progression</h1>
      <p class="muted">${all.revised} chapitre${all.revised > 1 ? "s" : ""} révisé${all.revised > 1 ? "s" : ""} sur ${all.total} (${all.pct}%). Enregistré dans ce navigateur, sur cet appareil.</p>
    </div>
    <div class="progress-grid">${rows}</div>

    <h2 class="block-title">Sauvegarder ou transférer</h2>
    <div class="tiles tiles-2">
      <div class="tile">
        <span class="tile-icon">${icon("download", 22)}</span>
        <h3>Exporter</h3>
        <p class="muted">Télécharge un petit fichier avec ta progression et tes scores. Garde-le ou envoie-le sur ton autre appareil.</p>
        <div class="row-actions"><button class="btn btn-primary" data-export>${icon("download", 18)} Télécharger ma sauvegarde</button></div>
      </div>
      <div class="tile">
        <span class="tile-icon">${icon("upload", 22)}</span>
        <h3>Importer</h3>
        <p class="muted">Charge un fichier de sauvegarde BTSPath. Il remplace la progression actuelle de cet appareil.</p>
        <div class="row-actions">
          <label class="btn btn-ghost">${icon("upload", 18)} Choisir un fichier<input type="file" accept=".json,application/json" id="import-file" hidden></label>
        </div>
      </div>
    </div>
    <p class="form-status" id="backup-status" aria-live="polite"></p>
    <div class="danger-zone">
      <p><strong>Tout recommencer</strong><br><span class="muted">Efface la progression et les scores de cet appareil.</span></p>
      <button class="btn btn-ghost btn-sm" data-reset-progress>Réinitialiser</button>
    </div>
  </section>`;
}

// ---------- streak and exam plan ----------

function streakBadge() {
  const { days, today } = store.getStreak();
  if (!days) return `<p class="streak is-off">🔥 Commence ta série : ouvre un cours ou marque un chapitre aujourd'hui.</p>`;
  return `<p class="streak">🔥 <strong>${days} jour${days > 1 ? "s" : ""} de suite</strong>${today ? "" : " · révise aujourd'hui pour continuer"}</p>`;
}

const parseDay = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
const daysUntil = (key) => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((parseDay(key) - t) / 86400000); };
const fmtDate = (d, long = false) => d.toLocaleDateString("fr-FR", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });

// Chapters of the plan that are not revised yet, spread evenly from today to the day before the exam.
function examPlan() {
  const exam = store.getExam();
  if (!exam) return null;
  const left = daysUntil(exam.date);
  const ids = new Set(exam.chapters);
  const todo = manifest.resources.filter((r) => ids.has(r.id) && store.getStatus(r.id) !== "revised");
  const days = [];
  for (let i = 0; i < left; i++) {
    const items = todo.slice(Math.floor((i * todo.length) / left), Math.floor(((i + 1) * todo.length) / left));
    if (items.length) { const d = new Date(); d.setDate(d.getDate() + i); days.push({ i, date: d, items }); }
  }
  return { exam, left, todo, days, perDay: left > 0 ? Math.ceil(todo.length / left) : todo.length };
}

function countdownText(p) {
  if (p.left < 0) return "La date de ton examen est passée. Choisis une nouvelle date.";
  if (p.left === 0) return "C'est le jour de l'examen. Bon courage !";
  const n = p.todo.length;
  return [
    `<strong>${p.left} jour${p.left > 1 ? "s" : ""} restant${p.left > 1 ? "s" : ""}</strong>`,
    `${n} chapitre${n > 1 ? "s" : ""} pas révisé${n > 1 ? "s" : ""}`,
    n ? `environ ${p.perDay} chapitre${p.perDay > 1 ? "s" : ""} par jour` : "tout est révisé 🎉",
  ].join(" · ");
}

function planBand() {
  const p = examPlan();
  return `<section class="container"><a class="plan-band" href="#/plan">
    <span class="tile-icon">${icon("clock", 22)}</span>
    <span>${p
      ? `<span class="plan-band-title">Examen le ${fmtDate(parseDay(p.exam.date))}</span><span class="plan-band-text">${countdownText(p)}</span>`
      : `<span class="plan-band-title">Prépare ton examen</span><span class="plan-band-text">Entre la date de ton examen et tes chapitres : BTSPath te fait un planning jour par jour.</span>`}</span>
    ${icon("arrow", 18)}
  </a></section>`;
}

function viewPlan() {
  const p = examPlan();
  const picked = new Set(p?.exam.chapters || []);
  const min = store.dayKey(new Date(Date.now() + 86400000));

  const picker = manifest.subjects.map((s) => {
    const list = resourcesOf(s.id);
    if (!list.length) return "";
    const n = list.filter((r) => picked.has(r.id)).length;
    const sems = s.semesters.map((sem) => {
      const rows = list.filter((r) => r.semester === sem).map((r) => `<label class="pick"><input type="checkbox" name="ch" value="${r.id}"${picked.has(r.id) ? " checked" : ""}>
        <span>${esc(r.label)}${store.getStatus(r.id) === "revised" ? ` <span class="muted">· révisé</span>` : ""}</span></label>`).join("");
      return rows ? `<fieldset data-group><legend>${semesterLabel(sem)} <button type="button" class="link-btn" data-check-all>tout cocher</button></legend>${rows}</fieldset>` : "";
    }).join("");
    return `<details class="pick-subject"${n ? " open" : ""}><summary>${esc(s.name)}${n ? ` <span class="muted">· ${n} choisi${n > 1 ? "s" : ""}</span>` : ""}</summary>${sems}</details>`;
  }).join("");

  const schedule = p && p.days.length ? `
    <h2 class="block-title">Ton planning</h2>
    <p class="muted plan-note">Le planning se recalcule chaque jour avec les chapitres pas encore révisés. Un chapitre marqué « Révisé » sort du planning.</p>
    <ol class="plan-days">${p.days.map((d) => `<li class="plan-day${d.i === 0 ? " is-today" : ""}">
      <h3>${d.i === 0 ? "Aujourd'hui" : d.i === 1 ? "Demain" : esc(fmtDate(d.date, true))}</h3>
      <ul>${d.items.map((r) => `<li><span><strong>${esc(r.label)}</strong><span class="muted"> · ${esc(subjectById(r.subject).name)} · ${semesterLabel(r.semester)}</span></span>
        <span class="row-actions">${resourceActions(r)}<button class="btn btn-ghost btn-sm" data-plan-done="${r.id}">${icon("check", 16)} Révisé</button></span></li>`).join("")}</ul>
    </li>`).join("")}</ol>` : "";

  return `<section class="container section page">
    <div class="section-head">
      <h1>Planning de révision</h1>
      <p class="muted">Choisis la date de ton examen et les chapitres à réviser. Tout reste sur cet appareil.</p>
    </div>
    ${p ? `<div class="card plan-summary"><p class="plan-band-title">Examen le ${fmtDate(parseDay(p.exam.date))}</p><p>${countdownText(p)}</p></div>` : ""}
    ${schedule}
    <h2 class="block-title">${p ? "Modifier le planning" : "Créer mon planning"}</h2>
    <form class="card form" id="plan-form">
      <label>Date de l'examen <input type="date" name="date" required min="${min}" value="${p?.exam.date || ""}"></label>
      <div class="pick-list"><p class="form-label">Chapitres à réviser</p>${picker}</div>
      <div class="row-actions">
        <button class="btn btn-primary" type="submit">${icon("check", 18)} Enregistrer le planning</button>
        ${p ? `<button class="btn btn-ghost" type="button" data-plan-delete>Supprimer le planning</button>` : ""}
      </div>
      <p class="form-status is-error" id="plan-status" aria-live="polite"></p>
    </form>
  </section>`;
}

function viewNotFound() {
  return `<section class="container section">${emptyState("search", "Page introuvable", "Cette page n'existe pas ou a été déplacée.", `<a class="btn btn-primary" href="#/">Retour à l'accueil</a>`)}</section>`;
}

// ---------- router ----------

async function route() {
  const path = location.hash.replace(/^#\/?/, "");
  if (path === "subjects") return; // in-page anchor
  renderChrome(path);
  const [page, arg, arg2] = path.split("/");
  try {
    if (page === "") app.innerHTML = viewHome();
    else if (page === "subject") { app.innerHTML = viewSubject(arg); renderLibrary(); }
    else if (page === "quizzes") { app.innerHTML = viewQuizzes(arg); updateQuizSearch(); }
    else if (page === "quiz") await viewQuiz(arg);
    else if (page === "lab") await viewLab(arg);
    else if (page === "exam") app.innerHTML = viewExam(arg, arg2);
    else if (page === "examens") app.innerHTML = viewExams(arg);
    else if (page === "review") await viewReview(arg);
    else if (page === "request") { app.innerHTML = viewRequest(); fillChapterSelect(); }
    else if (page === "about") app.innerHTML = viewAbout();
    else if (page === "tools") { app.innerHTML = viewSubnet(); mountSubnet(); }
    else if (page === "progress") app.innerHTML = viewProgress();
    else if (page === "plan") app.innerHTML = viewPlan();
    else app.innerHTML = viewNotFound();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<section class="container section">${emptyState("info", "Impossible de charger cette page", esc(err.message))}</section>`;
  }
  const titles = { "": "", subject: subjectById(arg)?.name, quizzes: "Quiz", quiz: "Quiz", exam: "Examen blanc", examens: "National exams", review: "Revoir mes erreurs", lab: "Terminal", request: "Demander une ressource", about: "À propos", tools: "Calculateur IPv4", progress: "Ma progression", plan: "Planning de révision" };
  document.title = titles[page] ? `${titles[page]} · BTSPath` : "BTSPath";
  window.scrollTo(0, 0);
}

// ---------- events (delegated) ----------

app.addEventListener("click", async (e) => {
  const t = e.target;
  if (handleSubnetEvent(e)) return;

  if (t.closest("[data-export]")) {
    const blob = new Blob([store.exportBackup()], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: `btspath-progression-${new Date().toISOString().slice(0, 10)}.json`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    document.getElementById("backup-status").textContent = "Sauvegarde téléchargée.";
    return;
  }

  if (t.closest("[data-reset-progress]")) {
    if (confirm("Effacer toute ta progression et tes scores sur cet appareil ?")) { store.resetProgress(); route(); }
    return;
  }

  const done = t.closest("[data-plan-done]");
  if (done) { store.setStatus(done.dataset.planDone, "revised"); route(); return; }

  if (t.closest("[data-plan-delete]")) {
    if (confirm("Supprimer ton planning d'examen ?")) { store.setExam(null); route(); }
    return;
  }

  const checkAll = t.closest("[data-check-all]");
  if (checkAll) {
    const boxes = [...checkAll.closest("[data-group]").querySelectorAll("input[type=checkbox]")];
    const on = !boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = on; });
    return;
  }

  const statusBtn = t.closest("[data-status]");
  if (statusBtn) {
    const li = statusBtn.closest("[data-id]");
    const id = li.dataset.id;
    store.setStatus(id, statusBtn.dataset.status);
    li.className = `res status-${statusBtn.dataset.status}`;
    li.querySelectorAll("[data-status]").forEach((b) => b.setAttribute("aria-pressed", b === statusBtn));
    document.getElementById("subject-stats").innerHTML = subjectStats(resourcesOf(filters.subject), subjectById(filters.subject));
    return;
  }

  const open = t.closest("[data-open]");
  if (open) store.setLast(open.dataset.open);

  const sem = t.closest("[data-sem]");
  if (sem) {
    filters.sem = sem.dataset.sem;
    document.querySelectorAll("[data-sem]").forEach((b) => b.setAttribute("aria-selected", b === sem));
    renderLibrary();
  }

  if (t.closest("[data-qreset]")) {
    Object.assign(quizFilters, { q: "", show: "all" });
    app.innerHTML = viewQuizzes(quizFilters.subject);
    renderQuizList();
    document.getElementById("quiz-q").focus();
    return;
  }

  if (t.closest("[data-reset]")) {
    Object.assign(filters, { sem: "all", q: "", type: "all", status: "all" });
    app.innerHTML = viewSubject(filters.subject);
    renderLibrary();
  }

  const scroll = t.closest("[data-scroll]");
  if (scroll) {
    e.preventDefault();
    document.getElementById(scroll.dataset.scroll)?.scrollIntoView({ behavior: "smooth" });
  }

  if (t.closest("[data-search]")) openPalette();

  if (t.closest("[data-copy]")) {
    const form = document.getElementById("request-form");
    const status = document.getElementById("req-status");
    try {
      await navigator.clipboard.writeText(requestText(form).text);
      status.textContent = "Demande copiée. Colle-la dans un message pour la transmettre.";
    } catch {
      status.textContent = "Copie impossible dans ce navigateur. Sélectionne le texte manuellement.";
    }
  }
});

app.addEventListener("input", (e) => {
  if (handleSubnetEvent(e)) return;
  if (e.target.id === "quiz-q") { quizFilters.q = e.target.value; updateQuizSearch(); }
  if (e.target.id === "lib-q") { filters.q = e.target.value; renderLibrary(); }
});

app.addEventListener("change", async (e) => {
  if (e.target.id === "import-file" && e.target.files[0]) {
    const status = document.getElementById("backup-status");
    try {
      const text = await e.target.files[0].text();
      if (!confirm("Remplacer la progression de cet appareil par celle du fichier ?")) return;
      const n = store.importBackup(text);
      route();
      document.getElementById("backup-status").textContent = `Sauvegarde importée : ${n} chapitre${n > 1 ? "s" : ""} suivi${n > 1 ? "s" : ""}.`;
    } catch (err) {
      status.textContent = err instanceof SyntaxError ? "Ce fichier n'est pas lisible." : err.message;
      status.classList.add("is-error");
    }
    return;
  }
  if (e.target.dataset.pick) { updatePicker(e.target.dataset.pick, e.target.value); return; }
  if (e.target.dataset.examDone) {
    store.setExamDone(e.target.dataset.examDone, e.target.checked);
    e.target.closest(".exam-row").classList.toggle("is-done", e.target.checked);
    return;
  }
  if (e.target.id === "quiz-show") { quizFilters.show = e.target.value; renderQuizList(); }
  if (e.target.id === "lib-type") { filters.type = e.target.value; renderLibrary(); }
  if (e.target.id === "lib-status") { filters.status = e.target.value; renderLibrary(); }
  if (e.target.form?.id === "request-form" && (e.target.name === "subject" || e.target.name === "semester")) fillChapterSelect();
});

app.addEventListener("submit", (e) => {
  if (e.target.id === "exam-form") {
    e.preventDefault();
    startExam(e.target).catch((err) => { console.error(err); document.getElementById("exam-status").textContent = "Impossible de charger les questions."; });
    return;
  }
  if (e.target.id === "plan-form") {
    e.preventDefault();
    const fd = new FormData(e.target);
    const date = fd.get("date");
    const chapters = fd.getAll("ch");
    const status = document.getElementById("plan-status");
    if (!date || daysUntil(date) < 1) { status.textContent = "Choisis une date d'examen à partir de demain."; return; }
    if (!chapters.length) { status.textContent = "Coche au moins un chapitre."; return; }
    store.setExam({ date, chapters });
    route();
    return;
  }
  if (e.target.id !== "request-form") return;
  e.preventDefault();
  const { d, text } = requestText(e.target);
  if (REQUEST_FORM_URL) {
    const url = REQUEST_FORM_URL.replace(/\{(subject|semester|chapter|need|message)\}/g, (_, k) => encodeURIComponent(d[k] || ""));
    window.open(url, "_blank", "noopener");
  } else if (REQUEST_EMAIL) {
    location.href = `mailto:${REQUEST_EMAIL}?subject=${encodeURIComponent("Demande de ressource BTSPath")}&body=${encodeURIComponent(text)}`;
  }
});

// ---------- quick search palette (Ctrl+K or /) ----------

const palette = document.getElementById("palette");
const pq = document.getElementById("palette-q");
const pr = document.getElementById("palette-results");
let pIndex = 0;

function openPalette() {
  if (!manifest || palette.open) return;
  pq.value = "";
  renderPalette();
  palette.showModal();
  pq.focus();
}

function paletteMatches() {
  const q = norm(pq.value.trim());
  const words = q.split(/\s+/).filter(Boolean);
  return manifest.resources.filter((r) => !r.duplicateOf).filter((r) => {
    const hay = norm(`${r.label} ${r.filename} ${r.subject} ${r.semester}`);
    return words.every((w) => hay.includes(w));
  }).slice(0, 8).map((r) => ({
    href: r.path, open: r.id, subject: r.subject, title: r.label, download: r.type === "pdf" ? "" : r.filename,
    info: `${subjectById(r.subject).name} · ${r.semester} · ${r.type.toUpperCase()}`,
  })).concat(words.length ? paletteExams(words) : []);
}

// One line for the exam and one for the solution of each year.
function paletteExams(words) {
  return manifest.subjects.flatMap((s) => examsOf(s.id)).flatMap((x) => ["enonce", "corrige"].filter((k) => x[k]).map((k) => {
    const s = subjectById(x.subject);
    const name = k === "enonce" ? "Exam" : "Solution";
    return {
      href: x[k].path, subject: x.subject, title: `${name} ${x.year}`, info: `${s.name} · National exam · PDF`, download: "",
      hay: norm(`${s.id} ${s.name} ${s.full} ${x.year} national exam examen ${k === "enonce" ? "sujet enonce" : "solution corrige correction"}`),
    };
  })).filter((x) => words.every((w) => x.hay.includes(w))).slice(0, 10);
}

function renderPalette() {
  const items = paletteMatches();
  pIndex = Math.min(pIndex, Math.max(items.length - 1, 0));
  pr.innerHTML = items.length ? items.map((r, i) => `
    <li role="option" aria-selected="${i === pIndex}">
      <a href="${r.href}" target="_blank" rel="noopener"${r.open ? ` data-open="${r.open}"` : ""}${r.download ? ` download="${esc(r.download)}"` : ""}>
        <span class="subject-icon sm" data-subject="${r.subject}">${icon(SUBJECT_ICON[r.subject], 16)}</span>
        <span class="p-main"><strong>${esc(r.title)}</strong><small>${esc(r.info)}</small></span>
        ${icon(r.download ? "download" : "external", 16)}
      </a>
    </li>`).join("") : `<li class="p-empty">Aucune ressource trouvée.</li>`;
}

pq.addEventListener("input", () => { pIndex = 0; renderPalette(); });
pq.addEventListener("keydown", (e) => {
  const n = pr.querySelectorAll("[role=option]").length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!n) return;
    pIndex = (pIndex + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
    renderPalette();
    pr.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    e.preventDefault();
    pr.querySelector('[aria-selected="true"] a')?.click();
  }
});
pr.addEventListener("click", (e) => {
  const a = e.target.closest("a");
  if (a) { if (a.dataset.open) store.setLast(a.dataset.open); palette.close(); if (!location.hash || location.hash === "#/") route(); }
});
palette.addEventListener("click", (e) => { if (e.target === palette) palette.close(); });

document.addEventListener("keydown", (e) => {
  const typing = /input|textarea|select/i.test(e.target.tagName);
  if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
    e.preventDefault();
    openPalette();
  }
});

document.getElementById("open-search").addEventListener("click", openPalette);
document.getElementById("theme-toggle").addEventListener("click", () => {
  const dark = applyTheme();
  store.setTheme(dark ? "light" : "dark");
  applyTheme();
});

// ---------- offline + install (PWA) ----------

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Service worker:", err));
}

function updateOnline() {
  document.getElementById("offline").hidden = navigator.onLine;
}
window.addEventListener("online", updateOnline);
window.addEventListener("offline", updateOnline);
updateOnline();

let installPrompt = null;
const installBtn = document.getElementById("install");
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  installBtn.hidden = false;
});
installBtn.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installBtn.hidden = true;
});
window.addEventListener("appinstalled", () => (installBtn.hidden = true));

// ---------- start ----------

document.getElementById("brand-logo").innerHTML = LOGO;
document.getElementById("search-icon").innerHTML = icon("search", 18);
document.getElementById("palette-icon").innerHTML = icon("search", 20);
installBtn.innerHTML = icon("install", 18) + "<span>Installer</span>";
document.getElementById("offline").innerHTML = icon("offline", 16) + "<span>Hors ligne — les pages et les ressources déjà ouvertes restent disponibles.</span>";
applyTheme();

try {
  [manifest, quizIndex, labIndex, examIndex] = await Promise.all([
    getJSON("data/manifest.json"),
    getJSON("data/quizzes/index.json"),
    getJSON("data/labs/index.json").catch(() => ({ labs: [] })),
    getJSON("data/exams.json").catch(() => ({ exams: [] })),
  ]);
  window.addEventListener("hashchange", route);
  route();
} catch (err) {
  console.error(err);
  app.innerHTML = `<section class="container section">${emptyState("info", "Les données n'ont pas pu être chargées",
    location.protocol === "file:"
      ? "Ouvre BTSPath avec un petit serveur local : dans le dossier du projet, lance <code>python -m http.server 8000</code> puis va sur <code>http://localhost:8000</code>."
      : esc(err.message))}</section>`;
}
