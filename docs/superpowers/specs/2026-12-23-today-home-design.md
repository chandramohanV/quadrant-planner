# Today home and one-screen matrix: design

**Why:** the app never answers "what do I do today". Due tasks are split over matrices and over Work and Personal, and
on a phone the first task starts 332-376 px down with only one quadrant in view.
**Approved by the owner:** directions A + B of https://claude.ai/artifact/7skyboHcMqrRGH9Go2NRvY, plus the suggestions of
https://claude.ai/artifact/NrGbhqmjUKPnTfbJyw6wjy.
**Non-goals:** no server, database or MCP change; no one-card focus mode; no AI sorting; no feature removed.

## Approaches

- **A + B, Today as home and a one-screen matrix (chosen):** answers "what now" and keeps the matrix the app is about.
- One card at a time: calm, but poor for planning. Perhaps later, opened from Today.
- The second board's stacked phone matrix: more titles in view, but never all four quadrants. Its other ideas are kept.

## Today

- `/` and `/today` open Today, always. `/work`, `/personal/goals`, `/work/tasks` keep working.
- Covers Work and Personal together. The header's persona switch gains **All** here and filters the page.
- Groups, each hidden when empty; a task shows in the first that fits, once:
  1. **Overdue**: open, dated before today. By date, then time.
  2. **Today**: open, dated today. Timed tasks first by time, then untimed by quadrant.
  3. **In progress**: status In progress or Blocked, not in the groups above. In saved order.
  4. **Make time for**: open Schedule (2) tasks without a date, not above. Saved order, three shown, "Show all N" for the
     rest. Each has **Do today**, which dates it today, with Undo.
- Heading: "Today" and the date, with "N left" (Overdue + Today). When both are empty: "Nothing due today."
- Rows show quadrant number, tick box or status, title, matrix name, Work/Personal, date/time, and the ⋮ menu.
- **Add box:** adds to the last used matrix, Schedule, dated today. A line under it says so ("Adds to Product · Schedule ·
  today"); tapping that line opens the full form with the typed title, to choose differently.
- From 1100 px wide, the last used matrix stands beside the list as four tiles with a matrix picker. A task already in
  the list is not repeated there: the tile says "+2 in Today".

## Matrix

- **Phone (760 px and narrower):** four tiles, 2 x 2, all visible on 390 x 844 without scrolling. A tile has number, name, count and
  up to 4 titles (6 when the window is at least 780 px high), then "+N more". Tapping a tile opens that quadrant's full list (today's cards, menu, add box) at
  `/work/q1` … `/work/q4`, with "← All quadrants"; the phone's Back button also returns.
- **Computer:** the four quadrants fill the window height and scroll inside themselves. No page scroll at 1280 x 800.
- **In flight** is one closed line ("1 in progress · 1 blocked") that opens on tap and stays as left on that device.

## Header and navigation

- Tabs: Today, Matrix, Goals, All tasks. Phone: a bottom bar with the tabs and +. Computer: in the header, + beside
  them, so + never covers a task.
- Phone header is one row. The matrix chips, the other persona's line and the done log share one scrolling row.

## Task form

Title, quadrant, date and time are always shown. Matrix, goal, stage, minutes, repeat, reminder, progress, notes and
calendar buttons sit under **More options**, closed, whose line lists what is set ("Product · Reminder · Notes").
Delete, Cancel and Save stay visible at the bottom.

## Look and access

- Headings (page, quadrant, sheet, group) in Familjen Grotesk, self-hosted (OFL). Tasks, controls and the name Quadrant stay
  in Atkinson Hyperlegible.
- Text sizes 13, 15, 18, 22 px and weights 400, 600, 700, except numbers inside badges.
- Counts in ink, not quadrant colour. Late dates at least 4.5:1. The Delegate badge has a dark number.
- 1-4 buttons in All tasks: pale fill, coloured border, dark number; the current one filled and ringed.
- On touch screens, tick boxes, status, ⋮, tabs and icon buttons have a 44 x 44 px tap area.
- Every task opens by keyboard: its title is a button. Icon-only controls have a name.
- Line icons replace emoji in the interface. "Matrix" everywhere, never "board".
- Colour still only means a quadrant.
