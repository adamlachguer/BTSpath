// BTSPath — main application: loads the data, routes between pages, renders views.
// Pages (hash routes): #/  #/subject/LINUX  #/quizzes  #/quiz/<id>  #/exam/LINUX/S3  #/review/LINUX  #/examens/LINUX (national exams)  #/topics/LINUX (what comes up)  #/databases/sql (database workshop)  #/plan  #/request  #/about

import { icon, LOGO, SUBJECT_ICON } from "./icons.js";
import * as store from "./store.js";
import * as offline from "./offline.js";
import { renderQuiz } from "./quiz.js";
import { renderLab } from "./terminal.js";
import { REQUEST_FORM_URL, REQUEST_EMAIL } from "./config.js";
import { renderWorkshop, workshopStats } from "./workshop.js";
import { viewSubnet, mountSubnet, handleSubnetEvent } from "./subnet.js";

const app = document.getElementById("app");
let manifest, quizIndex, labIndex, examIndex, topicIndex;

// ---------- helpers ----------

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function getJSON(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function formatSize(bytes) {
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + " MB";
  return Math.max(1, Math.round(bytes / 1024)) + " KB";
}

function semesterLabel(sem) {
  if (sem === "Cours") return "Course files"; // Databases: not sorted by semester
  const m = sem.match(/^S(\d)(?:-S(\d))?$/);
  if (!m) return sem;
  return m[2] ? `Semesters ${m[1]} – ${m[2]}` : `Semester ${m[1]}`;
}

// plural(1, "chapter") = "1 chapter", plural(3, "chapter") = "3 chapters"
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const subjectById = (id) => manifest.subjects.find((s) => s.id === id);
// Math has exams but no course files, so it is not in the manifest.
const MATH = { id: "MATH", name: "Math", full: "Mathematics" };
const examSubjects = () => [...manifest.subjects.filter((s) => s.id !== "DATABASES"), MATH]; // no database exams for now
const examSubject = (id) => examSubjects().find((s) => s.id === id);
const resourcesOf = (id) => manifest.resources.filter((r) => r.subject === id);
// Some chapters have two quizzes: index entries then carry "level": "normal" or "avance".
const LEVELS = { normal: "Normal level", avance: "Advanced level" };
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
  return `<div class="bar" role="img" aria-label="${esc(label)}: ${s.revised} revised, ${s.learning} in progress, out of ${s.total}">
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

// The file that opens in the browser: the course itself, or the PDF copy of a PowerPoint course (made by tools/make_pdfs.ps1).
const viewFile = (r) => r.type === "pdf" ? r : r.pdf;

function resourceActions(r) {
  const view = viewFile(r);
  const original = r.type === "pdf" ? "" : r.type.startsWith("ppt") ? "PowerPoint" : "Download";
  const quizzes = quizzesForChapter(r.id);
  const lab = labForChapter(r.id);
  return `
    ${view
      ? `<a class="btn btn-primary btn-sm" href="${view.path}" target="_blank" rel="noopener" data-open="${r.id}">${icon("external", 16)} Open${original ? " PDF" : ""}</a>`
      : ""}
    <a class="btn ${view ? "btn-ghost" : "btn-primary"} btn-sm" href="${r.path}" download="${esc(r.filename)}" data-open="${r.id}" aria-label="Download ${esc(r.filename)}">${icon("download", 16)}${original ? ` ${original}` : ""}</a>
    ${quizzes.map((q) => `<a class="btn btn-accent btn-sm" href="#/quiz/${q.id}">${icon("quiz", 16)} ${q.level === "avance" ? "Advanced quiz" : q.level === "normal" ? "Normal quiz" : "Quiz"}</a>`).join("")}
    ${lab ? `<a class="btn btn-term btn-sm" href="#/lab/${lab.id}">${icon("terminal", 16)} Terminal</a>` : ""}`;
}

// ---------- "Keep offline" buttons ----------

// A key names the files that are saved together:
// "file:<resource id>", "exam:<exam id>" (exam + solution) or "quiz:<subject id>" (all quizzes and terminals).
function offlinePaths(key) {
  const [kind, id] = key.split(/:(.*)/);
  if (kind === "file") return manifest.resources.filter((r) => r.id === id).map((r) => (viewFile(r) || r).path);
  if (kind === "exam") return examIndex.exams.filter((x) => x.id === id).flatMap((x) => [x.enonce, x.corrige]).filter(Boolean).map((f) => f.path);
  const labs = labIndex.labs.filter((l) => manifest.resources.find((r) => r.id === l.chapterId)?.subject === id);
  return [...new Set([...subjectQuizzes(id).map((q) => `data/quizzes/${q.file}`), ...labs.map((l) => `data/labs/${l.file}`)])];
}

// Removing a course also removes its PowerPoint file, if this device kept it before the PDF copies existed.
function removeOffline(key) {
  const [kind, id] = key.split(/:(.*)/);
  const original = kind === "file" ? manifest.resources.filter((r) => r.id === id).map((r) => r.path) : [];
  return offline.remove([...new Set([...offlinePaths(key), ...original])]);
}

function offlineButton(key, name) {
  if (!offline.supported) return "";
  return `<button class="btn btn-ghost btn-sm offline-btn" data-offline="${key}" data-name="${esc(name)}"></button>`;
}

// Writes the right text on every "Keep offline" button of the page.
async function paintOffline() {
  if (!offline.supported) return;
  await offline.refresh();
  document.querySelectorAll("[data-offline]").forEach((b) => {
    if (!b.disabled) paintOfflineButton(b);
  });
}

function paintOfflineButton(b, problem = "") {
  const on = offline.isSaved(offlinePaths(b.dataset.offline));
  const text = problem || (on ? "Saved offline" : "Keep offline");
  b.innerHTML = `${icon(on ? "check" : "cloud", 16)} ${text}`;
  b.classList.toggle("is-saved", on);
  b.setAttribute("aria-label", `${text}: ${b.dataset.name}`);
  b.title = on ? "Click to remove it from this device" : "Save it on this device to open it without internet";
}

async function toggleOffline(b) {
  const paths = offlinePaths(b.dataset.offline);
  b.disabled = true;
  let problem = "";
  try {
    if (offline.isSaved(paths)) await removeOffline(b.dataset.offline);
    else { b.textContent = "Saving…"; await offline.save(paths); }
  } catch (err) {
    console.warn(err);
    problem = err.name === "QuotaExceededError" ? "Not enough space" : "Not saved, try again";
  }
  b.disabled = false;
  paintOfflineButton(b, problem);
  if (document.getElementById("offline-list")) renderOfflineList();
}

function viewOffline() {
  return `<section class="container section page narrow">
    <div class="section-head">
      <h1>Offline files</h1>
      <p class="muted">Files saved on this device open without internet. A PDF you open once is saved by itself.</p>
    </div>
    ${offline.supported ? `
    <h2 class="block-title">Keep quizzes offline</h2>
    <ul class="line-list">${quizSubjects().map((s) => `<li><span>${esc(s.name)} quizzes and terminals</span>${offlineButton(`quiz:${s.id}`, `${s.name} quizzes`)}</li>`).join("")}</ul>
    <h2 class="block-title">On this device</h2>
    <div id="offline-list" aria-live="polite"></div>` : `<p>This browser cannot save files for offline use on this address.</p>`}
  </section>`;
}

async function renderOfflineList() {
  const files = await offline.list();
  const box = document.getElementById("offline-list");
  if (!box) return; // the student already left the page
  const known = new Map();
  const add = (path, name, key, lang = "") => known.set(new URL(path, document.baseURI).href, { name, key, lang });
  manifest.resources.forEach((r) => [r, r.pdf].filter(Boolean).forEach((f) => add(f.path, `${r.label} (${r.semester})`, `file:${r.id}`, "fr")));
  examIndex.exams.forEach((x) => ["enonce", "corrige"].forEach((k) => x[k] &&
    add(x[k].path, `${examSubject(x.subject).name} exam ${x.year}`, `exam:${x.id}`)));

  // files that belong together are one line
  const lines = new Map();
  for (const { url, size } of files) {
    const info = known.get(url) || (url.includes("/data/") ? { name: "Quizzes and terminals", key: "" } : { name: decodeURIComponent(url.split("/").pop()), key: "" });
    const id = info.key || info.name;
    lines.set(id, { ...info, size: (lines.get(id)?.size || 0) + size });
  }
  const total = files.reduce((n, f) => n + f.size, 0);
  box.innerHTML = !files.length ? `<p class="muted">Nothing saved yet. Use the “Keep offline” button next to a course or an exam.</p>` : `
    <p class="offline-total"><strong>${formatSize(total)}</strong> used
      <button class="btn btn-ghost btn-sm" data-offline-clear>${icon("x", 16)} Free up space</button></p>
    <ul class="line-list">${[...lines.values()].map((l) => `<li><span><span${l.lang ? ` lang="${l.lang}"` : ""}>${esc(l.name)}</span> <span class="muted">· ${formatSize(l.size)}</span></span>
      ${l.key ? `<button class="btn btn-ghost btn-sm" data-offline-remove="${l.key}" aria-label="Remove ${esc(l.name)}">Remove</button>` : ""}</li>`).join("")}</ul>`;
}

// ---------- layout chrome ----------

// The same 5 items are used by the desktop menu and by the phone bar at the bottom.
// match: says if the item is highlighted for the current page.
const NAV = [
  { href: "#/", label: "Home", icon: "home", match: (p) => p === "" },
  { href: "#/cours", label: "Courses", icon: "book", match: (p) => /^(cours|subject|databases)(\/|$)/.test(p) },
  { href: "#/quizzes", label: "Quizzes", icon: "quiz", match: (p) => /^(quiz|quizzes|lab|exam|review)(\/|$)/.test(p) },
  { href: "#/examens", label: "Exams", icon: "file", match: (p) => /^(examens|topics)(\/|$)/.test(p) },
  { href: "#/plan", label: "Planner", icon: "clock", match: (p) => p === "plan" },
];

// No form and no email in config.js: the "Request a resource" links stay hidden.
const CAN_REQUEST = Boolean(REQUEST_FORM_URL || REQUEST_EMAIL);

function renderChrome(path) {
  const links = NAV.map((n) => {
    const active = n.match(path) ? ' aria-current="page"' : "";
    return { desktop: `<a href="${n.href}"${active}>${n.label}</a>`, mobile: `<a href="${n.href}"${active}>${icon(n.icon, 22)}<span>${n.label}</span></a>` };
  });
  document.getElementById("nav").innerHTML = links.map((l) => l.desktop).join("");
  document.getElementById("tabbar").innerHTML = links.map((l) => l.mobile).join("");
}

function applyTheme() {
  const saved = store.getTheme();
  if (saved) document.documentElement.dataset.theme = saved;
  else delete document.documentElement.dataset.theme;
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  // colour of the phone's status bar: same as the page
  document.querySelectorAll("meta[name=theme-color]").forEach((m) => { m.content = (saved ? dark : m.media.includes("dark")) ? "#0F1626" : "#FFFFFF"; });
  const btn = document.getElementById("theme-toggle");
  btn.innerHTML = icon(dark ? "sun" : "moon", 20);
  btn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  return dark;
}

// ---------- views ----------

function subjectList() {
  return `<ul class="subject-list">${manifest.subjects.map((s) => {
    const list = resourcesOf(s.id);
    const st = stats(list);
    return `<li><a class="subject-row" href="#/subject/${s.id}">
      ${icon(SUBJECT_ICON[s.id], 28)}
      <div><h3>${esc(s.name)}</h3><p class="muted">${esc(s.full)} · ${plural(list.length, "file")}</p></div>
      ${st.revised + st.learning ? `<div class="subject-progress">${progressBar(st, s.name)}<span class="muted">${st.revised} revised · ${st.learning} in progress</span></div>` : ""}
      ${icon("arrow", 20)}
    </a></li>`;
  }).join("")}</ul>`;
}

// On the Databases page: the link to the exercises, and the source that the licence of the SQL course asks for.
function workshopCallout() {
  const st = workshopStats();
  return `<a class="callout" href="#/databases">${icon("database", 20)}<span><strong>Database workshop</strong> — MCD, MLD, algebra, SQL terminal and Access quiz.${st.revised ? ` ${st.revised} of ${st.total} done.` : ""}</span>${icon("arrow", 18)}</a>
    <p class="muted exam-source">SQL course: <a href="https://sql.sh" target="_blank" rel="noopener">sql.sh</a>, licence CC BY-NC-SA 4.0.</p>`;
}

function viewCourses() {
  return `<section class="container section page">
    <div class="section-head">
      <h1>Courses</h1>
      <p class="muted">Course files sorted by semester and chapter. The files are in French.</p>
    </div>
    ${subjectList()}
    <p class="page-links"><a href="#/progress">My progress and backup</a> <a href="#/offline">Offline files</a> <a href="#/tools">IPv4 and VLSM calculator</a></p>
  </section>`;
}

function viewHome() {
  const all = stats(manifest.resources);
  const last = store.getLast();
  const lastRes = last && manifest.resources.find((r) => r.id === last.id);

  // the newest exam that has both the exam and the solution, for each subject (Math has no solutions: its newest exam)
  const latest = examSubjects().map((s) => examsOf(s.id).find((x) => x.enonce && (x.corrige || s.id === "MATH"))).filter(Boolean);

  return `
  <section class="sheet home-sheet">
    <div class="container sheet-inner"><div class="sheet-text">
      <h1>All your BTS&nbsp;SRI in one place</h1>
      <p>Courses, chapter quizzes and past national exams with their solutions, for BTS SRI students in Morocco.</p>
      <div class="sheet-actions">
        ${lastRes
          ? `<a class="btn btn-primary btn-lg" href="#/subject/${lastRes.subject}/${lastRes.id}"><span>Continue: <span lang="fr">${esc(lastRes.label)}</span></span></a>`
          : `<a class="btn btn-primary btn-lg" href="#subjects" data-scroll="subjects">Choose a subject</a>`}
        <button class="btn btn-ghost btn-lg" data-search>${icon("search", 20)} Search</button>
      </div>
    </div></div>
  </section>

  <section class="container">${planBand()}${topicsBand()}</section>

  ${latest.length ? `<section class="container section exam-home">
    <div class="section-row"><h2>Latest national exams</h2><a href="#/examens">All exams since ${Math.min(...examIndex.exams.map((x) => x.year))}</a></div>
    <ul class="exam-list">${latest.map((x) => `<li class="exam-row">
      <h3>${esc(examSubject(x.subject).name)} ${x.year}</h3>
      <div class="exam-files">${examFile(x, "enonce")}${examFile(x, "corrige")}</div></li>`).join("")}</ul>
  </section>` : ""}

  <section class="container section" id="subjects">
    <div class="section-row"><h2>Subjects</h2></div>
    ${all.revised + all.learning ? `<a class="progress-line" href="#/progress">
      <span class="ring-wrap">${ring(all.pct, 64)}<span class="ring-label"><strong>${all.pct}%</strong></span></span>
      <span><strong>My progress</strong><br><span class="muted">${all.revised} of ${all.total} chapters revised</span></span></a>` : ""}
    ${subjectList()}
    ${streakBadge()}
  </section>

  <section class="container section">
    <h2>Tools</h2>
    <p class="page-links">
      <a href="#/tools">IPv4 and VLSM calculator</a><a href="#/offline">Offline files</a><a href="#/progress">Progress and backup</a>
      ${CAN_REQUEST ? `<a href="#/request">Request a resource</a>` : ""}
    </p>
  </section>`;
}

// subject page keeps its filters while you stay on it
const filters = { subject: null, sem: "all", q: "", type: "all", status: "all" };

// here: id of the chapter to show (from "Continue" on the home page)
function viewSubject(id, here) {
  const s = subjectById(id);
  if (!s) return viewNotFound();
  if (filters.subject !== id || here) Object.assign(filters, { subject: id, sem: "all", q: "", type: "all", status: "all" });

  const list = resourcesOf(id);
  const types = [...new Set(list.map((r) => r.type))];

  return `
  <section class="subject-hero">
    <div class="container">
      <a class="crumb" href="#/cours">${icon("back", 16)} Courses</a>
      <div class="subject-head">
        <div>
          <h1>${esc(s.name)}</h1>
          <p class="muted">${esc(s.full)} · ${plural(list.length, "file")}</p>
        </div>
        <div class="subject-stats" id="subject-stats">${subjectStats(list, s)}</div>
      </div>
    </div>
  </section>

  <section class="container section-tight">
    ${id === "NETWORK" ? `<a class="callout" href="#/tools">${icon("calc", 20)}<span><strong>IPv4 and VLSM calculator</strong> — check your addressing exercises.</span>${icon("arrow", 18)}</a>` : ""}
    ${id === "DATABASES" ? workshopCallout() : ""}
    ${list.length ? `
    <div class="toolbar">
      ${s.semesters.length > 1 ? `<div class="tabs" role="tablist" aria-label="Semester">
        ${["all", ...s.semesters].map((sem) => `<button role="tab" aria-selected="${filters.sem === sem}" data-sem="${sem}">${sem === "all" ? "All" : esc(sem)}</button>`).join("")}
      </div>` : ""}
      <div class="filters">
        <label class="field search-field">${icon("search", 18)}
          <input type="search" id="lib-q" placeholder="Search in ${esc(s.name)}…" value="${esc(filters.q)}" aria-label="Search">
        </label>
        ${types.length > 1 ? `<select id="lib-type" aria-label="File type">
          <option value="all">All types</option>
          ${types.map((t) => `<option value="${t}" ${filters.type === t ? "selected" : ""}>${t.toUpperCase()}</option>`).join("")}
        </select>` : ""}
        <select id="lib-status" aria-label="Status">
          <option value="all">Any status</option>
          ${store.STATUSES.map((st) => `<option value="${st.id}" ${filters.status === st.id ? "selected" : ""}>${st.label}</option>`).join("")}
        </select>
      </div>
    </div>
    <div id="library"></div>` : emptyState("inbox", "No files yet",
      `The ${esc(s.name)} courses have not been added yet.`,
      CAN_REQUEST ? `<a class="btn btn-primary" href="#/request">Request a resource</a>` : "")}
  </section>`;
}

function subjectStats(list, s) {
  const st = stats(list);
  return `${progressBar(st, s.name)}<span class="muted">${st.revised} of ${st.total} revised · ${st.learning} in progress</span>`;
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
    box.innerHTML = emptyState("search", "No results", "No file matches these filters.",
      `<button class="btn btn-ghost" data-reset>Clear the filters</button>`);
    return;
  }

  const groups = {};
  items.forEach((r) => (groups[r.semester] ||= []).push(r));
  box.innerHTML = Object.entries(groups).map(([sem, rs]) => `
    <div class="sem-group">
      <h2 class="sem-title">${semesterLabel(sem)} <span class="count">${rs.length}</span></h2>
      <ul class="res-list">${rs.map(resourceRow).join("")}</ul>
    </div>`).join("");
  paintOffline();
}

function resourceRow(r) {
  const status = store.getStatus(r.id);
  return `<li class="res status-${status}" data-id="${r.id}">
    <span class="res-num">${r.chapterNumber ?? ""}</span>
    <div class="res-main">
      <h3 lang="fr">${esc(r.label)}</h3>
      <p class="res-meta">${[`${r.type.toUpperCase()} ${formatSize(r.sizeBytes)}`, r.pdf ? `PDF copy ${formatSize(r.pdf.sizeBytes)}` : "",
        viewFile(r) ? "" : "download only", r.duplicateOf ? "same file as in another semester" : ""].filter(Boolean).join(" · ")}</p>
    </div>
    <div class="seg" role="group" aria-label="Status of ${esc(r.label)}">
      ${store.STATUSES.map((st) => `<button data-status="${st.id}" aria-pressed="${status === st.id}">${st.id === "revised" ? icon("check", 14) : ""}${st.label}</button>`).join("")}
    </div>
    <div class="res-actions">${resourceActions(r)}${offlineButton(`file:${r.id}`, r.label)}</div>
  </li>`;
}

const subjectOf = (e) => manifest.resources.find((r) => r.id === e.chapterId)?.subject;
const subjectQuizzes = (subjectId) => quizIndex.quizzes.filter((q) => !q.demo && subjectOf(q) === subjectId);
const quizSubjects = () => manifest.subjects.filter((s) => subjectQuizzes(s.id).length);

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
  all: "Show all",
  todo: "Not done yet",
  improve: `To improve (below ${GOOD_SCORE}%)`,
  good: `Passed (${GOOD_SCORE}% or more)`,
  lab: "With a guided terminal",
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
    row.hay = norm([row.title, row.r.label, row.r.subject, subjectById(row.r.subject).name, row.r.semester,
      // English and French words both work in the search
      semesterLabel(row.r.semester), semesterLabel(row.r.semester).replace("Semester", "Semestre"),
      row.num ? `chapter ${row.num} chapitre ${row.num} ch${row.num} chap${row.num}` : "",
      ...row.quizzes.map((q) => (q.level ? `${LEVELS[q.level]} niveau ${q.level}` : "")), ...row.labs.map((l) => `terminal ${l.title}`)].join(" "));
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
  const label = q.level === "avance" ? "Advanced" : q.level === "normal" ? "Normal" : "Quiz";
  const state = best === null ? "" : best >= GOOD_SCORE ? " is-good" : " is-low";
  return `<a class="qbtn${state}" href="#/quiz/${q.id}" aria-label="${esc(q.title)} — ${label === "Quiz" ? "quiz" : `${label.toLowerCase()} quiz`}${best !== null ? `, best score ${best}%` : ", not done yet"}">
    ${icon("quiz", 16)} ${label}${best !== null ? ` <strong>${best}%</strong>` : ""}</a>`;
}

function labButton(l) {
  const p = store.getLab(l.id);
  return `<a class="qbtn qbtn-term" href="#/lab/${l.id}" aria-label="Guided terminal: ${esc(l.title)}">
    ${icon("terminal", 16)} Terminal${p?.done ? ` ${icon("check", 14)}` : p?.index ? ` <strong>step ${p.index + 1}</strong>` : ""}</a>`;
}

function quizRow({ row, hits }, showPlace) {
  const label = row.r.label.replace(/^Chapitre \d+(\s·\s)?/, "");
  const sub = [
    showPlace ? esc(`${subjectById(row.r.subject).name} · ${semesterLabel(row.r.semester)}`) : "",
    !row.extra && label && norm(label) !== norm(row.title) ? `<span lang="fr">${esc(label)}</span>` : "",
  ].filter(Boolean).join(" · ");
  return `<li class="qrow${isRowDone(row) ? " is-done" : ""}">
    <span class="res-num"${row.num ? ` title="Chapter ${row.num}"` : ""}>${row.num ?? ""}</span>
    <div class="qrow-main">
      <h3 lang="fr">${esc(row.title)}</h3>
      ${sub ? `<p class="muted">${sub}</p>` : ""}
      ${hits ? `<p class="qrow-hits">${plural(hits, "question")} about “${esc(quizFilters.q.trim())}”</p>` : ""}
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
    ? `${plural(list.length, "chapter")} found${loading ? " · searching in the questions…" : ""}
       <button type="button" class="link-btn" data-qreset>Clear all</button>` : "";

  if (!list.length) {
    box.innerHTML = loading ? "" : emptyState("search", "No results",
      all.length ? "Nothing in this subject, but there are results in other subjects." : "Try another word or remove the filters.",
      all.length ? `<a class="btn btn-primary" href="#/quizzes">See all subjects (${all.length})</a>`
        : `<button type="button" class="btn btn-ghost" data-qreset>Clear all</button>`);
    return;
  }

  if (searching) {
    const titles = list.filter((m) => m.byTitle), inside = list.filter((m) => !m.byTitle).sort((a, b) => b.hits - a.hits);
    box.innerHTML = [["Chapters", titles], ["Found in the questions", inside]].filter(([, l]) => l.length).map(([name, l]) =>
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
    return `<details class="qgroup"${f.subject || active ? " open" : ""}>
      <summary>${icon(SUBJECT_ICON[subject], 20)}
        <h2>${f.subject ? "" : `${esc(subjectById(subject).name)} · `}${semesterLabel(sem)}</h2>
        <span class="qgroup-done">${done}/${l.length} done</span></summary>
      ${rowList(l, false)}
      <a class="btn btn-ghost btn-sm" href="#/exam/${subject}/${esc(sem)}">${icon("clock", 16)} Mock exam — ${semesterLabel(sem)}</a>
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
        ${options.map(([v, text]) => `<option value="${v}"${key === "row" ? ` lang="fr"` : ""} ${String(v) === p[key] ? "selected" : ""}>${esc(text)}</option>`).join("")}
      </select>
    </label>`;
  return `<h2>Find my quiz</h2>
    <div class="pick-steps">
      ${step(1, "subject", "Subject", "Choose the subject", quizSubjects().map((s) => [s.id, s.name]), true)}
      ${step(2, "sem", "Semester", "Choose the semester", sems.map((x) => [x, semesterLabel(x)]), p.subject)}
      ${step(3, "row", "Quiz", "Choose the quiz", chapters.map((x) => [rows.indexOf(x), `${x.num ? `${x.num}. ` : ""}${x.title}`]), p.sem)}
    </div>
    <div class="pick-go" aria-live="polite">${row
      ? `<p><strong lang="fr">${esc(row.title)}</strong> — click to start:</p><div class="qrow-actions">${row.quizzes.map(quizButton).join("")}${row.labs.map(labButton).join("")}</div>`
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
      ${one ? `<a class="practice-link" href="#/exam/${subjects[0].id}">${icon("clock", 20)}<span><strong>Mock exam</strong><small>Mixed questions from one semester</small></span></a>` : ""}
      ${errors.map(({ s, n }) => `<a class="practice-link" href="#/review/${s.id}">${icon("retry", 20)}<span><strong>Review my mistakes${one ? "" : ` — ${esc(s.name)}`}</strong><small>${n ? `${plural(n, "question")} to try again` : "No mistakes for now"}</small></span></a>`).join("")}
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
      <h1>Quizzes</h1>
      <p class="muted">Choose your quiz step by step, or search for a word. Questions are in French, like the national exam. They are not official exam questions.</p>
    </div>
    <div class="quiz-picker card" id="quiz-picker">${pickerHTML()}</div>
    <h2 class="block-title">Or search all quizzes</h2>
    <div class="quiz-tools" role="search">
      <label class="field search-field">${icon("search", 20)}
        <input type="search" id="quiz-q" placeholder="E.g. RAID, chapter 4, mdadm, VLAN…" value="${esc(f.q)}" aria-label="Search for a quiz" autocomplete="off">
      </label>
      <nav class="tabs" aria-label="Subject">${tab("", "All")}${quizSubjects().map((x) => tab(x.id, x.name)).join("")}</nav>
      <div class="filters">
        <select id="quiz-show" aria-label="Show">
          ${Object.entries(QUIZ_SHOW).map(([id, label]) => `<option value="${id}" ${f.show === id ? "selected" : ""}>${label}</option>`).join("")}
        </select>
      </div>
    </div>
    ${practiceLinks(s ? [s] : quizSubjects())}
    <p class="quiz-status" id="quiz-status" role="status"></p>
    <div id="quiz-results"></div>
    ${demo.length ? `<p class="muted quiz-demo">New here? ${demo.map((q) => `<a lang="fr" href="#/quiz/${q.id}">${esc(q.title)}</a>`).join(" · ")}</p>` : ""}
  </section>`;
}

async function viewLab(id) {
  const entry = labIndex.labs.find((l) => l.id === id);
  if (!entry) return (app.innerHTML = viewNotFound());
  const lab = await getJSON(`data/labs/${entry.file}`);
  const chapter = manifest.resources.find((r) => r.id === lab.chapterId);
  app.innerHTML = `<section class="container section page lab-page">
    <a class="crumb" href="#/subject/${chapter?.subject || ""}">${icon("back", 16)} ${chapter ? esc(subjectById(chapter.subject).name) : "Back"}</a>
    <div class="quiz-head">
      <span class="badge-term">${icon("terminal", 14)} Guided terminal${chapter ? ` · <span lang="fr">${esc(chapter.label)}</span>` : ""}</span>
      <h1 lang="fr">${esc(lab.title)}</h1>
      <p class="muted">Simulation: only the commands of the chapter are recognised. Tasks are in French, like the course.</p>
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
    <a class="crumb" href="#/quizzes${subjectOf(entry) ? `/${subjectOf(entry)}` : ""}">${icon("back", 16)} All quizzes</a>
    <div class="quiz-head">
      ${quiz.demo ? `<span class="badge-demo">Demo — not an official exam</span>` : ""}
      ${LEVELS[entry.level] ? `<span class="badge-demo">${LEVELS[entry.level]}</span>` : ""}
      <h1 lang="fr">${esc(quiz.title)}</h1>
      ${quiz.description ? `<p class="muted" lang="fr">${esc(quiz.description)}</p>` : ""}
    </div>
    <div class="quiz card" id="quiz"></div>
  </section>`;
  const s = subjectById(subjectOf(entry));
  renderQuiz(document.getElementById("quiz"), quiz, id, { mistakeId: mistakeId(entry.file), reviewHref: s && !entry.demo ? `#/review/${s.id}` : "" });
}

// Shows a quiz made of mixed questions (exam or review) on its own page.
function showMixedQuiz(s, title, description, questions, options) {
  app.innerHTML = `<section class="container section page narrow">
    <a class="crumb" href="#/quizzes/${s.id}">${icon("back", 16)} ${esc(s.name)} quizzes</a>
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
    <a class="crumb" href="#/quizzes/${s.id}">${icon("back", 16)} ${esc(s.name)} quizzes</a>
    <div class="quiz-head">
      <h1>Mock exam — ${esc(s.name)}</h1>
      <p class="muted">Random questions from the chapter quizzes of one semester. This is not an official BTS exam: real ones are on the <a href="#/examens/${s.id}">National exams</a> page.</p>
    </div>
    <form class="form card" id="exam-form" data-subject="${s.id}">
      <div class="grid-2">
        <label>Semester
          <select name="semester">
            ${sems.map((x) => `<option value="${esc(x)}" ${x === semester ? "selected" : ""}>${esc(semesterLabel(x))}</option>`).join("")}
          </select>
        </label>
        <label>Number of questions
          <select name="count">
            ${[10, 20, 30, 40].map((n) => `<option value="${n}" ${n === 20 ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </label>
      </div>
      <label class="check"><input type="checkbox" name="timer" checked> Timer: 1 minute per question</label>
      <button class="btn btn-primary" type="submit">Start the exam ${icon("arrow", 18)}</button>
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
  if (!questions.length) { document.getElementById("exam-status").textContent = "No questions for this choice."; return; }
  showMixedQuiz(s, `Mock exam — ${s.name} · ${semesterLabel(sem)}`,
    `${questions.length} questions. Each question shows its chapter.`,
    questions, { timeLimit: fd.get("timer") ? questions.length * 60 : 0, backHref: `#/exam/${s.id}/${sem}`, backLabel: "New mock exam" });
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
    app.innerHTML = `<section class="container section">${emptyState("check", "No mistakes to review",
      `The questions you miss in the ${esc(s.name)} quizzes will appear here.`,
      `<a class="btn btn-primary" href="#/quizzes/${s.id}">See the ${esc(s.name)} quizzes</a>`)}</section>`;
    return;
  }
  showMixedQuiz(s, `Review my mistakes — ${s.name}`,
    `${plural(questions.length, "missed question")}. A right answer removes the question from the list.`,
    shuffled(questions), { backHref: `#/quizzes/${s.id}`, backLabel: `${s.name} quizzes` });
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
    aria-label="${name} ${esc(examSubject(x.subject).name)} ${x.year} (PDF)">${icon(isExam ? "file" : "check", 16)} ${name}</a>`;
}

function examRow(x) {
  const done = store.isExamDone(x.id);
  return `<li class="exam-row${done ? " is-done" : ""}">
    <h2 class="exam-year">${x.year}</h2>
    <div class="exam-files">${examFile(x, "enonce")}${examFile(x, "corrige")}${offlineButton(`exam:${x.id}`, `${examSubject(x.subject).name} exam ${x.year}`)}</div>
    <label class="exam-check"><input type="checkbox" data-exam-done="${x.id}"${done ? " checked" : ""}> Done<span class="sr-only"> (${x.year})</span></label>
  </li>`;
}

// The two pages of the "Exams" menu. The subject stays the same when you change page.
function examSwitch(page, subjectId) {
  const link = (p, label) => `<a href="#/${p}/${subjectId}"${p === page ? ` aria-current="page"` : ""}>${label}</a>`;
  return `<nav class="seg exam-switch" aria-label="Exam pages">${link("examens", "Past exams")}${link("topics", "What comes up?")}</nav>`;
}

function viewExams(subjectId) {
  const s = examSubject(subjectId) || manifest.subjects[0];
  const list = examsOf(s.id);
  const solutions = list.some((x) => x.corrige);
  return `<section class="sheet exam-sheet"><div class="container narrow sheet-inner"><div class="sheet-text">
      <h1>National exams</h1>
      <p>Real BTS exams from past years. ${solutions ? "Try the exam first, then open the solution to check your work." : `We have no solutions for ${esc(s.name)} yet.`}</p>
  </div></div></section>
  <section class="container section-tight narrow exams-page">
    ${examSwitch("examens", s.id)}
    <nav class="tabs" aria-label="Subject">
      ${examSubjects().map((x) => `<a class="tab" ${x.id === s.id ? `aria-current="page"` : ""} href="#/examens/${x.id}">${esc(x.name)}</a>`).join("")}
    </nav>
    ${list.length ? `<ul class="exam-list">${list.map(examRow).join("")}</ul>` : emptyState("inbox", "No exams yet", "The exams of this subject are not available yet.")}
    <p class="muted exam-source">Source of the files: ${s.id === "MATH" ? "" : "hhcours.com, "}national exam centre. The PDFs are in French.</p>
  </section>`;
}

// ---------- "What comes up?" (#/topics): topics of the past exams. Data: tools/build_topics.py. ----------

// Links of one topic: the exams where it came up, then our quizzes and terminals on the same chapters.
function topicLinks(subjectId, t) {
  const exams = examsOf(subjectId).filter((x) => t.years.includes(x.year));
  const unique = (list) => list.filter((x, i) => list.indexOf(x) === i); // one quiz can be listed for two chapters
  const quizzes = unique(t.chapters.flatMap(quizzesForChapter));
  const labs = unique(t.chapters.map(labForChapter).filter(Boolean));
  const list = (title, items, none) => `<h3>${title}</h3>
    ${items.length ? `<ul class="topic-list">${items.join("")}</ul>` : `<p class="muted">${none}</p>`}`;
  return `<div class="topic-links">
    ${list("Exams", exams.map((x) => `<li class="topic-exam"><strong>${x.year}</strong>${examFile(x, "enonce")}${examFile(x, "corrige")}</li>`), "")}
    ${list("Quizzes", quizzes.map((q) => `<li><a href="#/quiz/${q.id}"><span lang="fr">${esc(q.title)}</span>${q.level ? ` (${LEVELS[q.level].toLowerCase()})` : ""}</a></li>`), "No quiz on this topic yet.")}
    ${list("Terminals", labs.map((l) => `<li><a href="#/lab/${l.id}" lang="fr">${esc(l.title)}</a></li>`), "No terminal on this topic yet.")}
  </div>`;
}

// One row. The boxes are only visual: a screen reader gets the years as text.
function topicRow(subjectId, data, t) {
  const box = (y) => {
    const state = t.years.includes(y) ? " is-on" : data.incomplete.includes(y) ? " is-unknown" : "";
    return `<span class="ybox${state}">${String(y).slice(2)}</span>`;
  };
  return `<li><details class="topic">
    <summary>
      <span class="topic-name" lang="fr">${esc(t.name)}</span>
      <span class="topic-years" aria-hidden="true">${data.years.map(box).join("")}</span>
      <span class="topic-total" aria-hidden="true"><strong>${t.years.length}</strong>/${data.years.length}</span>
      <span class="sr-only">: came up in ${t.years.length} of ${data.years.length} exams (${t.years.join(", ")})</span>
    </summary>
    ${topicLinks(subjectId, t)}
  </details></li>`;
}

function viewTopics(subjectId) {
  const s = examSubject(subjectId) || manifest.subjects[0];
  const data = topicIndex.subjects[s.id];
  return `<section class="sheet exam-sheet"><div class="container narrow sheet-inner"><div class="sheet-text">
      <h1>What comes up?</h1>
      <p>The topics of the national exams from ${topicIndex.from} to ${topicIndex.to}, most frequent first. <strong>This is what came up before, not a prediction.</strong></p>
  </div></div></section>
  <section class="container section-tight narrow topics-page">
    ${examSwitch("topics", s.id)}
    <nav class="tabs" aria-label="Subject">
      ${examSubjects().map((x) => `<a class="tab" ${x.id === s.id ? `aria-current="page"` : ""} href="#/topics/${x.id}">${esc(x.name)}</a>`).join("")}
    </nav>
    ${data ? `<p class="topic-key">
      <span><span class="ybox is-on" aria-hidden="true">${String(topicIndex.to).slice(2)}</span> It came up that year</span>
      <span><span class="ybox" aria-hidden="true">${String(topicIndex.to).slice(2)}</span> Not found</span>
      ${data.incomplete.map((y) => `<span><span class="ybox is-unknown" aria-hidden="true">${String(y).slice(2)}</span> Not found, but pages are missing in our ${y} files</span>`).join("")}
    </p>
    <p class="muted">Click a topic to see its exams, quizzes and terminals.</p>
    <ul class="topics">${data.topics.map((t) => topicRow(s.id, data, t)).join("")}</ul>
    <p class="muted topic-note">Found by searching for keywords in the exams${examsOf(s.id).some((x) => x.corrige) ? " and their solutions" : ""}, so there can be small mistakes. Open the exam to check.</p>`
    : emptyState("inbox", "No topics yet", "The topics of this subject are not available yet.")}
  </section>`;
}

function viewRequest() {
  const configured = REQUEST_FORM_URL || REQUEST_EMAIL;
  return `<section class="container section page narrow">
    <div class="section-head">
      <h1>Request a resource</h1>
      <p class="muted">A chapter is missing or needs more files? Tell us.</p>
    </div>
    ${configured ? "" : `<div class="note warn">${icon("info", 18)}<p><strong>Requests are not collected yet.</strong> Your request is not sent anywhere for now: you can copy it and pass it on yourself.</p></div>`}
    <form class="card form" id="request-form">
      <div class="grid-2">
        <label>Subject
          <select name="subject" required>
            ${manifest.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}
          </select>
        </label>
        <label>Semester
          <select name="semester">${["S1", "S2", "S3", "S4"].map((s) => `<option>${s}</option>`).join("")}</select>
        </label>
      </div>
      <label>Chapter
        <select name="chapter" id="req-chapter"></select>
      </label>
      <label>What do you need?
        <select name="need">
          <option>Missing course</option><option>Exercises</option><option>Past exams</option><option>Solutions</option><option>Other</option>
        </select>
      </label>
      <label>Details <span class="muted">(optional)</span>
        <textarea name="message" rows="4" maxlength="800" placeholder="E.g. chapter 19 is missing, or exercises about VLSM."></textarea>
      </label>
      <div class="row-actions">
        ${REQUEST_FORM_URL ? `<button class="btn btn-primary" type="submit">${icon("external", 18)} Continue to the form</button>`
          : REQUEST_EMAIL ? `<button class="btn btn-primary" type="submit">${icon("request", 18)} Send by email</button>` : ""}
        <button class="btn ${configured ? "btn-ghost" : "btn-primary"}" type="button" data-copy>${icon("copy", 18)} Copy the request</button>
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
  form.chapter.innerHTML = chapters.map((r) => `<option lang="fr">${esc(r.label)}</option>`).join("") +
    `<option value="Not in the list">Not in the list / other</option>`;
}

function requestText(form) {
  const d = Object.fromEntries(new FormData(form));
  return { d, text: `BTSPath request\nSubject: ${d.subject}\nSemester: ${d.semester}\nChapter: ${d.chapter}\nNeed: ${d.need}\n${d.message ? "Details: " + d.message : ""}`.trim() };
}

function viewAbout() {
  return `<section class="container section page narrow prose">
    <h1>About BTSPath</h1>
    <p class="lead">BTSPath helps BTS SRI students in Morocco find their courses, plan their revision and practise with quizzes and past national exams.</p>
    <div class="tiles-2 about-grid">
      <div class="tile"><h3>Courses</h3><p class="muted">Course files are sorted by subject, semester and chapter.</p></div>
      <div class="tile"><h3>Progress</h3><p class="muted">Mark each chapter “Not started”, “In progress” or “Revised”.</p></div>
      <div class="tile"><h3>Practice</h3><p class="muted">Chapter quizzes, guided terminals and national exams.</p></div>
    </div>
    <h2>Your progress</h2>
    <p>Your progress and scores are saved only in this browser, on this device (<em>localStorage</em>). They are not synced between your devices and nobody else can see them. If you clear the browser data, they are lost.</p>
    <h2>Google Tag Manager</h2>
    <p>This site loads Google Tag Manager, a Google service. When you are online, Google can receive technical information about your visit, such as your IP address and your browser. BTSPath does not send it your progress or your quiz scores.</p>
    <h2>Why is some of it in French?</h2>
    <p>The site is in English, but the courses, quizzes and exams stay in French, because the national exam is in French.</p>
    <h2>Independence</h2>
    <p>BTSPath is an independent platform. It is not affiliated with any school, organisation or administration. The quizzes are not official exam questions.</p>
    <p>The library only shows the files that are really available, so it may not be complete.</p>
    <p class="muted">Library last updated: ${esc(manifest.generated)}.</p>
  </section>`;
}

function databasesProgress() {
  const st = workshopStats();
  return `<div class="progress-card">
      <div class="progress-head">
        <div><h3>Database workshop</h3><p class="muted">${st.revised} of ${st.total} questions done</p></div>
        <strong class="progress-pct">${st.pct}%</strong>
      </div>
      ${progressBar(st, "Database workshop")}
      <p><a href="#/databases">Open the workshop</a></p>
    </div>`;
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
    return `<div class="progress-card">
      <div class="progress-head">
        <div><h3>${esc(s.name)}</h3><p class="muted">${st.revised} revised · ${st.learning} in progress · ${st.todo} not started</p></div>
        <strong class="progress-pct">${st.pct}%</strong>
      </div>
      <ul class="sem-bars">${sems}</ul>
    </div>`;
  }).join("");

  return `<section class="container section page">
    <div class="section-head">
      <h1>My progress</h1>
      <p class="muted">${all.revised} of ${all.total} chapters revised (${all.pct}%). Saved in this browser, on this device.</p>
    </div>
    <div class="progress-grid">${rows}${databasesProgress()}</div>

    <h2 class="block-title">Backup or transfer</h2>
    <div class="tiles-2">
      <div class="tile">
        <h3>Export</h3>
        <p class="muted">Download a small file with your progress and scores. Keep it or send it to your other device.</p>
        <div class="row-actions"><button class="btn btn-primary" data-export>${icon("download", 18)} Download my backup</button></div>
      </div>
      <div class="tile">
        <h3>Import</h3>
        <p class="muted">Load a BTSPath backup file. It replaces the progress on this device.</p>
        <div class="row-actions">
          <label class="btn btn-ghost">${icon("upload", 18)} Choose a file<input type="file" accept=".json,application/json" id="import-file" hidden></label>
        </div>
      </div>
    </div>
    <p class="form-status" id="backup-status" aria-live="polite"></p>
    <div class="danger-zone">
      <p><strong>Start again from zero</strong><br><span class="muted">Deletes the progress and scores on this device.</span></p>
      <button class="btn btn-ghost btn-sm" data-reset-progress>Reset</button>
    </div>
  </section>`;
}

