# Matrix-tab and top menus: short menus

**Why:** the matrix-tab menu had 5 lines and the top ⋯ menu 8 to 10. The owner wants only minimal options, as in the
task menu (2026-12-23-task-menu-design.md). Nothing becomes impossible to do.
**Non-goals:** the task, status, goal and stage menus; how backups, account or reminders work.

## Approaches

Mockups: https://claude.ai/artifact/TAFFnXLzG8JfYmrQEEkmTa

- **A, short text menus opening grouped sheets (chosen by the owner):** fewest choices; one more tap for rare actions.
- B, rows of one-tap buttons: fewest taps, but about a dozen buttons.
- C, one sheet each and no menu: a long settings sheet, with Delete beside everyday actions.

## Design

**Matrix-tab menu** (opened as before): Edit matrix…, divider, Delete matrix (red, confirms as before).

**Edit matrix sheet:** a name field; Duplicate (open tasks), Move to Personal/Work, Clear completed; Cancel and Save.
The three actions run at once and close the sheet, keeping a name typed before the tap. An empty name can't be saved.
Clear completed shows how many tasks it removes and is disabled when there are none. It shows a toast with **Undo**,
like deleting a task; before, it had neither a question nor an Undo.

**Top ⋯ menu:** Settings, Reminders, Account, Data & backups.

- Settings: the current persona's settings sheet as before, plus "Match device theme" when a theme was chosen by hand.
- Reminders, Account: the same sheets as before.
- Data & backups sheet: Backups, Recently deleted, Export backup (.json), Import backup, Export all open tasks (.ics),
  and, only in a browser holding old data, Add tasks from the old version.

A background refresh replaces the data while a menu or sheet is open, so actions look their matrix up by id when they run.
