# Done log: design

## Intent
A ticked task stays in its quadrant, struck through, until "Clear completed" deletes it; done work crowds open work
(in Leaning AI three done tasks take a third of Do first). The owner picked option C on the canvas "Quadrant done
items: design options": done tasks leave the matrix, a quiet "Done this week" button opens a Done log where finished
work can be seen and reopened.

## Decisions (owner)
- Option C with the quiet button. The Done log opens from that button on the matrix screen.

## Approaches considered
- A · collapse done into a "N done" line per quadrant: smallest change, keeps done in context.
- B · one global Hide done switch: blunt, all-or-nothing.
- **C · done leaves the matrix, Done log keeps it (chosen):** cleanest matrix and a real record of finished work;
  needs a completion time on tasks.

## Goals, non-goals, anti-goals
- Goals: quadrants show open tasks only; ticking is undoable; finished work is listed by day and can be reopened;
  a weekly count gives credit.
- Non-goals: changing the Goals view (goal stages keep showing done tasks for progress), the All tasks view, repeating
  tasks (they never become done), "Clear completed" in the matrix ⋯ menu (kept).
- Anti-goals: a mis-tick that is hard to undo; losing done tasks; an old open tab wiping completion times.

## Data
- Tasks gain `doneAt`: epoch milliseconds when the task was last completed, `0` when not done or unknown (tasks done
  before this change).
- Rule (server `src/matrix/status.js` `setDone`/`setStatus` and its browser mirror in `public/sync.js`): becoming done
  sets `doneAt` to the given `now`; becoming not done sets `doneAt` to `0`; staying done keeps it. `setDone(task, done,
  now)` and `setStatus(task, status, reason, now)` gain a `now` argument.
- Validation: `doneAt` is a non-negative integer; a task that is not done has `doneAt === 0`.
- A save whose tasks lack the `doneAt` key is refused with the existing "app is out of date" message (same guard as
  `status`).
- Migration `0010_done_at.sql`: `tasks.done_at INTEGER NOT NULL DEFAULT 0`. `normalizeData` fills `doneAt` (`0`).
  Restored tasks without it get `0`.
- MCP: task views gain `done_at` (ISO 8601 UTC string, or `""` when `0`); `complete_task` and `update_task` with
  progress done set it through the shared rule.

## App
- **Quadrants show open tasks only.** Quadrant counts are already open-only.
- **Ticking.** The card shows as done (filled check, struck through) and stays about 5 seconds, then leaves the
  quadrant. An "Done · Undo" toast (existing `showUndo`) restores it as not done. Ticking a tracked task, or setting its
  status to Done, behaves the same.
- **Quiet button** under the matrix tabs, beside the other-persona line: "Done this week: N · <matrix name>", where N
  counts the active matrix's tasks with `doneAt` since Monday 00:00 local time. When N is 0 and the matrix has done
  tasks, the label is "Done log · <matrix name>". Hidden when the matrix has no done tasks.
- **Done log** opens from the button as a sheet (the existing sheet/scrim pattern; full height on the right on wide
  screens, bottom sheet on phones), titled "Done · <matrix name>":
  - A select: this matrix (default) or "All <Persona> matrices".
  - Groups by local day, newest first: "Today", "Yesterday", then e.g. "Mon 14 Dec"; tasks with `doneAt` 0 last under
    "Earlier".
  - Each row: quadrant number badge, title (escaped), matrix name when showing all, time done ("16:20"), a "Reopen"
    button (sets not done through the shared rule; the task returns to its quadrant; toast "Reopened").
  - Footer: "Clear done older than 30 days" (with the existing confirm dialog), removing done tasks with
    `doneAt` older than 30 days, or `0`, from the shown scope; they go to Recently deleted like any removed task.
- Colour only ever means a quadrant; done rows use ink/muted greys and the quadrant badge.

## Left to the builder
Exact fade, copy of toasts and empty state ("Nothing finished yet"), spacing.
