# Quadrant MCP Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-protected MCP endpoint at `/mcp` on the existing Worker, with 8 tools for matrices and tasks.

**Architecture:** `src/tools.js` holds the tool definitions and the pure functions that turn a state into a new state.
`src/mcp.js` speaks JSON-RPC/MCP (stateless Streamable HTTP) and runs the load → change → validate → save-with-revision
loop through an injected store. `src/worker.js` routes `/mcp` after the existing password check.

**Tech Stack:** Cloudflare Workers, D1, plain ES modules, `node --test`. No dependencies.

**Spec:** `docs/superpowers/specs/2026-11-27-mcp-server-design.md`

## Global Constraints
- No runtime npm dependencies.
- Auth: the existing `isAuthorized(request, env.APP_PASSWORD)`. Failure returns 401 before any MCP parsing.
- Protocol versions accepted: `2025-06-18`, `2025-03-26` and `2024-11-05`. Echo the client's version if it's
  supported, otherwise reply `2025-06-18`. `serverInfo` is `{name:"quadrant", version:"1.0.0"}`.
- Ids for new matrices and tasks are base-36, matching the app's `uid()`, and must pass the server id rule
  `^[A-Za-z0-9_-]{1,64}$`.
- `TIME_ZONE` is `"Europe/Amsterdam"` in `wrangler.jsonc` `vars`.
- Conflict retry: up to 3 attempts, then a tool error "Quadrant changed several times while saving; try again".

## Review Focus
1. Matrix given by a name that matches two matrices, or none → a tool error that lists the available names, with no
   guessing. (Task 1 tests `resolveMatrix ambiguous` and `resolveMatrix unknown`.)
2. Invalid due date or time, such as `2026-13-40` or `25:00` → a tool error, and nothing is saved. (Task 1 test
   `add_task rejects bad due_date`.)
3. A conflict on save → the change is re-applied on fresh data, so an app edit made in between survives. (Task 2 test
   `write retries on conflict and keeps the other edit`.)
4. The "today" boundary near midnight → `due:"today"` uses Amsterdam's date, not UTC. (Task 1 test
   `todayIn uses the time zone`.)
5. A missing or wrong password → 401 even for `initialize`. (Task 2 test `mcp without password returns 401`.)

---

### Task 1: Tools: definitions and pure state changes

**Files:** Create `src/tools.js` and `test/tools.test.js`.

**Interfaces (produces):**
- `TOOLS: Array<{name, description, inputSchema, write: boolean}>`, with the 8 tools and inputs exactly as in the
  spec's table. `inputSchema` is JSON Schema with `additionalProperties:false`.
- `todayIn(timeZone: string, now: Date): string` returns `YYYY-MM-DD`.
- `runTool(name, args, ctx): {ok:true, state?, result} | {ok:false, error:string}`, where
  `ctx = {state:{boards,tasks}, today, newId: () => string, now: number}`. Read tools return no `state`. Write tools
  return the new `state` and a `result` (the created or updated task or matrix, or `{deleted:id}`).
- Task output shape: `{id, title, matrix, quadrant, quadrantName, due_date, due_time, duration_minutes, notes, done}`.
  Quadrant names come from the app: Do first, Schedule, Delegate, Eliminate.

- [ ] **Step 1: Write failing tests.**
  - `todayIn uses the time zone`: `todayIn("Europe/Amsterdam", new Date("2026-11-27T23:30:00Z"))` → `"2026-11-28"`.
  - `list_matrices counts open and done`.
  - `list_tasks filters`: by matrix name, quadrant, `status` (open default), `due` (overdue is before today and not
    done; today; week is today through +6 days), and `search` (case-insensitive over title and notes). The result
    includes `today`.
  - `add_task defaults`: first matrix, quadrant 1, 30 minutes, empty strings. With `due_date:"2026-11-28"` and
    `due_time:"17:00"` it stores both.
  - `add_task rejects bad due_date` and bad `due_time`, a time without a date, an empty title, and quadrant 5.
  - `update_task` changes only the given fields, `""` clears the date, and an unknown id is an error.
  - `complete_task` marks done, and `done:false` reopens.
  - `delete_task` removes the task. `add_matrix` adds one. `rename_matrix` renames it.
  - `resolveMatrix ambiguous`: two matrices named "Work" give an error naming both ids. `resolveMatrix unknown` lists
    the available names.
  - `unknown tool` returns an error.
