# Recently Deleted Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every deleted task, stage, goal or matrix is kept for 30 days and can be restored one at a time from the app or the AI assistant.

**Architecture:** `saveState` loads the previous state, a pure `findDeletions(before, after, now)` lists what disappeared, and the entries are written to a `deleted_items` table in the same D1 batch. A pure `restoreEntry(state, entry)` puts one entry back; the API and an MCP tool save the result like any other change, and the save drops entries whose item is present again.

**Tech Stack:** Cloudflare Workers + D1, plain JS modules, `node --test`, vanilla JS front end in `public/`.

**Spec:** `docs/superpowers/specs/2026-12-02-recently-deleted-design.md`

## Global Constraints

- Keep for **30 days** (`KEEP_DELETED_MS = 30 * 24 * 3600 * 1000`), purged by the daily `0 3 * * *` cron.
- Entry kinds: `matrix`, `goal`, `stage`, `task`. One `task` entry per task.
- Recording deletions is part of the save batch: one transaction, never a half-save.
- Every file starts with a one-line purpose comment; no new dependencies.
- Copy: menu "🗑 Recently deleted"; empty state "Nothing deleted in the last 30 days."; confirm suffix "You can restore it from Recently deleted for 30 days."; stage refusal "Restore the goal “X” first".

## Review Focus

- A task deleted and brought back with the undo toast after it was already saved: its entry disappears (returned rule). Test in Task 3.
- A matrix deleted after one of its goals was deleted earlier: restoring that goal later goes to the first matrix with a note, and its tasks follow. Test in Task 2.
- Restoring an entry twice (double click, or two devices): the second call is a 404, nothing is duplicated. Test in Task 4.
- A save that only moves a task between matrices records nothing. Test in Task 1.
- Restore while this device still has unsaved edits: the app waits for the save first, so the edits are not lost. Covered by the app flow in Task 6 (manual check).

---

### Task 1: Detect deletions (pure)

**Files:**
- Create: `src/deleted/detect.js`
- Test: `test/deleted/detect.test.js`

**Interfaces:**
- Produces: `findDeletions(before, after, now) -> Array<{kind, itemId, title, deletedAt, payload}>`, payloads:
  - matrix `{board, position, tasks, goals}`
  - goal `{goal, position, tasks, links: [{taskId, stageId}]}`
  - stage `{goalId, goalTitle, stage, position, taskIds}`
  - task `{task, position, boardName}`
- Produces: `returnedItemIds(state) -> Set<string>` of every board, goal, stage and task id in a state.
- Produces: `describeEntry(entry) -> string` detail: matrix "3 tasks, 1 goal"; goal "2 stages, 3 tasks" (tasks + links); stage "in “Goal” · 2 tasks"; task "in “Matrix”". Uses singular for 1.

- [ ] **Step 1: Write failing tests** (`before`/`after` built from small fixtures):
  - nothing removed → `[]`; task moved to another board → `[]`.
  - one task removed → one `task` entry, `itemId` = task id, `title` = task title, `payload.position` = its index, `boardName`.
  - matrix removed with its 2 tasks and 1 goal → exactly one `matrix` entry containing both tasks and the goal; no separate task/goal entries.
  - goal removed, its tasks kept (unlinked) → `goal` entry with `links` of those tasks and their old `stageId`, `tasks: []`.
  - goal removed together with one of its tasks → that task inside `payload.tasks`, not a separate entry.
  - stage removed → `stage` entry with `goalTitle` and `taskIds`.
  - every entry's `deletedAt` equals `now`.
  - `describeEntry` strings for each kind.
