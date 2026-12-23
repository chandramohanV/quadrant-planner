# Task menu: one-tap buttons

**Why:** the ⋮ menu on a task card had 11 lines plus one per other matrix. The owner wants only minimal options.

**Goal:** three rows, never growing. **Non-goals:** the matrix-tab, goal, stage and top ⋮ menus; drag to reorder.

## Approaches

Mockups: https://claude.ai/artifact/TAFFnXLzG8JfYmrQEEkmTa

- A, short text menu with second steps: calm, but every move takes two taps.
- **B, one-tap buttons (chosen by the owner):** frequent moves take one tap and it reuses the 1–4 quadrant buttons.
- C, no menu, drag handle: cleanest cards, but needs new touch dragging.

## Design

Opened as before (⋮ or long-press). Rows, top to bottom:

1. **Quadrant**: buttons 1 2 3 4 in the quadrant colours. The current one is marked and does nothing when tapped but close the menu. Another one moves the task and shows the "Moved to …" toast.
2. **Order**: Top, Up, Down. A move that isn't possible is disabled, so buttons never change place. All three are disabled for a completed task.
3. A divider, then **Delete** (red), with the existing Undo.

Each tap closes the menu. Buttons are at least 40px high and have accessible names.

Removed from the menu, still in the edit sheet (tap the card): edit, progress, Google Calendar, .ics, change matrix.
Code that only served the removed lines is deleted.