- [ ] **Step 2:** `npm test` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/tools.js`. Date checks: `^\d{4}-\d{2}-\d{2}$` plus a real calendar date;
  `^([01]\d|2[0-3]):[0-5]\d$`. Use `Intl.DateTimeFormat("en-CA",{timeZone})` for `todayIn`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: MCP tool definitions and state changes`.

### Task 2: MCP protocol, write loop and route

**Files:** Create `src/mcp.js` and `test/mcp.test.js`. Modify `src/worker.js` (the `/mcp` route) and `wrangler.jsonc`
(`run_worker_first` gains `"/mcp"`, and `vars.TIME_ZONE` is added).

**Interfaces:**
- Consumes: `TOOLS`, `runTool` and `todayIn` from Task 1, `validateState` from `src/state.js`, and the store below.
- `handleMcp(request: Request, deps): Promise<Response>`, where
  `deps = {store:{load():Promise<{rev,boards,tasks}>, save(state, rev):Promise<{ok,rev}>}, timeZone, now:() => Date, newId:() => string}`.
- Worker builds the store from `loadState(env.DB)` and `saveState(env.DB, state, rev)`.

- [ ] **Step 1: Write failing tests** (in-memory store; `request()` helper posts JSON-RPC):
  - `initialize echoes a supported protocol version` and returns `capabilities.tools` and `serverInfo`.
  - `notification returns 202`. `GET returns 405`. `malformed JSON returns -32700`. `unknown method returns -32601`.
  - `tools/list returns 8 tools` without the internal `write` flag.
  - `tools/call list_tasks returns text content` (JSON of the result) with `isError:false`.
  - `tools/call write saves with the loaded revision`.
  - `write retries on conflict and keeps the other edit`: the store's first save returns `{ok:false}` after changing
    its data (adds a task). The second attempt succeeds, and both tasks exist.
  - `write gives up after 3 conflicts`, returning `isError:true`.
  - `tool error returns isError true` (for example an unknown task id), and nothing is saved.
  - In `test/worker.test.js`: `mcp without password returns 401` and `mcp routes to handler` (initialize → 200).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement. Responses use `Content-Type: application/json`. `tools/call` result is
  `{content:[{type:"text", text: JSON.stringify(result, null, 2)}], isError}`. Unknown tool → `isError:true` result.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: MCP endpoint at /mcp`.

### Task 3: Real-client check, docs, deploy

**Files:** Modify `README.md` (an MCP section with Claude Code and Gemini CLI setup).

- [ ] **Step 1:** Start `wrangler dev` (local D1, `.dev.vars` password `dev`). Run
  `claude mcp add --transport http quadrant-local http://localhost:8787/mcp --header "Authorization: Bearer dev"`, then
  `claude mcp list` → `quadrant-local … ✓ Connected`. Run one `claude -p` prompt that adds a task with a deadline, then
  confirm it with `curl /api/state`. Remove `quadrant-local` afterwards.
- [ ] **Step 2:** README: the Claude Code command; Gemini CLI `~/.gemini/settings.json`
  `{"mcpServers":{"quadrant":{"httpUrl":"…/mcp","headers":{"Authorization":"Bearer <password>"}}}}`; and the tool list.
- [ ] **Step 3:** `npm test` → PASS. Run `npx wrangler deploy`. Then `curl -X POST /mcp` without auth → 401.
- [ ] **Step 4:** Commit `docs: connect Claude Code and Gemini to the MCP server`.