// ---------- streak and exam plan ----------

function streakBadge() {
  const { days, today } = store.getStreak();
  if (!days) return "";
  return `<p class="streak">${icon("flame", 16)} <strong>${days}-day streak</strong>${today ? "" : " · study today to keep it"}</p>`;
}

const parseDay = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
const daysUntil = (key) => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((parseDay(key) - t) / 86400000); };
const fmtDate = (d, long = false) => d.toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });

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
  if (p.left < 0) return "Your exam date has passed. Choose a new date.";
  if (p.left === 0) return "Exam day is today. Good luck!";
  const n = p.todo.length;
  return [
    `<strong>${plural(p.left, "day")} left</strong>`,
    `${plural(n, "chapter")} to revise`,
    n ? `about ${plural(p.perDay, "chapter")} per day` : "everything is revised",
  ].join(" · ");
}

function planBand() {
  const p = examPlan();
  return `<a class="plan-band" href="#/plan">
    ${icon("clock", 24)}
    <span>${p
      ? `<span class="plan-band-title">Exam on ${fmtDate(parseDay(p.exam.date))}</span><span class="plan-band-text">${countdownText(p)}</span>`
      : `<span class="plan-band-title">Plan your revision</span><span class="plan-band-text">Enter your exam date and your chapters: BTSPath makes a day-by-day plan.</span>`}</span>
    ${icon("arrow", 20)}
  </a>`;
}