- [ ] **Step 2:** `npm test` → new tests FAIL (module missing).
- [ ] **Step 3:** Implement. Order of detection: matrices, then goals whose board survives, then stages of surviving goals, then tasks not already inside an entry.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: detect deleted tasks, stages, goals and matrices`.

### Task 2: Restore one entry (pure)

**Files:**
- Create: `src/deleted/restore.js`
- Test: `test/deleted/restore.test.js`

**Interfaces:**
- Consumes: entry shape from Task 1.
- Produces: `restoreEntry(state, entry) -> {ok: true, state, note: string} | {ok: false, error: string}`. `note` is `""` unless the item had to go somewhere else: `Put in “Work” because its matrix was deleted`.

- [ ] **Step 1: Write failing tests:**
  - task: back at its old position; matrix gone → first matrix + note; goal gone → `goalId: ""`, `stageId: ""`; stage gone → `stageId: ""`.
  - no matrices at all → `{ok: false, error: "Add a matrix first"}`.
  - matrix: board, tasks and goals back; an id already present is skipped (not duplicated).
  - goal: back with stages; `links` re-applied only to tasks that exist, have no goal and are in the goal's matrix; matrix gone → first matrix, note, its restored tasks get that `boardId`, links only to tasks in that matrix.
  - stage: goal gone → `{ok: false, error: "Restore the goal “Learn Spanish” first"}`; otherwise inserted at position, tasks in `taskIds` still in that goal with no stage move back.
  - output of each passes `validateState`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement with a shared `insertAt(list, item, position)` (clamps) and a `fitGoalLinks(task, goals)` that clears links that no longer fit.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: restore one deleted item into the planner`.

### Task 3: Store, migration and saveState integration

**Files:**
- Create: `migrations/0007_deleted_items.sql`, `src/deleted/store.js`
- Modify: `src/state/store.js` (`saveState`), `src/worker.js` (daily cron), `test/helpers/fake-d1.js` only if needed
- Test: `test/deleted/store.test.js`, `test/state/state.test.js`

**Interfaces:**
- Consumes: `findDeletions`, `returnedItemIds` (Task 1).
- Produces in `src/deleted/store.js`:
  - `listDeleted(db) -> Promise<Array<{id, kind, itemId, title, deletedAt, payload}>>` newest first, payload parsed.
  - `deletedChangeStatements(db, {before, after, existing, now, newId}) -> Statement[]`: inserts for `findDeletions` + `DELETE FROM deleted_items WHERE id = ?` for existing entries whose `itemId` is in `returnedItemIds(after)`.
  - `purgeDeleted(db, before: number) -> Promise<void>`: `DELETE FROM deleted_items WHERE deleted_at < ?`.
  - `KEEP_DELETED_MS`.
- Changes: `saveState(db, state, expectedRev, { now = Date.now(), newId = () => crypto.randomUUID() } = {})` loads the previous state and existing entries, and appends `deletedChangeStatements` to the end of its batch (after the inserts, so existing batch-order tests hold).
- Migration columns: `id TEXT PRIMARY KEY, kind TEXT NOT NULL, item_id TEXT NOT NULL, title TEXT NOT NULL, deleted_at INTEGER NOT NULL, payload TEXT NOT NULL`, plus `CREATE INDEX deleted_items_deleted_at ON deleted_items(deleted_at)`.

- [ ] **Step 1: Write failing tests:**
  - `saveState` removing a task from a fake D1 with that task → the batch ends with an `INSERT INTO deleted_items` whose args hold kind `task`, the task id, title, `now`, and JSON payload.
  - `saveState` whose new state contains the `itemId` of an existing entry → batch contains `DELETE FROM deleted_items WHERE id = ?` with that entry id (Review Focus: undo after save).
  - stale revision still writes nothing.
  - `listDeleted` parses payload and sorts newest first.
  - `purgeDeleted` runs one delete with the cutoff.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement; in `worker.js` the daily cron runs `purgeDeleted(env.DB, now - KEEP_DELETED_MS)` and then the backup (purge also runs when no bucket is bound).
- [ ] **Step 4:** `npm test` → PASS (all existing tests too).
- [ ] **Step 5:** Commit `feat: keep deleted items for 30 days in D1`.

### Task 4: API routes

**Files:**
- Create: `src/deleted/api.js`
- Modify: `src/worker.js` (route `/api/deleted` and below)
- Test: `test/deleted/api.test.js` (through `worker.fetch` with the fake D1)

