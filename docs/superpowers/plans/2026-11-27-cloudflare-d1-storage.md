# Cloudflare D1 Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move matrices and tasks out of localStorage into Cloudflare D1, behind a password-protected Worker API.

**Architecture:** A Worker (`src/`) handles `/api/*` and is the only thing that touches D1. Everything else is served
as static assets. The page (`public/`) loads state from the API and pushes changes back, debounced. UI preferences
stay in localStorage.

**Tech Stack:** Cloudflare Workers, D1, static assets, Wrangler. Plain ES modules with no npm dependencies. Tests use
`node --test`.

**Spec:** `docs/superpowers/specs/2026-11-27-cloudflare-d1-storage-design.md`

## Global Constraints
- No build step and no runtime npm dependencies (README promise). Wrangler is used only through `npx`.
- Secret name: `APP_PASSWORD`. D1 binding: `DB`. Database name: `quadrant-planner`.
- Auth header: `Authorization: Bearer <password>`. The comparison must be constant-time.
- Only `/api/*` runs the Worker first (`assets.run_worker_first: ["/api/*"]`).
- The service worker never caches `/api/*`.
- Save debounce is about 600 ms. Push only when boards or tasks actually changed.

## Review Focus
1. Wrong password saved on a device → the API returns 401, the app clears it and shows the login screen again, and
   nothing is overwritten. (Task 2: `401 clears password` check; Task 1: `rejects wrong password` test.)
2. A save fails mid-edit (offline or a 5xx) → the status shows "Not saved", the app retries, and local edits are kept
   in memory. (Task 2 manual check with the network offline.)
3. The tab regains focus while a save is still pending → the re-fetch must not throw away unsaved edits. Skip the
   re-fetch while dirty. (Task 2 check.)
4. Malformed or oversized PUT body (missing arrays, wrong types, over 1 MB) → 400 or 413, and the DB is untouched.
   (Task 1 `validateState` tests.)
5. A first login on a second device whose localStorage has old demo data, while the server already has data → the
   server wins, and nothing is uploaded. (Task 2 migration rule: upload only if the server is empty.)

---

### Task 1: Worker API, schema and config

**Files:**
- Create: `src/worker.js` (routing and responses), `src/auth.js`, `src/state.js` (validation, row mapping, D1 I/O),
  `migrations/0001_init.sql`, `test/auth.test.js`, `test/state.test.js`, `package.json` (only `"type":"module"` and a
  `"test": "node --test"` script, with no dependencies)
- Modify: `wrangler.jsonc` (add `main: "src/worker.js"`, a `d1_databases` binding `DB`, and `run_worker_first`), and
  `.gitignore` (add `.wrangler/` and `.dev.vars`)

**Interfaces:**
- Produces HTTP: `GET /api/state` → `200 {boards:[{id,name}], tasks:[{id,boardId,q,title,notes,date,time,dur,done,created}]}`.
  `PUT /api/state` with the same body → `204`. Responses are `401` on bad auth, `400` on an invalid body, `413` if the
  body is over 1 MB, and `404` for any other `/api` path.
- `isAuthorized(request: Request, secret: string): Promise<boolean>`. It SHA-256 hashes both sides and does a
  constant-time byte compare. It returns false if the secret is empty.
- `validateState(body: unknown): {ok:true, state} | {ok:false, error:string}`
- `loadState(db): Promise<State>` orders rows by `position`. `saveState(db, state): Promise<void>` runs one
  `db.batch([...])` that deletes all rows and inserts the new ones, with `position` set to each row's array index and
  `done` stored as 0/1.

- [ ] **Step 1: Write failing tests**
  - `test/auth.test.js`: `accepts correct bearer`, `rejects wrong password`, `rejects missing header`,
    `rejects when secret empty`.
  - `test/state.test.js`: `validateState` accepts a valid state. It rejects a non-array `boards`, a task with
    `q` outside 1–4, a task whose `boardId` isn't in `boards`, and a non-string `title`. `saveState` with a fake db (it
    records the statements passed to `batch`) issues one `batch` call starting with two DELETEs, followed by one
    INSERT per board and per task. `loadState` maps `done` 1→true and `board_id`→`boardId`.