// Home: the link to "What comes up?", same shape as the planner line above it.
function topicsBand() {
  return `<a class="plan-band" href="#/topics">
    ${icon("quiz", 24)}
    <span><span class="plan-band-title">What comes up in the exams?</span><span class="plan-band-text">See which topics came up each year, from ${topicIndex.from} to ${topicIndex.to}.</span></span>
    ${icon("arrow", 20)}
  </a>`;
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
        <span><span lang="fr">${esc(r.label)}</span>${store.getStatus(r.id) === "revised" ? ` <span class="muted">· revised</span>` : ""}</span></label>`).join("");
      return rows ? `<fieldset data-group><legend>${semesterLabel(sem)} <button type="button" class="link-btn" data-check-all>select all</button></legend>${rows}</fieldset>` : "";
    }).join("");
    return `<details class="pick-subject"${n ? " open" : ""}><summary>${esc(s.name)}${n ? ` <span class="muted">· ${n} selected</span>` : ""}</summary>${sems}</details>`;
  }).join("");

  const schedule = p && p.days.length ? `
    <h2 class="block-title">Your plan</h2>
    <p class="muted plan-note">The plan is recalculated every day with the chapters you have not revised yet. A chapter marked “Revised” leaves the plan.</p>
    <ol class="plan-days">${p.days.map((d) => `<li class="plan-day${d.i === 0 ? " is-today" : ""}">
      <h3>${d.i === 0 ? "Today" : d.i === 1 ? "Tomorrow" : esc(fmtDate(d.date, true))}</h3>
      <ul>${d.items.map((r) => `<li><span><strong lang="fr">${esc(r.label)}</strong><span class="muted"> · ${esc(subjectById(r.subject).name)} · ${semesterLabel(r.semester)}</span></span>
        <span class="row-actions">${resourceActions(r)}<button class="btn btn-ghost btn-sm" data-plan-done="${r.id}">${icon("check", 16)} Revised</button></span></li>`).join("")}</ul>
    </li>`).join("")}</ol>` : "";

  return `<section class="container section page">
    <div class="section-head">
      <h1>Revision planner</h1>
      <p class="muted">Choose your exam date and the chapters to revise. Everything stays on this device.</p>
    </div>
    ${p ? `<div class="card plan-summary"><p class="plan-band-title">Exam on ${fmtDate(parseDay(p.exam.date))}</p><p>${countdownText(p)}</p></div>` : ""}
    ${schedule}
    <h2 class="block-title">${p ? "Change the plan" : "Make my plan"}</h2>
    <form class="card form" id="plan-form">
      <label>Exam date <input type="date" name="date" required min="${min}" value="${p?.exam.date || ""}"></label>
      <div class="pick-list"><p class="form-label">Chapters to revise</p>${picker}</div>
      <div class="row-actions">
        <button class="btn btn-primary" type="submit">${icon("check", 18)} Save the plan</button>
        ${p ? `<button class="btn btn-ghost" type="button" data-plan-delete>Delete the plan</button>` : ""}
      </div>
      <p class="form-status is-error" id="plan-status" aria-live="polite"></p>
    </form>
  </section>`;
}

function viewNotFound() {
  return `<section class="container section">${emptyState("search", "Page not found", "This page does not exist or has moved.", `<a class="btn btn-primary" href="#/">Back to home</a>`)}</section>`;
}

// ---------- router ----------

async function route() {
  let path = location.hash.replace(/^#\/?/, "");
  if (path === "subjects" || path === "app") { // links inside the page, not pages
    if (!app.querySelector(".loading")) return;
    path = "";
  }
  renderChrome(path);
  // to keep the keyboard on the tabs of the exam pages
  const fromTab = [".exam-switch a", ".topics-page .tab", ".exams-page .tab", ".ws-tabs .tab"].find((x) => document.activeElement?.matches(x));
  const [page, arg, arg2] = path.split("/");
  try {
    if (page === "") app.innerHTML = viewHome();
    else if (page === "cours") app.innerHTML = viewCourses();
    else if (page === "subject") { app.innerHTML = viewSubject(arg, arg2); renderLibrary(); }
    else if (page === "quizzes") { app.innerHTML = viewQuizzes(arg); updateQuizSearch(); }
    else if (page === "quiz") await viewQuiz(arg);
    else if (page === "lab") await viewLab(arg);
    else if (page === "exam") app.innerHTML = viewExam(arg, arg2);
    else if (page === "examens") app.innerHTML = viewExams(arg);
    else if (page === "topics") app.innerHTML = viewTopics(arg);
    else if (page === "review") await viewReview(arg);
    else if (page === "request") { app.innerHTML = viewRequest(); fillChapterSelect(); }
    else if (page === "about") app.innerHTML = viewAbout();
    else if (page === "tools") { app.innerHTML = viewSubnet(); mountSubnet(); }
    else if (page === "progress") app.innerHTML = viewProgress();
    else if (page === "offline") { app.innerHTML = viewOffline(); renderOfflineList(); }
    else if (page === "databases") await renderWorkshop(app, arg);
    else if (page === "plan") app.innerHTML = viewPlan();
    else app.innerHTML = viewNotFound();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<section class="container section">${emptyState("info", "This page could not be loaded", esc(err.message))}</section>`;
  }
  const titles = { "": "", cours: "Courses", subject: subjectById(arg)?.name, databases: "Database workshop", quizzes: "Quizzes", quiz: "Quiz", exam: "Mock exam", examens: "National exams", topics: "What comes up?", review: "Review my mistakes", lab: "Terminal", request: "Request a resource", about: "About", tools: "IPv4 calculator", progress: "My progress", plan: "Revision planner", offline: "Offline files" };
  document.querySelector("#footer-request").hidden = !CAN_REQUEST;
  document.title = titles[page] ? `${titles[page]} · BTSPath` : "BTSPath";
  window.scrollTo(0, 0);
  if (fromTab) app.querySelector(`${fromTab}[aria-current]`)?.focus({ preventScroll: true });
  // "Continue": go to the chapter and highlight it
  const here = page === "subject" && arg2 && app.querySelector(`[data-id="${CSS.escape(arg2)}"]`);
  if (here) { here.classList.add("is-here"); here.scrollIntoView({ block: "center" }); }
  paintOffline();
  updateNotices(page);
}

