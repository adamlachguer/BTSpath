// Database workshop (#/databases): one case (TD_BTS_Inscriptions) in 5 steps, from the MCD to SQL and Access.
// Data: data/db/workshop.json (questions), access.json (quiz), base_bts.sql + td_exemple.sql (made by tools/build_db.py).
// The SQL runs in the browser with sql.js (SQLite), stored in assets/js/lib: nothing is sent anywhere.

import { icon } from "./icons.js";
import { getDb, setDb, getQuizBest } from "./store.js";
import { renderQuiz } from "./quiz.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// total = number of questions in workshop.json (tools/build_db.py prints them)
export const STEPS = [
  { id: "mcd", name: "MCD", text: "Choose the entities, identifiers and cardinalities. The diagram grows with your answers.", total: 5 },
  { id: "mld", name: "MLD", text: "Turn the MCD into tables, with primary keys and foreign keys (#).", total: 5 },
  { id: "algebra", name: "Algebra", text: "Read a question, choose the right expression and see its result.", total: 10 },
  { id: "sql", name: "SQL", text: "Write real queries on the database, questions 13 to 22 of the TD.", total: 10 },
  { id: "access", name: "Access", text: "Quiz on Access 2016, 20 questions.", total: 1 },
];
const ACCESS_QUIZ = "db-access";

const doneCount = (s) => s.id === "access" ? (getQuizBest(ACCESS_QUIZ) === null ? 0 : 1) : Math.min(s.total, getDb(s.id).done.length);
export function workshopStats() {
  const total = STEPS.reduce((n, s) => n + s.total, 0), revised = STEPS.reduce((n, s) => n + doneCount(s), 0);
  return { total, revised, learning: 0, todo: total - revised, pct: Math.round((revised / total) * 100) };
}

const getText = async (url) => {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.text();
};

// ---------- SQLite ----------

const MAX_ROWS = 2000; // a forgotten join condition can give thousands of rows
let sqlite = null;

// { Database, base, td }: loaded once, the first time it is needed
function loadSqlite() {
  sqlite ||= (async () => {
    const lib = "assets/js/lib/";
    if (!window.initSqlJs) {
      await new Promise((ok, fail) => {
        const s = Object.assign(document.createElement("script"), { src: `${lib}sql-wasm.js`, onload: ok, onerror: () => fail(new Error("sql.js did not load")) });
        document.head.append(s);
      });
    }
    const [SQL, base, td] = await Promise.all([window.initSqlJs({ locateFile: (f) => lib + f }), getText("data/db/base_bts.sql"), getText("data/db/td_exemple.sql")]);
    return { Database: SQL.Database, base, td };
  })();
  sqlite.catch(() => { sqlite = null; }); // bad connection: try again next time
  return sqlite;
}

// A new copy of the database. small = true: the example of the TD (4 students).
function openDb(lib, small = false) {
  const db = new lib.Database();
  db.exec(lib.base);
  if (small) db.exec(lib.td);
  return db;
}

// Runs one or more commands. Returns the last table (columns = null when there is none) and the number of changed rows.
function runSql(db, sql) {
  const out = { columns: null, rows: [], changed: 0, cut: false };
  // USE exists only in MySQL: there is one database here
  for (const st of db.iterateStatements(sql.replace(/^\s*use\s+\w+\s*;?/gim, ""))) {
    const columns = st.getColumnNames();
    if (!columns.length) { st.step(); out.changed += db.getRowsModified(); continue; }
    Object.assign(out, { columns, rows: [], cut: false });
    while (st.step()) {
      if (out.rows.length === MAX_ROWS) { out.cut = true; break; }
      out.rows.push(st.get());
    }
    st.reset();
  }
  return out;
}

const ALL_TABLES = ["annee_scolaire", "filiere", "etudiant", "inscription"];
const snapshot = (db) => JSON.stringify(ALL_TABLES.map((t) => {
  try { return runSql(db, `SELECT * FROM ${t} ORDER BY 1, 2, 3`).rows; } catch { return null; } // the student deleted the table
}));

const cell = (v) => typeof v === "number" ? String(Number(v.toPrecision(12))) : v === null ? "\u0000" : String(v);

