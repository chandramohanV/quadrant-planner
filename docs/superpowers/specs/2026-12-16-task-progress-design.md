# Task progress (status inside the matrix): design

## Intent
Some tasks are bigger than a tick box: they get started, get stuck, get finished. The owner wants to see what is
moving and what is blocked, the way a JIRA board shows it, without every quick chore turning into a card. Chosen
direction (option C on the design canvas): **no new view**. Tracked tasks show their progress right in the Matrix, and
an "In flight" strip above the matrix lists what is in progress or blocked.

## Decisions (owner)
- Option C: status inside the matrix, an "In flight" strip, "Track progress" in the task's ⋯ menu.
- Tracking is opt-in per task. A task that is not tracked stays a plain done / not done checkbox.
- Statuses: To do, In progress, Blocked, Done. Blocked can carry a one-line reason.

## Approaches considered (canvas: "Quadrant board view: design options")
- A · a Board tab with four columns: a fourth view, drag and drop, more to maintain.
- B · Board tab with a swimlane per goal: the most JIRA-like, dense, and a second place to set priority.
- **C · status inside the matrix (chosen):** priority and progress in one place, smallest change, no drag and drop.

## Goals, non-goals, anti-goals
- Goals: opt-in tracking; status visible on matrix cards, list rows and goal detail rows; In flight strip; status in
  the task editor; MCP tools read and set status.
- Non-goals: a separate board view, drag and drop between statuses, custom status names, "hide done" option.
- Anti-goals: untracked tasks change look or behaviour; status and done disagree; an old cached app wipes statuses.

## Data
- Tasks gain `status`: `""` (not tracked), `"todo"`, `"doing"`, `"blocked"`, `"done"`; and `blockedReason` (string,
  at most 200 characters, `""` unless status is `"blocked"`).
- Invariant for a tracked task: `done === (status === "done")`. An untracked task's `done` is free as today.
- Repeating tasks cannot be tracked (their tick records a session): `repeat !== ""` requires `status === ""`.
- The server refuses a state where a task breaks these rules (a clear error, like the goal integrity errors).
- Older app versions don't send `status`. A save whose tasks lack the `status` key is refused with the existing
  "app is out of date" message, so a cached old app cannot wipe statuses (same guard as goals).
- Migration `0008_task_status.sql`: task columns `status TEXT NOT NULL DEFAULT ''`,
  `blocked_reason TEXT NOT NULL DEFAULT ''`.
- One rule module, `src/matrix/status.js`, mirrored in `public/sync.js` (as the repeat rule is), with a test that
  checks they agree:
  - `setStatus(task, status, reason = "")` → fields to assign: sets `status`, `done = status === "done"`,
    `blockedReason` = trimmed reason when blocked else `""`. `status ""` stops tracking and keeps `done` as it was.
  - `setDone(task, done)` → fields: for a tracked task also sets `status` (`done` → `"done"`, undone → `"todo"`),
    clears `blockedReason`.
  - `STATUSES` and labels: To do, In progress, Blocked, Done.
- `normalizeData` in `public/sync.js` fills `status: ""` and `blockedReason: ""` for tasks loaded without them.
- Backups and Recently deleted store whole tasks, so they carry status without changes.

## App
- **Task row** (matrix cards, All tasks rows, goal detail task rows): a tracked task shows a status button where the
  checkbox is. Hollow ring = To do, half-filled ring = In progress, filled check = Done, all in the quadrant colour;
  Blocked = a small "Blocked" pill in red (`--q1`) with the reason as a muted line under the title. Clicking the
  status button opens a menu: To do, In progress, Blocked…, Done (current one marked). "Blocked…" asks for an optional
  reason (existing text prompt). Untracked tasks are unchanged.
- **Task ⋯ menu**: "Track progress" for an untracked, non-repeating task (sets To do; a done task becomes Done);
  "Stop tracking" for a tracked one.
- **Task editor**: a "Progress" select (Not tracked, To do, In progress, Blocked, Done) and, when Blocked, a "Blocked
  because" text field. Hidden for repeating tasks; choosing a repeat resets status to not tracked.
- **Ticking**: the existing done toggle goes through `setDone`, so ticking a tracked task makes it Done.
- **In flight strip** (Matrix view, above the quadrants): "In flight · In progress N · Blocked N" and a horizontally
  scrolling row of compact chips (status icon, quadrant badge, title, blocked reason) for the active matrix's In
  progress and Blocked tasks; clicking a chip opens the task editor. Hidden when there are none.
- Colour only ever means a quadrant; Blocked's red is the one exception and reuses `--q1`.

## MCP
The tools already use `status` for the open / done / all filter, so the new field is called `progress` there.
- `list_tasks`, task views: `progress` (`not_tracked`, `todo`, `in_progress`, `blocked`, `done`) and `blocked_reason`.
- `add_task`, `update_task`: optional `progress` (same values) and `blocked_reason`; refused on a repeating task.
- `list_tasks`: optional `progress` filter (`tracked`, `todo`, `in_progress`, `blocked`).
- `complete_task` on a tracked task sets Done (through `setDone`).

## Left to the builder
Exact SVG icons, copy of toasts, spacing.
