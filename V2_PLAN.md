# BTSPath V2 — plan for Claude Code

V1 = the site as published at commit `bcb7b59` (24 Dec 2026). V2 = same engine, new content, clearer
structure, better phone app, then a new look. **This is not a rewrite: keep vanilla HTML/CSS/JS, no framework.**

## How to work (read first, every session)
**Mode: build everything in one go, then the owner reviews it on localhost.** (His decision, 25 Dec 2026.)
- Read `CLAUDE.md` first. Its hard rules still apply, above all: never modify, rename, move or delete files in `resources/`.
- Do phases 1 → 5, then the tests of phase 6 (steps 1–3). Do not wait for an "ok" between phases. The owner's answers are below.
- **Never push, never merge, never touch `main`.** Local commits on `v2` only, one per phase, so one phase can be undone alone.
- **Never commit the three `resources/*-EXAM NATIONAL/` folders** and never use `git add .` or `git add -A`: the GitHub repo is
  public. They stay on this PC and still work on localhost.
- Do the **Adam does** tasks yourself. He is a beginner: add a short comment in simple English where the code is not obvious.
- After each phase: test it, tick it below, update `CLAUDE.md`. If a session stops (usage limit), the next one continues at the
  first unticked phase.
- Bump `VERSION` in `sw.js` when `assets/` or `data/` change.
- At the end: start `python -m http.server 8000`, give the link, and write a list of max 15 lines: what changed, what to look at, what is not finished.

## The owner's answers (do not ask again)
- Name: stays BTSPath. Interface: English. Course content, quizzes and exams: French.
- Quizzes: keep all existing ones exactly as they are. Do **not** create new quizzes or terminals in V2.
- Design: use the direction in Phase 5 directly. No separate test page and no approval step; he judges the result on localhost.
- `Linux_2026_Enonce.pdf` is an exam (énoncé). There are no loose files in `LINUX-EXAM NATIONAL/` any more.
- Request page: no form exists yet, so hide its links (keep the code and the route).
- NETWORK S1 chapter titles: take them from the title in the extracted text. If the text is unclear, keep "Chapitre N". List them in the final summary.