// Same table? The names of the columns are free, and so is their order when the names are the same.
function sameRows(want, got, ordered) {
  if (want.columns.length !== got.columns.length || want.rows.length !== got.rows.length) return false;
  const names = got.columns.map((c) => c.toLowerCase());
  const place = want.columns.map((c) => names.indexOf(c.toLowerCase()));
  const pick = new Set(place).size === place.length && !place.includes(-1) ? place : want.columns.map((_, i) => i);
  const a = want.rows.map((r) => JSON.stringify(r.map(cell)));
  const b = got.rows.map((r) => JSON.stringify(pick.map((i) => cell(r[i]))));
  if (!ordered) { a.sort(); b.sort(); }
  return a.every((x, i) => x === b[i]);
}

// Compares the RESULT, never the text. Everything runs on new copies, so the student's own changes do not count.
// Two databases: the 90 students are all "validée" in 2026-2027, so a missing condition is only visible on the TD example.
function checkSql(lib, task, sql) {
  for (const small of [false, true]) {
    const db = openDb(lib, small), ref = openDb(lib, small);
    try {
      const before = snapshot(ref);
      const got = runSql(db, sql), want = runSql(ref, task.sql), after = snapshot(db);
      const where = small ? "with the small TD example (4 students)" : "";
      if (task.update) {
        if (after === snapshot(ref)) continue;
        return after === before ? "Nothing changed in the TD example. This question needs an UPDATE that finds Omar El Idrissi."
          : "Not quite: your command does not change the right rows. Only the registration of Omar El Idrissi must change.";
      }
      if (after !== before) return "This question only reads the data: use SELECT. Your command changed the database.";
      if (!got.columns) return "Your command ran, but it shows no table. Use SELECT.";
      const answers = [want, ...(task.accept || []).map((a) => runSql(ref, a))];
      if (answers.some((a) => sameRows(a, got, task.ordered))) continue;
      if (task.ordered && answers.some((a) => sameRows(a, got, false))) return "The rows are right, but not their order. Sort by nom, then by prenom.";
      if (small) return `Your result is right with the 90 students, but wrong ${where}. Is a condition missing?`;
      if (!answers.some((a) => a.columns.length === got.columns.length)) return `The columns are different. Expected: ${want.columns.join(", ")}.`;
      if (got.rows.length !== want.rows.length) return `You have ${got.cut ? "more than " : ""}${got.rows.length} rows, and ${want.rows.length} are expected.`;
      return `The values are different. Expected columns: ${want.columns.join(", ")}.`;
    } finally { db.close(); ref.close(); }
  }
  return "";
}

