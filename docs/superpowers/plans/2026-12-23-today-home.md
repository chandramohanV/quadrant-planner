# Today Home and One-Screen Matrix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open on a Today page across Work and Personal, and make the matrix fit one screen.

**Architecture:** Pure grouping rules in a new `public/today.js`, tested in Node. Its page rendering joins the existing classic scripts
(one shared global scope, `render()` in `public/app.js` redraws `#main`). All styles stay in `public/index.html`.

**Tech Stack:** Plain JavaScript, HTML, CSS; `node --test`. No build step, no dependencies.

**Spec:** docs/superpowers/specs/2026-12-23-today-home-design.md

## Global Constraints

- No dependency, build step, server, migration or MCP change. Only `public/`, `test/`, `README.md`, `docs/`.
- The CSP allows scripts from files only: no inline `<script>` or `on…=` attributes.
- Scripts share one scope: never declare a top-level name twice (test/public-scripts.test.js checks).
- Escape all user text with `esc()`.
- Colour only ever means a quadrant (`--q1`…`--q4` and tints). Light and dark both work; the two dark blocks stay identical.
- Look tasks up by id when an action runs: a refresh replaces the objects every 30 s.
- Breakpoints: phone `max-width:760px`; Today's side matrix from `min-width:1100px`.
- Interface text: plain, short, "matrix" not "board".
- Code style of the file you edit; comments say why, not what. `npm test` passes before each commit.
- Bump `CACHE` in `public/sw.js` by one in every task that changes `public/`.

## Review Focus

- Adding from Today when the current persona has no matrix: goes to the first matrix that exists, or says "Add a matrix first".
- Editing a Personal task from Today while the last persona is Work: its matrix and goal stay selected and are saved unchanged.
- Ticking a task on Today: it stays with Undo for 5 seconds like in the matrix, then leaves; the count drops at once.
- Reload, Back and Forward on `/today` and `/work/q2`; an unknown path opens Today.
- Long titles (120 characters, no spaces) and 30 tasks in a quadrant: no sideways page scroll, no overlap, at 320 px too.

---

### Task 1: Today's grouping rules

**Files:** Create `public/today.js`, `test/today.test.js`. Modify `public/index.html` (load `today.js` after `goals.js`), `public/sw.js` (add to `ASSETS`).

**Interfaces:** Produces global `TodayRules` (same IIFE style as `QuadrantSync`; load it in the test the way test/sync.test.js loads sync.js):
- `groupTasks(tasks, todayIso, statusBeforeDone = () => null) -> {overdue, today, inProgress, makeTimeFor}`, arrays of the given task objects. For a done task `statusBeforeDone(task)` gives its status before the tick, and it is grouped as if still open; null leaves it out.
- `countLeft(groups) -> number`: tasks in overdue + today that are not done.

- [ ] **Step 1: Failing tests** in `test/today.test.js`, today = "2026-12-23":
  - overdue is sorted by date then time; a task dated tomorrow is in no group
  - today: 09:00, 14:00, then untimed by quadrant 1, 2, 4
  - status "doing" or "blocked" without a due date → inProgress; the same dated today → only in today; status "todo" → not in inProgress
  - makeTimeFor: only q 2, no date, saved order; a "doing" q 2 task is only in inProgress
  - done tasks are dropped; a kept done task dated today stays in today and `countLeft` excludes it
  - each task appears at most once over all groups; the input array is not reordered; empty input gives four empty arrays
- [ ] **Step 2:** `node --test test/today.test.js` fails.
- [ ] **Step 3:** Implement `TodayRules`.
- [ ] **Step 4:** Test file passes, then `npm test`.
- [ ] **Step 5:** Commit `feat: rules for the Today page`.

### Task 2: Today page, routes and navigation

**Files:** Modify `public/today.js` (page rendering and events), `public/app.js`, `public/goals.js` (goal choices), `public/index.html`, `public/sw.js`. Test: `test/today.test.js`, browser check.

**Interfaces:**
- Consumes `TodayRules` (Task 1); existing `render`, `checkHTML`, `metaTags`, `taskMenu`, `openEditor(t, presets)`, `showUndo`, `navigate`, `leaving`/`isInMatrix`.
- Produces: view name `"today"`; `renderToday()`; `initTodayEvents()`; `taskRowHTML`-style row in today.js named `todayRowHTML(t)`; `boardOptionsHTML(selectedId, {allPersonas})` in app.js (allPersonas uses one `<optgroup>` per persona); pref `todayPersona` ("" = All, "work", "personal"); an empty `<aside class="todayside">` that Task 3 fills; header `<nav class="viewbar">` holding the four tabs and `#fab`; `.subbar` holding `#boards`, `#otherPersona`, `#doneLog`.

