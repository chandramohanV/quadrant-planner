# Recently deleted: design

## Intent
Things get deleted by mistake and the owner notices **days later**. The 4-second undo toast only covers tasks and only
on the device that deleted them; matrices, goals and stages have no undo, and a nightly backup restore replaces
everything. A "Recently deleted" list keeps every deletion for a while and restores one item at a time.

## Goals
- Any task, stage, goal or whole matrix (with its tasks and goals) can be restored for **30 days** after deletion.
- Catches deletions from every device, the AI assistant (`delete_task`), "Clear completed" and a backup restore.
- Restoring one item never touches anything else.

## Non-goals
- Undoing edits (renames, moves, field changes): only deletions.
- Keeping the deleted list in the nightly R2 backups.

## Anti-goals
- Deleted items leaking into views, reminders, calendar export or MCP results.
- Making normal saves fail: if recording deletions fails, the save fails as a whole (one batch), never silently
  half-saves.

## Approaches considered
- **Server detects deletions on save (chosen, owner):** `saveState` compares the previous state with the new one and
  records what disappeared. One place catches every device and the AI assistant.
- A trash list inside the synced state: every save carries it, every delete path must remember to fill it.
- Soft-delete flags on items: every view, reminder, export and MCP tool must filter them; one miss is a reminder for a
  deleted task.

## Data
Migration `0007_deleted_items.sql`:
`deleted_items(id TEXT PRIMARY KEY, kind TEXT NOT NULL, item_id TEXT NOT NULL, title TEXT NOT NULL,
deleted_at INTEGER NOT NULL, payload TEXT NOT NULL)` — `payload` is JSON.

Entry kinds and payloads (pure detection in `src/deleted/detect.js`):
- **matrix** — a board disappeared: `{board, position, tasks, goals}` with the board's removed tasks and goals.
- **goal** — a goal disappeared, its matrix still exists: `{goal (with stages), position, tasks, links}`; `tasks` are
  the goal's tasks removed in the same save, `links` are `{taskId, stageId}` of its tasks that still exist (deleting a
  goal unlinks them).
- **stage** — a stage disappeared, its goal still exists: `{goalId, stage, position, taskIds}` of tasks that were in it.
- **task** — a task disappeared and no entry above covers it: `{task, position}`. One entry per task.

On every save, entries whose `item_id` is present again in the new state are dropped (the undo toast already brought
it back). Entries older than 30 days are purged by the daily 03:00 cron, alongside the backup.

## Restoring (pure `src/deleted/restore.js`, returns the new state or a reason)
- **task:** back at its old position. Matrix gone → the first matrix; goal gone or in another matrix → unlinked;
  stage gone → no stage.
- **matrix:** board, tasks and goals come back; anything whose id already exists is skipped.
- **goal:** back in its matrix (matrix gone → the first matrix), with its stages and removed tasks; `links` are
  re-applied to tasks that still exist, have no goal and are in the goal's matrix.
- **stage:** goal gone → refused: "Restore the goal “X” first". Otherwise re-added and its tasks that still belong to
  the goal and have no stage move back into it.
- The restored state goes through `validateState` and `saveState` like any save; on a revision conflict the server
  reloads and retries once. The entry is then dropped (by the "present again" rule).

## API (behind sign-in, `src/deleted/api.js`)
- `GET /api/deleted` → `{items: [{id, kind, title, deletedAt, detail}]}`, newest first; `detail` e.g. "12 tasks,
  2 goals".
- `POST /api/deleted/:id/restore` → `{rev, boards, tasks, goals, note?}`; `note` says where it went when its place was
  gone ("Put in “Work” because its matrix was deleted"). 404 for an unknown or expired id, 409 with the reason when
  refused.

## AI assistant (MCP)
Tools `list_deleted` and `restore_deleted {id}`, using the same detection, restore and store functions.

## App
- ⋯ menu → **🗑 Recently deleted**: a sheet listing entries (icon by kind, title, "3 days ago", detail, **Restore**).
  Empty state: "Nothing deleted in the last 30 days."
- Restore waits for pending saves to finish, calls the endpoint, applies the returned state with the existing
  `applyRemote`, re-renders and toasts the note or "Restored".
- Delete confirmations for matrix, goal and stage add: "You can restore it from Recently deleted for 30 days."

## Left to the builder
File layout inside `src/deleted/`, the detail wording, the sheet styling (match existing sheets), tests for each kind
of detection and restore including the edge cases above, worker routing and README update.