**Interfaces:**
- Consumes: `listDeleted`, `describeEntry`, `restoreEntry`, `validateState`, `loadState`, `saveState`.
- Produces: `handleDeletedApi(request, pathname, { db, now }) -> Promise<Response>`:
  - `GET /api/deleted` → `{items: [{id, kind, title, deletedAt, detail}]}`.
  - `POST /api/deleted/:id/restore` → `{rev, boards, tasks, goals, note}`; unknown id 404 `"Not in Recently deleted any more"`; refused 409 `{error}`; invalid result 409 with the validation error; revision conflict → reload and retry once, then 409 `"Changed on another device; try again"`. Other methods 405.

- [ ] **Step 1: Write failing tests:** list shape and order; restore a task entry → 200 with the task in `tasks`, one batch saved; restore unknown id → 404; stage entry whose goal is gone → 409 with the message; second restore of the same entry after the save (fake table updated to drop it) → 404; unauthenticated → 401.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement and route in `handleApi` with `isUnder(pathname, "/api/deleted")`; update the worker header comment.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: list and restore deleted items over the API`.

### Task 5: MCP tools

**Files:**
- Create: `src/mcp/deleted-tools.js`
- Modify: `src/mcp/tools.js` (add `DELETED_TOOLS`, expose `usesDeleted`), `src/mcp/server.js` (load `deps.store.listDeleted()` into the context when the tool has `usesDeleted`), `src/worker.js` (`mcpDeps.store.listDeleted`), `src/mcp/matrix-tools.js` (`delete_task` description: "Delete a task. It can be restored with restore_deleted for 30 days.")
- Test: `test/mcp/deleted-tools.test.js`, `test/mcp/server.test.js`

**Interfaces:**
- Consumes: ctx gains `deleted: Array<entry>` for tools with `usesDeleted: true`.
- Produces: `list_deleted {}` → `{items: [{id, kind, title, deletedAt (ISO), detail}]}`; `restore_deleted {id}` (write) → state from `restoreEntry`, result `{restored: title, kind, note}`; unknown id → tool error `No deleted item with id "x". Use list_deleted to find ids.`; refusal → its error.

- [ ] **Step 1: Write failing tests** for both tools via `runTool` with a `deleted` list in ctx, and one `server.test.js` call that the context receives `listDeleted()` results.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: list_deleted and restore_deleted MCP tools`.

### Task 6: App screen and copy

**Files:**
- Modify: `public/app.js` (⋯ menu item, `openDeleted()` sheet, `restoreDeleted(id)`, matrix confirm copy), `public/goals.js` (goal and stage confirm copy), `public/sw.js` (bump cache name so clients get the new files)

**Interfaces:**
- Consumes: `GET /api/deleted`, `POST /api/deleted/:id/restore` via `requestOrToast`; `applyRemote(remote)`; `sync.isDirty()`.

- [ ] **Step 1:** Add the ⋯ menu item and `openDeleted()`: sheet "Recently deleted", rows with kind icon (🗂 matrix, 🎯 goal, 🪜 stage, ✅ task), escaped title, relative age ("today", "yesterday", "N days ago"), detail, Restore button; empty state copy from Global Constraints.
- [ ] **Step 2:** `restoreDeleted(id)`: wait until `!sync.isDirty()` (poll every 200 ms, give up after 10 s with toast "Still saving; try again in a moment"), POST, `applyRemote`, `render()`, toast note or "Restored", reopen the list.
- [ ] **Step 3:** Append the confirm suffix to the matrix, goal and stage delete messages.
- [ ] **Step 4:** Run the app locally (`npx wrangler dev`) and check: delete a task, open Recently deleted, restore it; delete a goal and restore it with its tasks re-linked.
- [ ] **Step 5:** Commit `feat: Recently deleted screen in the app`.

### Task 7: Docs, checks, ship

**Files:** Modify `README.md` (feature line + MCP tool list).

- [ ] **Step 1:** Update README.
- [ ] **Step 2:** `npm test` → all pass.
- [ ] **Step 3:** Commit, `git push origin main`; GitHub Actions applies migration 0007 and deploys. Watch the run with `gh run watch` and confirm success.