// ---------- events (delegated) ----------

app.addEventListener("click", async (e) => {
  const t = e.target;
  if (handleSubnetEvent(e)) return;

  if (t.closest("[data-export]")) {
    const blob = new Blob([store.exportBackup()], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: `btspath-progress-${new Date().toISOString().slice(0, 10)}.json`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    document.getElementById("backup-status").textContent = "Backup downloaded.";
    return;
  }

  const keep = t.closest("[data-offline]");
  if (keep) { toggleOffline(keep); return; }

  const drop = t.closest("[data-offline-remove]");
  if (drop) { await removeOffline(drop.dataset.offlineRemove); renderOfflineList(); return; }

  if (t.closest("[data-offline-clear]")) {
    if (confirm("Remove all the files saved on this device? Your progress is kept.")) { await offline.clear(); await paintOffline(); renderOfflineList(); }
    return;
  }

  if (t.closest("[data-reset-progress]")) {
    if (confirm("Delete all your progress and scores on this device?")) { store.resetProgress(); route(); }
    return;
  }

  const done = t.closest("[data-plan-done]");
  if (done) { store.setStatus(done.dataset.planDone, "revised"); route(); return; }

  if (t.closest("[data-plan-delete]")) {
    if (confirm("Delete your revision plan?")) { store.setExam(null); route(); }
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
      status.textContent = "Request copied. Paste it in a message to send it.";
    } catch {
      status.textContent = "This browser cannot copy. Select the text yourself.";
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
      if (!confirm("Replace the progress on this device with the one in the file?")) return;
      const n = store.importBackup(text);
      route();
      document.getElementById("backup-status").textContent = `Backup imported: ${plural(n, "chapter")} tracked.`;
    } catch (err) {
      status.textContent = err instanceof SyntaxError ? "This file cannot be read." : err.message;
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
    startExam(e.target).catch((err) => { console.error(err); document.getElementById("exam-status").textContent = "The questions could not be loaded."; });
    return;
  }
  if (e.target.id === "plan-form") {
    e.preventDefault();
    const fd = new FormData(e.target);
    const date = fd.get("date");
    const chapters = fd.getAll("ch");
    const status = document.getElementById("plan-status");
    if (!date || daysUntil(date) < 1) { status.textContent = "Choose an exam date from tomorrow on."; return; }
    if (!chapters.length) { status.textContent = "Select at least one chapter."; return; }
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
    location.href = `mailto:${REQUEST_EMAIL}?subject=${encodeURIComponent("BTSPath resource request")}&body=${encodeURIComponent(text)}`;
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
    href: (viewFile(r) || r).path, open: r.id, subject: r.subject, title: r.label, lang: "fr", download: viewFile(r) ? "" : r.filename,
    info: `${subjectById(r.subject).name} · ${r.semester} · ${viewFile(r) ? "PDF" : r.type.toUpperCase()}`,
  })).concat(words.length ? paletteExams(words) : []);
}

