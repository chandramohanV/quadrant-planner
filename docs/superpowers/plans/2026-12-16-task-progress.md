# Task progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opt-in task progress (To do / In progress / Blocked / Done) shown inside the Matrix, with an In flight strip, editor support and MCP support.

**Architecture:** Two new task fields (`status`, `blockedReason`) stored as D1 columns, guarded by one rule module
(`src/matrix/status.js`) mirrored in the browser's `public/sync.js`. The app renders a status button in place of the
checkbox for tracked tasks; MCP exposes the field as `progress`.

**Tech Stack:** Cloudflare Worker + D1, plain browser JS (classic scripts), Node's built-in test runner (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-16-task-progress-design.md`

## Global Constraints
- Status values exactly: `""`, `"todo"`, `"doing"`, `"blocked"`, `"done"`. Labels: To do, In progress, Blocked, Done.
- MCP values exactly: `not_tracked`, `todo`, `in_progress`, `blocked`, `done` (field name `progress`).
- Tracked task invariant: `done === (status === "done")`. Repeating tasks: `status === ""`. `blockedReason` is `""`
  unless status is `"blocked"`; at most 200 characters.
- Follow existing patterns and the clean-code rules; no new dependencies; comments say why, in the house style
  (one-line `//` comment above non-obvious functions).
- Knowledge graph rule: run `graphify query "<question>"` before your first grep or source read for a codebase
  question; read raw files only for lines it or an earlier read located. After modifying code run `graphify update .`.
- Never stage `.gitignore`, `.claude/` or `CLAUDE.md` (owner's uncommitted work). Commit by path.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. An old cached app (tasks without `status`) saving → refused with the "out of date" message, statuses kept. (Task 1)
2. Unticking a tracked Done task → becomes To do, not stuck as `status:"done", done:false`. (Task 1 + Task 3)
3. Turning on repeat for a tracked task (editor or `update_task`) → status cleared, not refused into a dead end. (Tasks 2, 3)
4. Blocked reason with HTML (`<img onerror>`) → escaped everywhere it is shown. (Task 3)
5. Moving a tracked task to another matrix or quadrant keeps its status. (Task 3 manual check)

---

### Task 1: Status rule, validation, storage, client mirror

**Files:**
- Create: `src/matrix/status.js`, `migrations/0008_task_status.sql`, `test/matrix/status.test.js`
- Modify: `src/matrix/validate.js` (or a sibling export), `src/matrix/rows.js`, `src/state/validate.js`,
  `src/state/store.js`, `public/sync.js`, `test/sync.test.js`, `test/state/state.test.js`, README (data/MCP notes only
  if it lists task fields)

**Interfaces:**
- Produces (server, `src/matrix/status.js`):
  - `export const STATUSES = ["todo", "doing", "blocked", "done"]`
  - `export const STATUS_LABELS = { todo: "To do", doing: "In progress", blocked: "Blocked", done: "Done" }`
  - `export const MAX_BLOCKED_REASON = 200`
  - `export function setStatus(task, status, reason = "")` → returns a NEW task object (spread) with `status`,
    `done` (= `status === "done"`, or unchanged when `status === ""`), `blockedReason` (trimmed, cut to 200, only when
    blocked, else `""`). Throws `Error` for an unknown status, or for a non-empty status on a repeating task.
  - `export function setDone(task, done)` → new task; tracked: `status` `"done"` when done else `"todo"`, `blockedReason ""`;
    untracked: only `done` changes.
  - `export function statusProblem(task)` → `null` or an error string (`task "<id>" ...`) for: unknown status,
    tracked task with `done !== (status === "done")`, repeating task with a status, reason when not blocked, reason over 200.
  - `TASK_STATUS_FIELDS` (same shape as `TASK_GOAL_FIELDS`): `status` and `blockedReason` with fallback `""`.
  - `TASK_STATUS_COLUMNS = [column("status", "status", ""), column("blocked_reason", "blockedReason", "")]`.
- Produces (browser, `public/sync.js` → `QuadrantSync`): `STATUSES`, `STATUS_LABELS`, `setStatus`, `setDone` with the
  same behaviour; `normalizeData` fills `status` (one of STATUSES or `""`) and `blockedReason` (string) per task.

- [ ] **Step 1: Write failing tests** in `test/matrix/status.test.js`:
  `setStatus` to doing → `{status:"doing", done:false, blockedReason:""}`; to done → `done:true`; to blocked with
  `"  Waiting on key  "` → reason `"Waiting on key"`; to `""` on a done task → `{status:"", done:true}`; on a repeating
  task with `"todo"` throws; unknown `"x"` throws; reason of 250 chars → length 200.
  `setDone(tracked blocked, true)` → `{status:"done", done:true, blockedReason:""}`; `setDone(tracked done, false)` →
  `{status:"todo", done:false}`; `setDone(untracked, true)` → `{status:"", done:true}`.
  `statusProblem` returns a string for each broken rule and `null` for valid tracked and untracked tasks.
  In `test/state/state.test.js`: a body whose task lacks `status` → `{ok:false, error}` matching /out of date/;
  a task with `status:"doing", done:true` → refused; valid tracked task → accepted and kept.
  In `test/sync.test.js`: the browser `setStatus`/`setDone` agree with the server's on the cases above (as the repeat
  agreement test at line ~325 does); `normalizeData` fills `status:""`, `blockedReason:""`.