## Do not break (students already have data saved)
- localStorage key `btspath:v1` in `store.js`: do not rename it, or everyone loses their progress.
- Existing resource ids, quiz ids, lab ids, and subject ids `NETWORK`, `LINUX`, `SEP`. Change the *displayed* names only.
- Existing quiz questions and answers: do not change them (owner's decision). Only the interface around them changes.
- Existing links: `#/subject/…`, `#/quiz/…`, `#/lab/…`, `#/exam/…` (mock exam), `#/plan`, `#/tools`.

## Progress
- [x] Phase 0 — Freeze V1
- [x] Phase 1 — Network S4
- [x] Phase 2 — National exams
- [x] Phase 3 — Menu, English, phone layout
- [x] Phase 4 — PWA for phones
- [x] Phase 5 — Rebranding
- [ ] Phase 6 — Test and publish V2 (steps 1–4 done; steps 5–6 wait for the owner)

---

## Phase 0 — Freeze V1
Goal: V1 can always be recovered, and V2 work cannot touch the live site.
1. Run `git status` and show it. Known state: one deleted and one new `Révision GNU_Linux…html`, plus new folders in
   `resources/`. Do not commit the `Révision…` files; ask the owner what he wants for them.
2. **Adam does:** `git tag -a v1.0 -m "BTSPath V1" bcb7b59`, then `git switch -c v2`.
   Explain first: a tag is a fixed name on one commit; a branch is a separate line of work.
3. With his yes: `git push origin v1.0` and `git push -u origin v2`. Neither publishes the site (the workflow only runs on `main`).
4. Add one line to `CLAUDE.md`: "V2 work follows `V2_PLAN.md`".

Done when: `git tag` shows `v1.0`, `git branch` shows `* v2`.

## Phase 1 — Network S4
The 7 PPTX files are already in `resources/NETWORK/S4`.
1. **Adam does:** `python tools/build_manifest.py`. Expected: 110 resources (103 + 7), NETWORK 36.
2. Check the labels (Ch1, 2, 3, 6, 7 start with `S34_`; Ch4, 5 with `S35_`). Known typo in two file names:
   "contôles". Fix the *label* with `LABEL_OVERRIDES`, never the file.
3. Check that the S4 filter, search and planner show the new chapters.
4. Commit.

S4 quizzes are a separate job (see "After V2").

## Phase 2 — National exams
Files: `resources/<LINUX|NETWORK|SEP>-EXAM NATIONAL/{Enonces,Corriges}/<Linux|Reseaux|SEP>_<year>_<Enonce|Corrige>.pdf` (58 files).

1. `tools/build_exams.py` (new, same style as `build_manifest.py`) writes `data/exams.json`:
   one entry per subject + year, with `enonce` and `corrige` = `{path, sizeBytes}` or `null`. URL-quote the paths.
   - Known gaps, show them honestly as "Not available": Réseaux 2019 énoncé, Linux 2025 énoncé, SEP 2025 énoncé, Linux 2026 corrigé.
2. New page `#/examens` and `#/examens/<SUBJECT>` in `app.js`. **Not `#/exam`**: that is the mock exam.
   - Interface text in English. Tabs per subject, newest year first. One row per year, two separate buttons: "Exam" and "Solution".
   - A small "Done" checkbox per exam, saved in `store.js` under a new field, included in export/reset.
   - Label the corrigé clearly so nobody opens it by mistake before trying the exam.
3. Add exams to the Ctrl+K search. Add `data/exams.json` to `SHELL` in `sw.js`.
4. Small line on the page: source of the files (hhcours.com, national exam centre).
5. **Adam does:** write the code that sorts the years from newest to oldest.

Done when: each subject shows its years, every button opens the right PDF, missing files have no broken button.

## Phase 3 — Menu, English, phone layout
1. New menu, same 5 items on desktop and in the phone bottom bar: **Home · Courses · Quizzes · Exams · Planner**.
   - `#/cours` = new page with the 3 subject cards. `#/subject/…` keeps working and highlights "Courses".
   - Tools and About move to the footer; Tools is also linked from the Networking page and the home page.
2. Fix the header: between 900 px and about 1250 px it overflows (page scrolls sideways, theme button is cut, the last link wraps).
   Test at 360, 390, 768, 900, 1024, 1280 px: no sideways scroll anywhere.
3. English everywhere in the interface (owner's decision; it replaces "UI text is French" in `CLAUDE.md`, update that line):
   menus, buttons, messages, page titles, `aria-label`s, quiz/terminal/calculator interface, `manifest.webmanifest`,
   `<html lang="en">`, dates and sizes (KB/MB). Subjects shown as "Networking", "Linux", "Windows (SEP)".
   **Keep in French:** course files, chapter titles, quiz questions and answers, terminal tasks, exam PDFs. The national
   exam is in French, so students must practise the French terms. Put `lang="fr"` on that content.
   Work file by file (`app.js`, `quiz.js`, `terminal.js`, `subnet.js`, `store.js`, `index.html`), then search for leftover French.
4. NETWORK S1 "Chapitre 1…7" have no title. Read them from the extracted text and add them to `LABEL_OVERRIDES`.
5. `config.js` has no form link and no email, so the "Request a resource" page goes nowhere. Hide its links.
6. **Adam does:** change the labels in the `NAV` array.

## Phase 4 — PWA for phones
Already there: manifest, icons, service worker, offline mode, "Installer" button (renamed "Install" in Phase 3) (Chrome/Edge). Improve it:
1. **Bug to fix first:** `sw.js` deletes the `FILES` cache at every `VERSION` change, so students lose their offline PDFs
   at each update. Give it a fixed name (`btspath-files`) and keep it in `activate`. Explain `VERSION` vs the files cache.
2. Manifest: add `id`, `categories`, `shortcuts` (Quizzes, Exams, Planner) and `screenshots`. Split the icons: separate
   `any` and `maskable` files (now `any maskable`, so Android may crop the logo).
3. iPhone never shows the install button (Safari has no install event). Add a small, closable help card on iOS only:
   "Share → Add to Home Screen". Hide it when already installed (`display-mode: standalone`).
4. "New version available — Reload" message instead of a silent update; never reload during a quiz.
5. "Keep offline" button per exam/chapter, with a check when saved, plus total space used and a "Free up space" button.
   Quiz questions of a subject can be saved the same way (today only opened quizzes work offline).
6. Phone details: safe areas (`env(safe-area-inset-*)`), touch targets of at least 44 px, no zoom on inputs (16 px text).
7. PPTX is a problem on phones (all SEP except one file, and Network S4): many phones cannot open it in the browser.
   Do not solve it here; tell the owner and propose PDF copies as a later job.
8. **Adam does:** write one of the `shortcuts` in the manifest.

Testing: a service worker needs HTTPS or `localhost`, so opening the PC's IP address on a phone will **not** test the PWA.
Use Edge DevTools → Application on the PC, then test on a real phone after publishing.

## Phase 5 — Rebranding
Do this only when phases 1–4 are done: the design must fit the real content. The owner has no design idea of his own and
delegated the direction. Name stays **BTSPath** unless he says otherwise. If he gives a site he likes, use it for ideas
(spacing, structure), never copy its design, texts or images.

### Direction: "the exam sheet"
Students spend two years on ruled paper with a blue pen, and corrections come back in red. The site uses that world.
- **Signature:** the French school paper (Seyès ruling: fine horizontal lines + one red margin line) behind the home page header
  and the exam pages only. Very light. Never behind long text, quizzes or lists.
- **Colours have a meaning:** blue pen = action, red pen = solutions and mistakes only, yellow highlighter = where you are now.

| Variable | Light | Dark |
|---|---|---|
| `--bg` | `#FFFFFF` | `#0F1626` |
| `--surface-2` | `#F1F4FB` | `#1A2439` |
| `--text` | `#141B34` | `#E9EEFA` |
| `--primary` (blue pen) | `#2340C8` | `#93A8FF` |
| solution / error (red pen) | `#C2182F` | `#FF8A94` |
| highlighter (background only, dark text on it) | `#FFE75A` | `#FFE75A` |
| ruling lines | `#D5DCF2` | `#24304A` |

- **Type:** headings "Bricolage Grotesque", text "Atkinson Hyperlegible" (made for easy reading), commands and IP addresses
  "JetBrains Mono". Check that accents (é, è, ç, œ) look right.
- **Shape:** flat, thin lines, small corners (6 px). Fewer cards and pills than V1, almost no shadows. Lists look like lines on a sheet.
- **Avoid:** gradients, glow, big statistics in the header, emoji as icons, a decoration that has no meaning.
- **Logo:** keep the V1 idea (steps going up to a point), redrawn as one pen stroke.

### Home page
Says in 3 seconds what this is: BTS SRI in Morocco, courses + quizzes + national exams with solutions.
Order: headline and main button (new visitor: "Choose a subject"; returning: "Continue: <last chapter>") → exam countdown/planner
→ latest national exams → the 3 subjects with progress → tools. Progress ring only when there is progress.

### Steps
1. Apply through the variables at the top of `style.css`, then page by page: home, exams, courses, quiz, terminal, planner.
2. Regenerate `logo.svg`, all icons and `theme-color`.
3. Check contrast (at least 4.5:1), visible keyboard focus, reduced motion.
4. No personal name, no ®, no claim of official affiliation.
5. **Adam does:** change the colour variables and see what moves.

## Phase 6 — Test and publish V2
1. Check every page in light/dark, at 360 px and 1280 px; no console errors; no broken links to `resources/`.
2. Test upgrading: open V1, save some progress, switch to V2 → progress, quiz scores and streak must still be there.
3. Test offline: open a page and an exam, cut the network, reload.
**STOP HERE. The owner looks at localhost first. Steps 4–6 only when he asks for them in a new message.**
4. Owner confirms he is allowed to publish the exam PDFs downloaded from hhcours.com.
5. With his clear yes: merge `v2` into `main` with `git merge --no-ff v2`, push, wait for the deploy, check the live site and a real phone.
6. Tag `v2.0`.

If V2 is broken online: `git revert -m 1 <merge commit>` on `main`, then push. V1 comes back.

## After V2 (separate jobs)
- NETWORK S4 quizzes, one chapter at a time, with the "do chapter X" workflow in `CLAUDE.md`.
- PDF copies of the PPTX courses for phones.
- OCR for the scanned LINUX chapters.