// One line for the exam and one for the solution of each year.
function paletteExams(words) {
  return examSubjects().flatMap((s) => examsOf(s.id)).flatMap((x) => ["enonce", "corrige"].filter((k) => x[k]).map((k) => {
    const s = examSubject(x.subject);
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
        ${icon(SUBJECT_ICON[r.subject], 20)}
        <span class="p-main"><strong${r.lang ? ` lang="${r.lang}"` : ""}>${esc(r.title)}</strong><small>${esc(r.info)}</small></span>
        ${icon(r.download ? "download" : "external", 16)}
      </a>
    </li>`).join("") : `<li class="p-empty">Nothing found.</li>`;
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

let newVersion = false;
const updateBox = document.getElementById("update");
const iosBox = document.getElementById("ios-help");

// iPhone and iPad have no install event, so we explain how to do it. (An iPad says it is a Mac, but it has a touch screen.)
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

updateBox.innerHTML = `<p><strong>New version available</strong></p><button class="btn btn-primary btn-sm" data-reload>Reload</button>`;
iosBox.innerHTML = `<p><strong>Install BTSPath on your iPhone</strong><br>Tap ${icon("share", 18)} Share, then “Add to Home Screen”. The app starts with empty progress:
  use the backup on the <a href="#/progress">My progress</a> page to bring yours.</p>
  <button class="icon-btn" data-close aria-label="Close">${icon("x", 18)}</button>`;
iosBox.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) { store.closeIosHelp(); updateNotices(); }
});

// The two small messages at the bottom. Nothing appears during a quiz or a terminal, so a reload never loses answers.
function updateNotices(page = location.hash.replace(/^#\/?/, "").split("/")[0]) {
  updateBox.hidden = !newVersion || ["quiz", "exam", "review", "lab", "databases"].includes(page);
  iosBox.hidden = !(isIos && !isInstalled && !store.isIosHelpClosed() && page === "" && updateBox.hidden);
}

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").then((reg) => {
    const check = () => {
      // "waiting" = a new version is downloaded. No controller = first visit, nothing to update.
      newVersion = Boolean(reg.waiting && navigator.serviceWorker.controller);
      updateNotices();
    };
    check();
    reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", check));
    // an installed app can stay open for days: look for a new version when the student comes back to it
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { reg.update().catch(() => {}); paintOffline(); } });

    updateBox.addEventListener("click", (e) => {
      if (!e.target.closest("[data-reload]")) return;
      if (!reg.waiting) return location.reload();
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      reg.waiting.postMessage("skip-waiting");
    });
  }).catch((err) => console.warn("Service worker:", err));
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
installBtn.innerHTML = icon("install", 18) + "<span>Install</span>";
document.getElementById("offline").innerHTML = icon("offline", 16) + "<span>You are offline — pages and files you already opened still work.</span>";
applyTheme();

try {
  [manifest, quizIndex, labIndex, examIndex, topicIndex] = await Promise.all([
    getJSON("data/manifest.json"),
    getJSON("data/quizzes/index.json"),
    getJSON("data/labs/index.json").catch(() => ({ labs: [] })),
    getJSON("data/exams.json").catch(() => ({ exams: [] })),
    getJSON("data/topics.json").catch(() => ({ from: 2016, to: 2025, subjects: {} })),
  ]);
  window.addEventListener("hashchange", route);
  route();
  const files = [...manifest.resources, ...manifest.resources.map((r) => r.pdf).filter(Boolean), ...examIndex.exams.flatMap((x) => [x.enonce, x.corrige]).filter(Boolean)];
  offline.updateChanged(new Map(files.map((f) => [f.path, f.sizeBytes]))).catch((err) => console.warn("Offline files:", err));
} catch (err) {
  console.error(err);
  app.innerHTML = `<section class="container section">${emptyState("info", "The data could not be loaded",
    location.protocol === "file:"
      ? "Open BTSPath with a small local server: in the project folder, run <code>python -m http.server 8000</code>, then go to <code>http://localhost:8000</code>."
      : esc(err.message))}</section>`;
}
