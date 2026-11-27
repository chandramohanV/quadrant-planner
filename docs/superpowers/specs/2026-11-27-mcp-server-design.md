# Quadrant MCP server: design

## Intent
Let Claude Code and Gemini CLI read and change Quadrant's matrices and tasks, including setting deadlines ("finish by
Friday 17:00"). It uses the existing password and runs on the existing Cloudflare Worker.

## Goals
- Tools to list matrices, read tasks with filters, add, edit, move, complete and delete tasks, and add or rename
  matrices.
- A deadline is the task's existing due date and time, which the app already highlights when overdue.
- Same password (`APP_PASSWORD`), same D1 data. Changes from the AI cannot silently overwrite changes made in the app,
  and the reverse holds too.
- Tested locally against a real MCP client, then deployed to Cloudflare.

## Non-goals
- Reminders and alerts (phone push, email, calendar feed). That is the next project. `add_task` gains reminder
  options then.
- OAuth sign-in, claude.ai web connectors, multiple users.
- Deleting matrices through MCP. Deleting a whole matrix is destructive and wasn't asked for. *(My call.)*

## Approaches considered
- **A. Hand-built MCP endpoint in the existing Worker (chosen).** No dependencies, and it reuses the auth, storage
  and revision check.
- B. Official MCP TypeScript SDK. Rejected: the first runtime dependency plus bundling, for about 9 tools.
- C. Cloudflare Agents SDK (McpAgent). Rejected: Durable Objects and OAuth machinery that isn't needed.

## Design
**Endpoint.** `POST /mcp` uses MCP Streamable HTTP in stateless mode. Each request gets one JSON-RPC response as
`application/json`, with no sessions and no SSE.
- Supported methods: `initialize`, `ping`, `tools/list` and `tools/call`.
- Notifications (messages with no `id`) get `202`. `GET /mcp` gets `405`.
- Unknown methods get JSON-RPC error `-32601`. Malformed JSON gets `-32700`.
- `run_worker_first` gains `/mcp`. Auth is the same Bearer check as `/api`, and failure returns 401.

**Tools.** Matrices and tasks can be named by id, or by name (case-insensitive).

| Tool | Input | Effect |
|---|---|---|
| `list_matrices` | none | id, name, open count, done count |
| `list_tasks` | `matrix?`, `quadrant?` (1–4), `status?` open\|done\|all (default open), `due?` overdue\|today\|week\|any, `search?` | matching tasks with matrix name, quadrant name, due date and time; includes today's date |
| `add_task` | `title`, `matrix?` (default: first), `quadrant?` (default 1), `due_date?` YYYY-MM-DD, `due_time?` HH:MM, `duration_minutes?` (default 30), `notes?` | creates the task and returns it |
| `update_task` | `id`, plus any of `title`, `matrix`, `quadrant`, `due_date`, `due_time`, `duration_minutes`, `notes` (`""` clears a date or time) | returns the updated task |
| `complete_task` | `id`, `done?` (default true) | marks the task done or open again |
| `delete_task` | `id` | removes the task |
| `add_matrix` | `name` | creates a matrix |
| `rename_matrix` | `matrix`, `name` | renames it |

**Writes.** Each write loads the state with its revision, applies the change as a pure function, validates the result
with the existing `validateState`, and saves with the revision. On a conflict (someone saved in between), it reloads and
re-applies the change, up to 3 times. Failures are returned as tool results with `isError: true` and a clear message,
such as "No task with id x" or "Quadrant must be 1–4".

**Time zone.** Dates in Quadrant are local and carry no zone. A `TIME_ZONE` variable in `wrangler.jsonc`, set to
`Europe/Amsterdam` from this machine's settings, defines "today" for the `due` filters. `list_tasks` returns `today`, so
the AI can work out dates like "next Friday".

**Files.**
- `src/mcp.js`: the JSON-RPC and MCP protocol.
- `src/tools.js`: tool definitions and the pure state changes.
- `src/worker.js`: gains the `/mcp` route.
- Tests: `test/mcp.test.js` and `test/tools.test.js`.
- The README gains connection instructions for Claude Code (`claude mcp add --transport http …`) and Gemini CLI
  (`httpUrl` plus `headers` in `settings.json`).

**Verification and deploy.**
1. Unit tests.
2. A local check with `wrangler dev` and the real Claude Code CLI connected to it.
3. Deploy, then confirm that `/mcp` returns 401 without the password. Connecting with the real password is done by the
   owner, since only they know it.

## Left to the builder
Exact tool descriptions and output wording. The id format for new items must match the app's base-36 ids.
