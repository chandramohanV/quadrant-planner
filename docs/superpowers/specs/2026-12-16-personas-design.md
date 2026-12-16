# Work and Personal personas: design

## Intent
The owner keeps work and personal matrices side by side (Personal, Payment, Leaning AI, Document Intelligence
Pipeline, Work) and wants two hats: at work see work, in the evening keep work out of sight. Each persona needs its own
bookmarkable URL. Chosen direction: option A on the canvas "Quadrant personas: design options" (persona switch, two
spaces), with persona settings reached from the header ⋯ menu, not shown on the page.

## Decisions (owner)
- Option A: a Work | Personal switch beside the logo; each persona shows only its own matrices.
- Separate, bookmarkable URLs per persona.
- Persona settings open from the header ⋯ menu (no settings panel on the page).
- Quadrant lists scroll inside after a fixed height instead of growing (shipped with this work).

## Approaches considered
- **A · persona switch, two spaces (chosen):** a deliberate mode, halves the tab row, gives clean URLs.
- B · one space with grouped tabs and filters: cheapest, but work never leaves sight.
- C · automatic switch by weekly schedule: surprising mid-task switches, most to build. Its useful part, reminder
  windows per persona, is kept.

## Goals, non-goals, anti-goals
- Goals: persona per matrix; URLs `/work`, `/personal`, `/work/goals`, `/work/tasks`, `/personal/goals`,
  `/personal/tasks`; Matrix, Goals and All tasks show only the current persona; a reminder window per persona; move a
  matrix between personas; MCP knows personas.
- Non-goals: automatic switching by schedule, more than two personas, renaming personas, matrix names in URLs,
  separate installable apps per persona.
- Anti-goals: a bookmark that breaks after a rename; a reminder silently dropped because of a window; an old cached app
  wiping persona data; offline launch at `/work` failing.

## Data
- Matrices (boards) gain `persona`: `"work"` or `"personal"`. Existing matrices start as `"personal"`.
- State gains `personas`: exactly two entries, ids `"work"` and `"personal"`, each
  `{id, remindFrom, remindTo, remindDays, defaultBoardId}`:
  - `remindFrom`, `remindTo`: `""` (no window: reminders any time) or `"HH:MM"` 24-hour with `remindFrom < remindTo`
    (same-day window). Both empty or both set.
  - `remindDays`: weekday numbers 0–6 (0 = Sunday), unique; ignored when there is no window; a window needs at least
    one day.
  - `defaultBoardId`: `""` or the id of a matrix of that persona.
  - Defaults: no window, all days `[0,1,2,3,4,5,6]`, no default matrix.
- Integrity: a board's persona is one of the two; a persona's default matrix exists and belongs to it (otherwise
  refused, like goal integrity errors). Moving a matrix out of a persona clears that persona's `defaultBoardId` if it
  pointed there.
- Older app versions don't send `persona` on boards or `personas`: a save whose boards lack `persona` or that has no
  `personas` array is refused with the existing "app is out of date" message.
- Migration `0009_personas.sql`: `boards.persona TEXT NOT NULL DEFAULT 'personal'`; table `personas (id TEXT PRIMARY
  KEY, remind_from TEXT NOT NULL DEFAULT '', remind_to TEXT NOT NULL DEFAULT '', remind_days TEXT NOT NULL DEFAULT
  '0,1,2,3,4,5,6', default_board_id TEXT NOT NULL DEFAULT '')` seeded with rows `work` and `personal`.
- Backups, Recently deleted and restore: a restored matrix keeps its persona (default `"personal"` when missing).
  `normalizeData` in `public/sync.js` fills `persona` and `personas` defaults.

## Reminders
- The reminder window of a task's persona (via its matrix) applies to every channel. When a reminder's fire time falls
  outside the window, it fires at the next moment the window is open (next allowed day at `remindFrom`, or later the
  same day if the window opens later), in the owner's time zone; its catch-up period counts from that moment. It is
  never dropped. Reminder text already says "is now overdue" when the deadline has passed.
- Rule lives in `src/reminders/` with tests (inside, before, after, weekend → Monday, no window).

## App
- **URLs.** `/work`, `/personal` open the Matrix of that persona; `/<persona>/goals` and `/<persona>/tasks` open Goals
  and All tasks. `/` opens the persona last used on this device (first time: `personal`) and replaces the URL. Any
  other path falls back to `/`. Switching persona or view updates the URL with `history.pushState`; back and forward
  switch back. Page title: "Quadrant · Work" / "Quadrant · Personal".
- The page must work at nested paths: asset and manifest links resolve from `/` (`<base href="/">`). The service worker
  serves the cached app shell for any navigation when offline.
- **Switch.** Header, beside the logo: a segmented Work | Personal control with briefcase and house icons (no new
  colours; the selected one is the lighter chip, as the view switch).
- **Scope.** Matrix tabs, Goals, All tasks (its board filter and counts), the In flight strip and the quadrant spread
  bar show only the current persona's matrices and their tasks and goals. "+ New matrix" and "new matrix for a goal"
  create in the current persona.
- **Each persona remembers its own last matrix** on the device; if none, its `defaultBoardId`, else its first matrix.
  A persona with no matrices shows an empty state with "+ New matrix".
- **Other persona line.** Under the tabs a quiet button: "Personal: 2 matrices · 3 open · 1 due today" (counts open
  tasks and open tasks due today or overdue; "· N due today" omitted when 0). Clicking switches persona.
- **Matrix ⋯ menu:** "Move to Work" / "Move to Personal". The matrix leaves the current view; toast "Moved to Work".
- **Header ⋯ menu:** "Work settings" (or "Personal settings", the current persona) opens a sheet: reminder window
  (toggle "Only remind me during set hours", from and to time inputs, weekday chips Mon–Sun), default matrix select
  (this persona's matrices or "Last used"), Save / Cancel. No settings panel on the page.
- **Scroll.** A quadrant's task list scrolls inside past 440px (55% of the screen height on phones).

## MCP
- `list_matrices`: each matrix has `persona`; optional `persona` filter.
- `add_matrix`: optional `persona` (`work` | `personal`, default `personal`).
- `update_matrix` or the existing rename tool: optional `persona` to move a matrix.
- `list_tasks`, `list_goals`: optional `persona` filter.

## Left to the builder
Exact icons, copy of toasts and empty states, spacing.