function table(result, caption) {
  const n = result.rows.length, shown = result.rows.slice(0, 100);
  return `<div class="ws-result"><p class="ws-caption"><strong>${esc(caption)}</strong> <span class="muted">${result.cut ? "more than " : ""}${n} row${n === 1 ? "" : "s"}${n > shown.length ? `, first ${shown.length} shown` : ""}</span></p>
    <div class="table-wrap ws-table" tabindex="0" role="region" aria-label="${esc(caption)}" lang="fr"><table class="vlsm-table">
      <thead><tr>${result.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${shown.map((r) => `<tr>${r.map((v) => `<td>${v === null ? `<span class="muted">NULL</span>` : esc(v)}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div></div>`;
}

// ---------- drawings: the MCD diagram and the MLD ----------

const MODEL = {
  "ÉTUDIANT": ["numEtudiant", "nom", "prénom", "dateNaissance", "adresse", "téléphone", "email"],
  "FILIÈRE": ["codeFilière", "intitulé", "durée", "nbPlaces"],
  "ANNÉE_SCOLAIRE": ["codeAnnée", "libellé", "dateDébut", "dateFin"],
};
const CARRIED = ["dateInscription", "niveau", "statut", "fraisInscription"];
const KEYS = ["numEtudiant", "codeFilière", "codeAnnée"];

function mcdSvg(done) {
  const has = (id) => done.includes(id);
  const box = (name, x, y) => {
    const attrs = MODEL[name], h = 34 + attrs.length * 17;
    if (!has("entites")) return `<rect class="d-empty" x="${x}" y="${y}" width="150" height="${h}" rx="4"/><text class="d-ask" x="${x + 75}" y="${y + h / 2 + 7}">?</text>`;
    return `<rect class="d-box" x="${x}" y="${y}" width="150" height="${h}" rx="4"/><path class="d-line" d="M${x} ${y + 26}h150"/>
      <text class="d-name" x="${x + 75}" y="${y + 18}">${name}</text>
      ${attrs.map((a, i) => `<text class="${i === 0 && has("identifiants") ? "d-key" : "d-attr"}" x="${x + 10}" y="${y + 43 + i * 17}">${a}</text>`).join("")}`;
  };
  const card = (x, y, end) => has("cardinalites") ? `<text class="d-card" x="${x}" y="${y}"${end ? ` text-anchor="end"` : ""}>0,n</text>` : "";
  const asso = !has("ternaire") ? "" : `<path class="d-line" d="M75 153 170 250M265 102 170 250M170 250V352"/>
    <ellipse class="d-asso" cx="170" cy="250" rx="98" ry="60"/><text class="d-name" x="170" y="${has("portees") ? 215 : 255}">INSCRIRE</text>
    ${has("portees") ? CARRIED.map((a, i) => `<text class="d-attr d-mid" x="170" y="${235 + i * 16}">${a}</text>`).join("") : ""}`;
  const label = !has("entites") ? "MCD diagram, empty for now" : `MCD diagram. Entities: ${Object.keys(MODEL).join(", ")}.${has("identifiants") ? ` Identifiers: ${KEYS.join(", ")}.` : ""}${has("ternaire") ? " INSCRIRE links the three entities." : ""}${has("cardinalites") ? " Cardinalities: 0,n on each side." : ""}${has("portees") ? ` INSCRIRE carries ${CARRIED.join(", ")}.` : ""}`;
  return `<svg class="mcd" viewBox="-2 -2 344 460" role="img" aria-label="${esc(label)}" lang="fr">${asso}
    ${box("ÉTUDIANT", 0, 0)}${box("FILIÈRE", 190, 0)}${box("ANNÉE_SCOLAIRE", 95, 352)}${card(80, 176, true)}${card(264, 124)}${card(178, 341)}</svg>`;
}

function mldText(done) {
  const has = (id) => done.includes(id);
  if (!has("tables")) return `<p class="muted">Your tables will appear here.</p>`;
  const rel = (name, attrs, keys) => `<li><strong>${name}</strong> (${attrs.map((a) => {
    const fk = name === "INSCRIPTION" && KEYS.includes(a) && has("etrangeres") ? "#" : "";
    return keys.includes(a) ? `<u>${fk}${a}</u>` : fk + a;
  }).join(", ")})</li>`;
  return `<ul class="mld" lang="fr">${Object.entries(MODEL).map(([n, a]) => rel(n, a, has("cles") ? [a[0]] : [])).join("")}
    ${rel("INSCRIPTION", [...KEYS, ...CARRIED], has("cle-composee") ? KEYS : [])}</ul>
    ${has("references") ? `<ul class="mld mld-refs" lang="fr">${Object.keys(MODEL).map((n, i) => `<li>#${KEYS[i]} fait référence à ${n}(${KEYS[i]})</li>`).join("")}</ul>` : ""}
    ${has("cles") ? `<p class="hint">Underlined = primary key${has("etrangeres") ? ", # = foreign key" : ""}.</p>` : ""}`;
}

// "π{nom}(R)" -> π with "nom" written small and low. ⋈ is a drawing, because some phones have no font for it.
const JOIN = `<svg class="join" viewBox="0 0 20 14" role="img" aria-label="jointure"><path d="M2 1v12L18 1v12z"/></svg>`;
const expr = (s) => esc(s).replace(/\{([^}]*)\}/g, "<sub>$1</sub>").replaceAll("⋈", JOIN);

// ---------- pages ----------

const stepNav = (id) => `<nav class="tabs ws-tabs" aria-label="Workshop steps">${STEPS.map((s, i) => {
  const all = doneCount(s) === s.total;
  return `<a class="tab" href="#/databases/${s.id}"${s.id === id ? ` aria-current="page"` : ""}>${i + 1}. ${s.name}${all ? ` ${icon("check", 14)}<span class="sr-only"> (finished)</span>` : ""}</a>`;
}).join("")}</nav>`;

const viewWorkshop = () => `<section class="container section page narrow">
  <a class="crumb" href="#/subject/DATABASES">${icon("back", 16)} Databases</a>
  <div class="section-head">
    <h1>Database workshop</h1>
    <p class="muted">One case from start to end: the registrations of a BTS centre. Questions are in French, like the exam.</p>
  </div>
  <ol class="ws-steps">${STEPS.map((s, i) => {
    const n = doneCount(s), best = getQuizBest(ACCESS_QUIZ);
    const state = s.id === "access" ? (best === null ? "Not started" : `Best score ${best}%`) : n === s.total ? "Finished" : n ? `${n} of ${s.total} done` : "Not started";
    return `<li><a class="ws-step${n === s.total ? " is-done" : ""}" href="#/databases/${s.id}">
      <span class="res-num">${i + 1}</span><span><strong>${s.name}</strong><span class="muted">${s.text}</span></span><span class="ws-state">${state}</span></a></li>`;
  }).join("")}</ol>
  <h2 class="block-title">The case</h2>
  <div lang="fr" class="prose"><p>Un établissement de formation gère les inscriptions à trois filières BTS : SRI (Systèmes et Réseaux Informatiques), CG (Comptabilité et Gestion) et ELT (Électrotechnique). Chaque filière dure 2 ans et dispose de 30 places.</p>
  <p>Un étudiant peut s'inscrire à une filière pour une année scolaire donnée, en 1ère ou en 2ème année. Chaque inscription a une date, un statut (en attente, validée, refusée) et des frais d'inscription.</p></div>
  <p class="muted ws-invented">The 90 students of the database are invented. They are not real people.</p>
</section>`;

export async function renderWorkshop(app, stepId) {
  const step = STEPS.find((s) => s.id === stepId);
  if (!step) { app.innerHTML = viewWorkshop(); return; }
  const data = JSON.parse(await getText(`data/db/${stepId === "access" ? "access" : "workshop"}.json`));
  app.innerHTML = `<section class="container section page ws-page">
    <a class="crumb" href="#/databases">${icon("back", 16)} Database workshop</a>
    <h1>Step ${STEPS.indexOf(step) + 1}: ${step.name}</h1>
    ${stepNav(stepId)}
    <div id="ws"></div>
    <p class="sr-only" id="ws-live" role="status"></p>
  </section>`;
  const root = document.getElementById("ws");
  if (stepId === "access") {
    root.className = "quiz card";
    // mistakeId "": the mistakes are not saved, because "Review my mistakes" only knows the chapter quizzes
    renderQuiz(root, data, ACCESS_QUIZ, { mistakeId: "", backHref: "#/databases", backLabel: "Database workshop" });
  } else runStep(root, step, data[stepId]);
}

// One step = a list of questions, one on the screen at a time.
function runStep(root, step, tasks) {
  const known = new Set(tasks.map((t) => t.id));
  const saved = getDb(step.id);
  const done = new Set(saved.done.filter((id) => known.has(id))), helped = new Set(saved.helped.filter((id) => known.has(id)));
  const inOrder = step.id === "mcd" || step.id === "mld"; // each answer builds the drawing: no jump forward
  const firstOpen = () => tasks.findIndex((t) => !done.has(t.id));
  let index = Math.max(0, firstOpen()), finished = firstOpen() === -1;
  let picks = {}, message = null, tried = new Set(); // state of the question on the screen
  let studentDb = null, results = "", changed = false;
  const typed = {}; // SQL text of each question, kept while the page is open

  const save = () => { setDb(step.id, { done: [...done], helped: [...helped] }); document.querySelector(".ws-tabs").outerHTML = stepNav(step.id); };
  const say = (text) => { document.getElementById("ws-live").textContent = text; };
  const show = (good, html) => { message = { good, html }; };

  function open(i) {
    index = i; finished = false; picks = {}; message = null; tried = new Set(); results = "";
    draw();
    root.querySelector(".ws-question").focus();
    // back on a solved algebra question: show its table again
    const t = tasks[i];
    if (t.type === "algebra" && done.has(t.id)) {
      showAlgebraResult(t).then(() => { if (tasks[index] === t && !finished) draw(".ws-question"); else results = ""; });
    }
  }

  const dots = () => `<nav class="lab-steps ws-dots" aria-label="Questions">${tasks.map((t, i) => {
    const now = i === index && !finished, ok = done.has(t.id);
    const state = ok ? (helped.has(t.id) ? "done with help" : "done") : "not done";
    return `<button class="lab-dot ${now ? "now" : ok ? (helped.has(t.id) ? "helped" : "done") : ""}" data-go="${i}"${now ? ` aria-current="step"` : ""}
      ${inOrder && !ok && i !== firstOpen() ? "disabled" : ""} aria-label="Question ${t.number || i + 1}, ${state}">${t.number || i + 1}</button>`;
  }).join("")}</nav>`;

  // ----- the four kinds of questions -----

  const body = {
    pick(t, ok) {
      const on = ok ? t.answer : picks.list || [];
      return `<div class="ws-options" role="group" aria-label="Choices" lang="fr">${t.options.map((o) =>
        `<button class="ws-option" data-option="${esc(o)}" aria-pressed="${on.includes(o)}"${ok ? " disabled" : ""}>${on.includes(o) ? icon("check", 16) : ""}${esc(o)}</button>`).join("")}</div>`;
    },
    match(t, ok) {
      return `<div class="ws-rows">${t.rows.map((r, i) => {
        const value = ok ? r.answer : picks[i] || "", wrong = !ok && picks.wrong?.includes(i);
        return `<label class="ws-row${wrong ? " is-wrong" : ""}"><span lang="fr">${esc(r.label)}</span>
          <select data-row="${i}" lang="fr"${ok ? " disabled" : ""}${wrong ? ` aria-invalid="true"` : ""}><option value="">Choose…</option>
          ${(r.options || t.options).map((o) => `<option${o === value ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>${wrong ? `<span class="ws-wrong">wrong</span>` : ""}</label>`;
      }).join("")}</div>`;
    },
    algebra(t, ok) {
      return `${t.given ? `<div class="ws-given" lang="fr">${t.given.map((g) => `<p class="expr">${expr(g)}</p>`).join("")}</div>` : ""}
        <div class="choices" role="group" aria-label="Expressions" lang="fr">${t.choices.map((c, i) => {
          const right = ok && i === t.answer, wrong = tried.has(i);
          return `<button class="choice ${right ? "is-correct" : wrong ? "is-wrong" : ""}" data-expr="${i}"${ok || wrong ? " disabled" : ""}>
            <span class="choice-key">${"ABCD"[i]}</span><span class="expr">${expr(c)}</span>${right ? icon("check", 18) : wrong ? icon("x", 18) : ""}</button>`;
        }).join("")}</div>`;
    },
    sql(t) {
      return `<div class="term ws-term"><div class="term-bar"><strong>base_bts</strong></div>
          <div class="ws-sql"><label class="term-prompt" for="ws-sql">sql&gt;</label>
          <textarea id="ws-sql" rows="6" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" aria-label="SQL command" aria-describedby="ws-keys">${esc(typed[t.id] || "")}</textarea></div></div>
        <p class="hint" id="ws-keys">End with ; and press Enter to run, like in MySQL. Shift + Enter = new line.</p>`;
    },
  };

  const buttons = (t, ok) => {
    const b = (attr, name, text, cls = "btn-ghost") => `<button class="btn ${cls} btn-sm" ${attr}>${name ? `${icon(name, 16)} ` : ""}${text}</button>`;
    const next = ok ? b("data-next", "", `${index + 1 < tasks.length ? "Next question" : "Finish"} ${icon("arrow", 16)}`, "btn-primary") : "";
    if (t.type === "sql") {
      return b("data-run", "terminal", "Run", ok ? "btn-ghost" : "btn-primary") + next + b("data-hint", "quiz", "Hint") + b("data-answer", "info", "Show answer") + b("data-resetdb", "retry", "Reset database");
    }
    if (ok) return next;
    return (t.type === "algebra" ? "" : b("data-check", "check", "Check", "btn-primary")) + (t.hint ? b("data-hint", "quiz", "Hint") : "") + b("data-answer", "info", "Show answer");
  };

  const explain = (t) => `${t.explain ? `<p lang="fr">${esc(t.explain)}</p>` : ""}
    ${t.check ? `<p><span class="ws-tocheck">To check</span> <span lang="fr">${esc(t.check)}</span></p>` : ""}`;

  function draw(focus) {
    const t = tasks[index], ok = done.has(t.id);
    const side = step.id === "mcd" ? mcdSvg([...done]) : step.id === "mld" ? mldText([...done]) : "";
    const main = finished ? `<div class="lab-task lab-done"><strong tabindex="-1" class="ws-question">${icon("check", 20)} Step finished!</strong>
        <p>${tasks.length - helped.size} of ${tasks.length} questions done without help.</p>
        <div class="row-actions"><a class="btn btn-primary btn-sm" href="#/databases/${STEPS[STEPS.indexOf(step) + 1].id}">Go to step ${STEPS.indexOf(step) + 2}: ${STEPS[STEPS.indexOf(step) + 1].name}</a>
        <button class="btn btn-ghost btn-sm" data-restart>${icon("retry", 16)} Start again</button></div></div>`
      : `<div class="ws-head"><span class="lab-label">Question ${t.number || `${index + 1} / ${tasks.length}`}</span>${t.source ? `<span class="lab-section">${icon("book", 14)} Course: <span lang="fr">${esc(t.source)}</span></span>` : ""}</div>
        <h2 class="quiz-question ws-question" tabindex="-1" lang="fr">${esc(t.task)}</h2>
        ${body[t.type](t, ok)}
        <div class="lab-help">${buttons(t, ok)}</div>
        <div class="ws-feedback">${message ? `<div class="feedback ${message.good ? "good" : "bad"}">${message.html}</div>`
          : ok && t.type !== "sql" ? `<div class="feedback good"><strong>${helped.has(t.id) ? "Answer" : "Right answer!"}</strong>${explain(t)}</div>`
          : ok ? `<p class="muted">You already solved this question.</p>` : ""}${results}</div>`;
    root.innerHTML = `${dots()}<div class="ws-layout${side ? " has-side" : ""}"><div class="ws-main">${main}</div>${side ? `<div class="ws-side">${side}</div>` : ""}</div>
      ${step.id === "sql" ? `<details class="ws-tables"><summary>Tables of the database</summary><ul class="mld" lang="fr">
        <li><strong>etudiant</strong> (<u>numEtudiant</u>, nom, prenom, dateNaissance, adresse, telephone, email)</li>
        <li><strong>filiere</strong> (<u>codeFiliere</u>, intitule, duree, nbPlaces)</li>
        <li><strong>annee_scolaire</strong> (<u>codeAnnee</u>, libelle, dateDebut, dateFin)</li>
        <li><strong>inscription</strong> (<u>#numEtudiant</u>, <u>#codeFiliere</u>, <u>#codeAnnee</u>, dateInscription, niveau, statut, fraisInscription)</li></ul></details>` : ""}`;
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
  }

  // ----- answers -----

  function solve(t, withHelp = false) {
    if (withHelp && !done.has(t.id)) helped.add(t.id);
    done.add(t.id);
    save();
  }

  function wrong(text, focus) {
    show(false, `<strong>Not quite.</strong><p>${text}</p>`);
    say(`Not quite. ${text}`);
    draw(focus);
  }

  async function right(t) {
    message = null;
    if (t.type === "algebra") await showAlgebraResult(t);
    draw("[data-next]");
    say(`${helped.has(t.id) ? "Answer." : "Right answer!"} ${t.explain || ""}`);
  }

  function check(t) {
    if (t.type === "pick") {
      const list = picks.list || [];
      const bad = list.filter((x) => !t.answer.includes(x)).length, missing = t.answer.filter((x) => !list.includes(x)).length;
      if (!bad && !missing) { solve(t); return right(t); }
      return wrong([bad && `${bad} wrong choice${bad > 1 ? "s" : ""}`, missing && `${missing} missing`].filter(Boolean).join(", ") + ".", "[data-check]");
    }
    picks.wrong = t.rows.flatMap((r, i) => picks[i] === r.answer ? [] : [i]);
    if (!picks.wrong.length) { solve(t); return right(t); }
    wrong(`${picks.wrong.length} of ${t.rows.length} to correct.`, "[aria-invalid]");
  }

  async function showAlgebraResult(t) {
    try {
      const db = openDb(await loadSqlite());
      results = table(runSql(db, t.sql), "Result") + `<details class="ws-sqlsame"><summary>The same question in SQL</summary><pre class="ws-code" lang="fr">${esc(t.sql)}</pre></details>`;
      db.close();
    } catch (err) {
      console.warn(err);
      results = `<p class="muted">The result table could not be loaded. Check your connection.</p>`;
    }
  }

  async function runStudentSql(t) {
    const sql = root.querySelector("#ws-sql").value;
    typed[t.id] = sql;
    if (!sql.trim()) { root.querySelector("#ws-sql").focus(); return; }
    let lib;
    try { lib = await loadSqlite(); } catch (err) {
      console.warn(err);
      return wrong("The database could not be loaded. Check your connection and try again.", "#ws-sql");
    }
    if (tasks[index] !== t || !root.isConnected) return; // the student already changed the page
    results = "";
    studentDb ||= openDb(lib);
    let got;
    try {
      const before = snapshot(studentDb);
      got = runSql(studentDb, sql);
      changed ||= snapshot(studentDb) !== before;
    } catch (err) {
      show(false, `<strong>SQL error</strong><p><code>${esc(err.message)}</code></p>`);
      say(`SQL error: ${err.message}`);
      return draw("#ws-sql");
    }
    results = got.columns ? table(got, "Your result") : `<p class="ws-caption">${got.changed} row${got.changed === 1 ? "" : "s"} changed.</p>`;
    let problem;
    try { problem = checkSql(lib, t, sql); } catch (err) { problem = `Your command does not work on a new copy of the database: ${err.message}`; }
    if (changed) results += `<p class="hint">Your commands changed this database. “Reset database” brings back the 90 students. Your answers are always checked on a new copy.</p>`;
    if (problem) return wrong(esc(problem), "#ws-sql");
    if (t.showTd) {
      const db = openDb(lib, true);
      const r = runSql(db, sql);
      results += table(t.update ? runSql(db, "SELECT numEtudiant, statut, codeFiliere, codeAnnee FROM inscription") : r, "With the TD example (4 students)");
      db.close();
    }
    solve(t);
    show(true, `<strong>Right answer!</strong>${t.note ? `<p lang="fr">${esc(t.note)}</p>` : ""}`);
    draw("[data-next]");
    say("Right answer!");
  }

  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !root.contains(b)) return;
    const t = tasks[index], d = b.dataset;
    if (t.type === "sql" && root.querySelector("#ws-sql")) typed[t.id] = root.querySelector("#ws-sql").value;
    if ("go" in d) return open(Number(d.go));
    if ("next" in d) {
      if (index + 1 < tasks.length) return open(index + 1);
      const left = firstOpen();
      if (left >= 0) return open(left); // questions skipped before
      finished = true;
      draw(".ws-question");
      return;
    }
    if ("restart" in d) { done.clear(); helped.clear(); save(); return open(0); }
    if ("option" in d) {
      const list = picks.list || [];
      picks.list = list.includes(d.option) ? list.filter((x) => x !== d.option) : [...list, d.option];
      message = null;
      return draw(`[data-option="${CSS.escape(d.option)}"]`);
    }
    if ("expr" in d) {
      const i = Number(d.expr);
      if (i === t.answer) { solve(t); return right(t); }
      tried.add(i);
      return wrong("Read the question again and try another expression.", ".choice:not(:disabled)");
    }
    if ("check" in d) return check(t);
    if ("run" in d) return runStudentSql(t);
    if ("hint" in d) {
      if (!done.has(t.id)) { helped.add(t.id); save(); }
      show(true, `<strong>Hint</strong><p lang="fr">${esc(t.hint)}</p>`);
      say(`Hint: ${t.hint}`);
      return draw("[data-hint]");
    }
    if ("answer" in d) {
      if (t.type !== "sql") { solve(t, true); return right(t); }
      if (!done.has(t.id)) { helped.add(t.id); save(); }
      show(true, `<strong>Answer</strong><pre class="ws-code" lang="fr">${esc(t.sql)}</pre><p>Write it in the terminal and run it to see the result.</p>`);
      say("The answer is under the terminal.");
      return draw("[data-answer]");
    }
    if ("resetdb" in d) {
      studentDb?.close();
      studentDb = null; changed = false; results = "";
      show(true, `<strong>Database reset</strong><p>The 90 students are back.</p>`);
      say("Database reset.");
      return draw("[data-resetdb]");
    }
  });

  root.addEventListener("change", (e) => {
    if (!("row" in e.target.dataset)) return;
    const i = Number(e.target.dataset.row);
    picks[i] = e.target.value;
    if (picks.wrong?.includes(i)) { picks.wrong = picks.wrong.filter((x) => x !== i); message = null; draw(`[data-row="${i}"]`); }
  });

  root.addEventListener("keydown", (e) => {
    if (e.target.id !== "ws-sql" || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    const atEnd = !e.target.value.slice(e.target.selectionEnd).trim();
    if (e.ctrlKey || (atEnd && e.target.value.trim().endsWith(";"))) { e.preventDefault(); runStudentSql(tasks[index]); }
  });

  draw();
}