- [ ] **Step 2:** `npm test` → the new tests FAIL.
- [ ] **Step 3: Implement.** Migration `0008_task_status.sql`:
  `ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT '';` and `... blocked_reason TEXT NOT NULL DEFAULT '';`
  with a one-line comment. In `validateState`: before validating tasks, refuse with `OUT_OF_DATE_APP` when any task is
  an object without an own `status` key (comment: older apps don't send status; saving their copy would wipe it).
  Add `TASK_STATUS_FIELDS` to `TASK_OPTIONAL_FIELDS`, and `statusProblem` to `firstTaskProblem`. Add
  `TASK_STATUS_COLUMNS` to `TASK_COLUMNS` in the store. Mirror in `public/sync.js` and export from `QuadrantSync`.
  Also update test fixtures/helpers that build valid tasks (`TASK_DEFAULTS` in state.test.js and any MCP test helpers)
  so existing tests keep passing with the new required key.
- [ ] **Step 4:** `npm test` → all PASS.
- [ ] **Step 5: Commit** `feat: task progress status in the data model` (by path).

### Task 2: MCP `progress`

**Files:** Modify `src/mcp/views.js`, `src/mcp/matrix-tools.js` (and its tool schemas), `src/mcp/goal-tools.js` only if
`applyRepeatArg` lives there; Test `test/mcp/matrix-tools.test.js`; README MCP tool list line.

**Interfaces:**
- Consumes: `setStatus`, `setDone`, `STATUSES` from `src/matrix/status.js` (Task 1).
- Produces: task view fields `progress` and `blocked_reason`; tool args `progress`, `blocked_reason`; `list_tasks`
  arg `progress` (`tracked`, `todo`, `in_progress`, `blocked`).
- Mapping: `{"": "not_tracked", todo: "todo", doing: "in_progress", blocked: "blocked", done: "done"}` both ways; an
  unknown value fails with `progress must be "not_tracked", "todo", "in_progress", "blocked" or "done"`.

- [ ] **Step 1: Failing tests:** view of a new task has `progress:"not_tracked"`, `blocked_reason:""`;
  `add_task {progress:"in_progress"}` → stored `status:"doing"`; `update_task {progress:"blocked", blocked_reason:"API key"}`
  → view `progress:"blocked"`, `blocked_reason:"API key"`; `update_task {blocked_reason:"x"}` on a blocked task updates
  only the reason; `update_task {progress:"todo"}` on a repeating task → error; `update_task {repeat:"daily"}` on a
  tracked task → succeeds with `progress:"not_tracked"`; `complete_task` on a tracked task → `progress:"done"`,
  `complete_task {done:false}` → `progress:"todo"`; `list_tasks {progress:"blocked"}` returns only blocked tasks;
  `{progress:"tracked"}` returns every task with a status; bad filter value → error.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement**; new tasks get `status:""`, `blockedReason:""`; `completeTask` non-repeat path uses `setDone`;
  `applyRepeatArg` (or updateTask after it) clears status when repeat becomes non-empty. Add the args to the JSON
  schemas with one-line descriptions.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat: progress in the MCP task tools`.

### Task 3: App UI (option C)

**Files:** Modify `public/app.js`, `public/goals.js`, `public/index.html` (CSS + editor markup). Design reference: the
canvas artboard "C · Status inside the matrix" (status icons, Blocked pill, In flight strip).

**Interfaces:**
- Consumes: `QuadrantSync.setStatus(task, status, reason)`, `QuadrantSync.setDone(task, done)`,
  `QuadrantSync.STATUSES`, `QuadrantSync.STATUS_LABELS` (Task 1). Both return new objects: apply with
  `Object.assign(t, ...)` as `toggleDone` already does with `recordSession`.

- [ ] **Step 1: Shared status control.** In `app.js` add `checkHTML(t)`: untracked → the existing
  `<button class="check ..." data-act="toggle" aria-label="Done">`; tracked → `<button class="status s-<status>"
  data-act="status" aria-label="Progress: <label>">` with an inline stroke SVG (hollow ring / half ring / check) or,
  for blocked, a "Blocked" pill. Add `blockedLineHTML(t)` → `<div class="why">` with the escaped reason, or `""`.
  Use both in `cardHTML`, the list `row`, and `goalTaskRowHTML` (goals.js).
- [ ] **Step 2: Status menu.** Wire `data-act="status"` wherever `data-act="toggle"` is handled: open `openMenu`
  with To do, In progress, Blocked…, Done (current marked `✓`). Blocked… → `askText("Blocked because…", t.blockedReason)`
  (cancel = no change; empty = blocked without reason). Apply via `setStatus`, `render()`, short toast.
- [ ] **Step 3: Ticking and ⋯ menu.** `toggleDone` non-repeat path → `Object.assign(t, QuadrantSync.setDone(t, !t.done))`.
  `taskMenu`: "Track progress" (untracked, non-repeating: `setStatus(t, t.done ? "done" : "todo")`) or "Stop tracking"
  (`setStatus(t, "")`), placed after Edit. `newTask()` and every other place that creates a task object (quick add,
  duplicate matrix, goal stage add, default state) sets `status:""`, `blockedReason:""`; the duplicate-matrix copy keeps status.
- [ ] **Step 4: Editor.** Add a "Progress" `<select>` (Not tracked / To do / In progress / Blocked / Done) and a
  "Blocked because" input shown only when Blocked; both hidden when repeat is set, and choosing a repeat sets the select
  to Not tracked. On save apply `setStatus(t, value, reason)` after the repeat field is applied.
- [ ] **Step 5: In flight strip.** In `renderMatrix`, above the quadrant grid: when the active matrix has In progress
  or Blocked tasks, render `<div class="inflight">` with label "In flight", counts "In progress N · Blocked N", and a
  horizontally scrolling row of `<button class="flight" data-id>` chips (status icon, quadrant number badge in
  `--qc`, title, reason for blocked). Click → `openEditor(task)`. Nothing rendered when empty.
- [ ] **Step 6: CSS** in index.html, both themes via existing variables: status ring in `--qc`; Blocked pill
  `--q1` text on `--q1s`, readable (≥4.5:1) in light and dark; `.why` muted 13px; `.inflight` panel `--panel` with
  `--line` border, radius `--r`, chips `--chip`; strip scrolls on phones without a visible scrollbar (as `.boards`).
  Done tracked cards keep the existing `.done` look.
- [ ] **Step 7: Verify.** `npm test` passes. Then run the app locally (README "Run locally": apply migrations
  `--local`, `npx wrangler dev`), sign in with setup key `dev`, and check: track a task, cycle all four statuses, blocked
  reason shows escaped (try `<b>x</b>`), tick/untick a tracked task, Stop tracking, editor Progress select, repeat
  hides it, strip appears/disappears, quadrant move keeps status, light and dark theme. Stop the dev server you started.
- [ ] **Step 8: Commit** `feat: task progress in the matrix, In flight strip and editor`.

### Task 4: Wrap-up (orchestrator)
- [ ] Whole-branch review against the spec; `npm test`; `graphify update .`; commit graph changes.
- [ ] Fast-forward `main`, push (the push deploys via GitHub Actions: tests, D1 migrations, `wrangler deploy`);
  watch the run; if the workflow cannot deploy (no secrets), run `npx wrangler d1 migrations apply quadrant-planner --remote`
  then `npx wrangler deploy`.
