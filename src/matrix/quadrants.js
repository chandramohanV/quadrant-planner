// The four quadrants and the reminder settings each one gives a task. Mirrored in public/sync.js.
export const QUADRANT_NAMES = { 1: "Do first", 2: "Schedule", 3: "Delegate", 4: "Eliminate" };
export const isQuadrant = value => Number.isInteger(value) && value >= 1 && value <= 4;

export const REMIND_CHANNELS = ["phone", "email"];
export const REMIND_BEFORE_MINUTES = [0, 15, 60, 1440];
export const DEFAULT_REMIND_BEFORE = 60;
// A local wall-clock moment, the shape an <input type="datetime-local"> gives.
export const REMIND_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

// Higher-priority quadrants remind sooner and on more channels.
const QUADRANT_REMINDERS = {
  1: { remindBy: ["phone", "email"], remindBefore: 60 },
  2: { remindBy: ["email"], remindBefore: 1440 },
  3: { remindBy: ["email"], remindBefore: 0 },
  4: { remindBy: [], remindBefore: DEFAULT_REMIND_BEFORE },
};

export function reminderDefaults(q) {
  const { remindBy, remindBefore } = QUADRANT_REMINDERS[q];
  return { remindBy: [...remindBy], remindBefore, remindAt: "" };
}

const hasQuadrantDefaults = task => {
  const defaults = reminderDefaults(task.q);
  return task.remindAt === "" && task.remindBefore === defaults.remindBefore
    && task.remindBy.join() === defaults.remindBy.join();
};

// Reminders the owner never changed move with the task to its new quadrant; changed ones are kept.
export function followQuadrant(task, q) {
  return hasQuadrantDefaults(task) ? { ...task, q, ...reminderDefaults(q) } : { ...task, q };
}