- [ ] **Step 2:** `npm test` → FAIL (modules missing).
- [ ] **Step 3:** Implement `src/auth.js`, `src/state.js`, `src/worker.js`, and the migration (tables exactly as the
  spec lists them). The Worker passes non-`/api` requests to `env.ASSETS.fetch(request)`. It checks
  `Content-Length`, then the actual body length, against 1 MB.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Local smoke.** Set a placeholder `database_id`, then run
  `npx wrangler d1 migrations apply quadrant-planner --local`. Write `.dev.vars` with `APP_PASSWORD=dev`, then run
  `npx wrangler dev` and curl:
  `GET /api/state` with no auth → 401. `PUT` with `Bearer dev` and a valid body → 204. `GET` → the same body.
  `GET /` → the HTML page.
- [ ] **Step 6:** Commit `feat: Worker API with D1 storage and password auth`.

### Task 2: App loads from and saves to the API

**Files:**
- Create: `public/sync.js`, a classic script defining the global `Sync`
- Modify: `public/index.html` (state load/save at lines 172-192, a login overlay, a save-status element, and the
  import handler around line 451), and `public/sw.js` (cache `quadrant-v2`, add `sync.js` to `ASSETS`, and skip
  requests whose URL path starts with `/api/`)

**Interfaces:**
- Consumes: the HTTP API from Task 1.
- `Sync.password()` / `Sync.setPassword(p)` / `Sync.clearPassword()` use the localStorage key `quadrant-password`.
- `Sync.fetchState(): Promise<{boards,tasks}>` throws `Sync.Unauthorized` on 401.
- `Sync.schedulePush(data: {boards,tasks}, onStatus: (s:"saving"|"saved"|"error") => void)` debounces about 600 ms
  and retries every 5 s on error. `Sync.isDirty(): boolean`.
- UI prefs are kept under the localStorage key `quadrant-prefs`: `{active, view, listBoard, listStatus, listSort}`.

- [ ] **Step 1:** Split `S` into the data part (`boards`, `tasks`) and the prefs part. `save()` writes the prefs to
  localStorage. It compares `JSON.stringify({boards,tasks})` with the last synced snapshot and calls
  `Sync.schedulePush` only when they differ.
- [ ] **Step 2: Startup.** With no password, show the login overlay (a password field and an "Open" button). Then
  call `fetchState`. On `Unauthorized`, clear the password and show the overlay with "Wrong password". If the server
  has no boards: upload the old `quadrant-planner-v1` blob's boards and tasks when it has any, otherwise upload
  `defaultState()`. Then delete the `quadrant-planner-v1` key.
- [ ] **Step 3:** Show the save status in the header ("Saving…", "Saved", "Not saved — retrying"). On
  `visibilitychange` to visible, re-fetch unless `Sync.isDirty()`.
- [ ] **Step 4:** Make import replace `boards`/`tasks` and push. Export stays as it is.
- [ ] **Step 5: Manual check** against `wrangler dev`:
  - The wrong password shows the error.
  - Adding a task survives a reload.
  - A second browser profile sees the task.
  - With DevTools offline, an edit shows "Not saved"; going back online changes it to "Saved".
  - The `quadrant-planner-v1` key is gone after the first login.
- [ ] **Step 6:** Commit `feat: load and save tasks through the D1 API`.

### Task 3: Deploy

**Files:**
- Modify: `wrangler.jsonc` (the real `database_id`), `.github/workflows/deploy.yml` (add a
  `d1 migrations apply quadrant-planner --remote` command before `deploy`), and `README.md` (data now lives in D1,
  plus the setup commands)

- [ ] **Step 1:** Run `npx wrangler d1 create quadrant-planner` and copy the id into `wrangler.jsonc`.
- [ ] **Step 2:** Run `npx wrangler d1 migrations apply quadrant-planner --remote` → it applies `0001_init.sql`.
- [ ] **Step 3:** Run `npx wrangler deploy`. Until the secret exists, the API answers 401 to everyone.
- [ ] **Step 4:** The user runs `npx wrangler secret put APP_PASSWORD` themselves, so the password never passes
  through the agent. Then curl `https://<url>/api/state` with no auth → 401, and `/` → 200 HTML. The user logs in.
- [ ] **Step 5:** Commit `chore: deploy config for D1` and the README.