- [ ] **Step 1: Routes.** `parsePath("/today")` → `{persona: null, view: "today"}`, meaning keep the last persona; `pathFor(persona, "today")` → `/today`. `/` and unknown paths replace the address with `/today`. Title on Today: `Quadrant · Today`. Move `VIEW_SEGMENTS`, `pathFor`, `parsePath` to a new `public/routes.js` as global `Routes` (IIFE taking nothing; persona ids from `QuadrantSync.PERSONA_IDS`), loaded after sync.js and added to `ASSETS`, and test in `test/routes.test.js`: every persona/view round-trips, `/today`, `/`→null, `/nope`→null, `/work/goals/x`→null.
- [ ] **Step 2: Navigation.** Tabs Today, Matrix, Goals, All tasks. Phone: `.viewbar` fixed at the bottom (safe-area aware) with + at its right; page has bottom room so the last item clears it, toast sits above it. Wider: in the header row, + beside the tabs, not floating. Current tab has `aria-current="page"`; drop `role="tablist"`. Phone header is one row: logo, persona switch, sync text, theme, ⋯. `.subbar` is one row that scrolls sideways; hidden on Today. Shorten the other-persona text to `Personal: 3 open · 1 due`.
- [ ] **Step 3: Persona filter.** The switch gets an **All** button, visible only on Today. On Today a click sets `S.todayPersona` (and for Work/Personal also the current persona) and re-renders without leaving Today. Elsewhere it navigates as before.
- [ ] **Step 4: Page.** Render the spec's Today section into `#main` as `<div class="todaypage"><section class="todaylist">…</section><aside class="todayside"></aside></div>`; pass `statusBeforeDone(task)` (third parameter of `groupTasks`): the status a just-ticked task had before the tick, or null once its Undo time is over; keep that status beside the timer in the `leaving` map. "Do today" sets the date by task id and offers `showUndo("Moved to today", …)`. "Show all N" expands in place (in memory only). Tasks keep working through the existing `#main` click handler (`data-id`, `data-act`); long-press opens the task menu here too.
- [ ] **Step 5: Add box.** `newTask({boardId, q: 2, title, date: today()})`, `boardId` = current persona's active matrix, else the first matrix, else toast "Add a matrix first". Focus returns to the box. Voice mic as on the other quick-add boxes. The destination line opens the editor with `{title, boardId, q: 2, date}`; + on Today opens the same without a title.
- [ ] **Step 6: Editor across personas.** Opened on Today, the Matrix and Goal lists cover both personas; on other views unchanged.
- [ ] **Step 7:** Browser check at 390x844, 320x568 and 1280x800, light and dark: the groups; add; Do today and Undo; tick and Undo; filter; edit a Personal task while the persona is Work and save (matrix unchanged); reload and Back/Forward; no sideways scroll (`document.documentElement.scrollWidth <= innerWidth`).
- [ ] **Step 8:** `npm test`; commit `feat: Today page as home, with a bottom bar on phones`.

### Task 3: One-screen matrix

**Files:** Modify `public/app.js`, `public/routes.js`, `public/today.js`, `public/index.html`, `public/sw.js`. Test: `test/routes.test.js`, `test/today.test.js`, browser check.

**Interfaces:**
- Consumes `Routes`, `boardOptionsHTML`, `.todayside`, `TodayRules`.
- Produces `Routes.pathFor(persona, "matrix", quad)` → `/work/q1`; `Routes.parsePath("/work/q1")` → `{persona:"work", view:"matrix", quad:1}` (`quad: null` for `/work`; q0, q5 → null); `S.quad` (from the route only, not a saved pref); `tileHTML(q, tasks, {inTodayCount = 0})` in app.js; `TodayRules.tileTitles(tasks, limit = 4) -> {shown, moreCount}`.

- [ ] **Step 1:** Failing tests for the routes above and `tileTitles` (3 tasks → 3, 0; 6 tasks → 4, 2; empty → [], 0); implement; pass.
- [ ] **Step 2: Phone tiles.** At 760 px and narrower `/work` shows four tiles filling the space between the subbar and the bottom bar. A tile is one `<button>` named like "Do first, 3 open. Open list". Titles clamp to two lines, one line when the window is under 720 px high; titles that do not fit are never half cut. Doing/blocked tasks keep their status mark, late ones a late date colour. Very low windows may scroll. Switching on resize works without reload.
- [ ] **Step 3: One quadrant.** `/work/q1` on a phone shows that quadrant's existing section (cards, menu, add box) full width, below "← All quadrants" (goes to `/work`). Wider screens show the normal matrix for that path. Changing persona or matrix returns to four tiles. Quick add stays in the open quadrant.
- [ ] **Step 4: Computer.** The matrix fills the window: equal rows, lists scroll inside, no page scroll at 1280x800 with 10 tasks per quadrant; rows never under 220 px (then the page may scroll).
- [ ] **Step 5: In flight.** One closed line as in the spec, a `<button aria-expanded>` that opens the existing chips; pref `inflightOpen`, default false. On computers it sits at the right end of the subbar's row if that needs no script measuring, else directly below.
- [ ] **Step 6: Beside Today.** From 1100 px fill `.todayside`: a matrix `<select>` (all personas) and four `tileHTML` tiles for the active matrix, leaving out tasks shown in Today's list and saying "+N in Today". Choosing a matrix makes it current (persona too). A tile opens that matrix.
- [ ] **Step 7:** Browser check at 390x844 (all four tiles inside the viewport, `scrollHeight <= innerHeight`), 375x667, 320x568, 1280x800, 1440x900: 0, 3 and 30 tasks per quadrant, 120-character titles, open and Back, drag between quadrants on the computer, dark and light.
- [ ] **Step 8:** `npm test`; commit `feat: the whole matrix on one screen`.

