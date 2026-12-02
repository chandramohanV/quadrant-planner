# Goals with stages and repeating practice: design

## Intent
A planning board for bigger aims (learn a skill, reach a target). A goal has a "why", a target date and ordered
stages; tasks belong to a goal and a stage but still live in the matrix, so goal work is prioritised with the
Eisenhower quadrants like everything else. Learning needs habits, so tasks can repeat (daily, weekdays, weekly) with
a session count and a streak.

## Decisions (owner)
- When creating a goal, choose **a new matrix for the goal** or **an existing matrix**. Every goal lives in exactly
  one matrix; its tasks are tasks of that matrix.
- Goals have **stages**.
- **Repeating practice** is part of this project.

## Approaches considered
- **Goals as a layer over tasks (chosen):** goals and stages are new data; tasks gain `goalId` and `stageId`. One
  task list, two views (matrix and goal).
- A separate kanban board per goal: duplicates the matrix and splits priorities across two places.
- Goals as plain matrices with a description: no stages, progress or practice.

## Data (part of the revisioned state, saved with boards and tasks)
- `goals: [{id, boardId, title, why, targetDate ("" or YYYY-MM-DD), done, created, stages: [{id, title}]}]`, stages in
  order.
- Tasks gain `goalId` ("" = none), `stageId` ("" = no stage), `repeat` ("", "daily", "weekdays", "weekly"),
  `streak` and `doneCount` (integers, default 0).
- Integrity: a goal's matrix exists; a task's goal exists and is in the task's matrix; a task's stage is one of its
  goal's stages. Deleting a matrix deletes its goals; deleting a goal unlinks its tasks; deleting a stage moves its
  tasks to "no stage".
- Older app versions don't send `goals`; a save without `goals` is refused ("reload the app") instead of wiping goals.
- Migration `0006`: tables `goals` and `stages`, task columns `goal_id`, `stage_id`, `repeat`, `streak`, `done_count`.
- Backups include goals.

## Repeating tasks
- A repeating task always has a date (set to today when repeat is chosen without one).
- Ticking it records a session instead of finishing it: `doneCount + 1`; `streak + 1` when done on or before its date,
  otherwise `streak = 1`; the date moves to the next occurrence, and an exact reminder time moves by the same number
  of days, so reminders re-arm on their own.
- Next occurrence (`today` in the owner's time zone): daily → day after the later of date and today; weekdays → next
  Monday–Friday after that; weekly → date + 7 days, repeated until after today.
- The rule lives in `src/repeat.js` and is mirrored in `public/sync.js`; a test checks they agree.

## App
- A third view, **Goals**: goal cards (matrix, target date, progress of one-off tasks, next step, practice streaks).
  Opening one shows its stages with their tasks, quick add per stage (new tasks default to Schedule), add, rename and
  delete stages, and edit, finish or delete the goal.
- Task editor: Goal and Stage selects (choosing a goal moves the task to the goal's matrix) and a Repeat select.
- Matrix and list cards show a goal tag and, for repeating tasks, the streak.

## MCP
`list_goals`, `add_goal` (matrix name or `new_matrix: true`, optional `stages` titles), `add_stage`; `add_task` and
`update_task` take `goal`, `stage` and `repeat`; `complete_task` on a repeating task records a session.

## Left to the builder
Copy, layout details, empty states, icons.