### Task 4: Shorter task form

**Files:** Modify `public/app.js`, `public/index.html`, `public/sw.js`. Test: browser check; a Node test for the summary if it lives in a pure script.

**Interfaces:** Consumes `boardOptionsHTML`. Produces `TodayRules`-independent pure `moreSummary({matrixName, goalTitle, repeatLabel, hasReminder, statusLabel, hasNotes}) -> string` in a new `public/task-form.js` (global `TaskForm`, added to `ASSETS`, tested in `test/task-form.test.js`).

- [ ] **Step 1:** Failing tests: `{matrixName:"Product"}` → `Product`; all set → `Product · Ship v2 · Every day · Reminder · In progress · Notes`; unset parts are skipped. Implement; pass.
- [ ] **Step 2:** Always shown: title, quadrant, date and time. Everything else in `<details id="fMore">`, closed on opening, summary "More options" plus `moreSummary`, updated as fields change. No field, id or rule is lost.
- [ ] **Step 3:** Delete, Cancel, Save in a footer that stays at the bottom of the sheet (sticky, inside `--vv-height`, so the phone keyboard never hides it); Google Calendar and .ics move into More options. All other sheets look as before.
- [ ] **Step 4:** If saving needs a hidden field fixed, More options opens and the field gets focus.
- [ ] **Step 5:** Browser check at 390x844 and 1280x800: Save visible on opening without scrolling; closed form does not scroll at 390x844; every field saves and reloads unchanged; choosing a goal still moves the matrix; repeat still sets a date; Enter in the title saves.
- [ ] **Step 6:** `npm test`; commit `feat: shorter task form with Save always in view`.

### Task 5: Look, access and docs

**Files:** Modify `public/app.js`, `public/goals.js`, `public/today.js`, `public/index.html`, `public/sw.js`, `README.md`. Create `public/icons.js`, `public/fonts/familjen-grotesk-latin.woff2`, `test/contrast.test.js`. Extend `public/fonts/OFL.txt`.

**Interfaces:** Produces global `icon(name) -> svg string` in icons.js (24 px grid, `currentColor`, stroke 2, `aria-hidden="true"`, like the existing SUN_ICON), loaded before every script that uses it.

- [ ] **Step 1:** Failing test `test/contrast.test.js` reading the custom properties from index.html for light and both dark blocks: both dark blocks identical; new `--late` on `--panel` and on `--q1s` ≥ 4.5; `--ink` on each `--q1s`…`--q4s` ≥ 4.5; new `--on-q1`…`--on-q4` badge number on `--q1`…`--q4` ≥ 3. Then add the tokens and use them.
- [ ] **Step 2:** Font: Familjen Grotesk variable, latin subset woff2 from Google Fonts, `font-display:swap`, for the spec's headings only; licence text added to OFL.txt; in `ASSETS`.
- [ ] **Step 3:** Size tokens `--text-s:13px; --text-m:15px; --text-l:18px; --text-xl:22px` and weights 400/600/700 replace the other sizes and weights, except numbers in badges, icons and form inputs on phones (keep at least the current size so iOS does not zoom more than now).
- [ ] **Step 4:** The spec's counts, 1-4 buttons and late dates.
- [ ] **Step 5:** 44 x 44 px tap areas on `(pointer:coarse)`, by padding or a pseudo-element, without overlapping a neighbour's area and without changing the look.
- [ ] **Step 6:** Task titles that open a task are `<button data-act="edit">`, in cards, All tasks, Goals and Today; the rest of the card stays clickable. Long-press on a title must still open the task menu and dragging a card by its title must still work: both ignore only the other buttons. After closing a sheet, focus returns to what opened it if it still exists. Icon-only buttons have an `aria-label`.
- [ ] **Step 7:** Replace interface emoji (📆 🎯 🔁 🔥 🔔 📝 🗑 ⚙ 👤 🗄 ⬇ ⬆ ◐ and those in sheets) by `icon()`; plain toasts lose them. Notification and calendar text on the server stays. "All boards" → "All matrices"; no "board" left in visible text.
- [ ] **Step 8:** README: Today, the phone matrix, In flight, the task form, addresses.
- [ ] **Step 9:** Browser check of every view and sheet, light and dark, 390 and 1280 px; keyboard only: open a task from each view, save, focus returns.
- [ ] **Step 10:** `npm test`; commit `feat: clearer headings, bigger tap areas and keyboard access`.
