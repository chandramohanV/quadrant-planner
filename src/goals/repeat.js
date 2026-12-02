// Repeating practice tasks: when the next session is due, and what ticking one off does. Mirrored in public/sync.js.
import { addDays, daysBetween, weekdayOf } from "../shared/dates.js";

export const REPEATS = ["daily", "weekdays", "weekly"];
const DAYS_PER_WEEK = 7;
const SATURDAY = 6;
const SUNDAY = 0;

const later = (a, b) => (a > b ? a : b);
const isWeekend = date => [SATURDAY, SUNDAY].includes(weekdayOf(date));

export function nextOccurrence(repeat, date, today) {
  if (repeat === "weekly") {
    let next = addDays(date, DAYS_PER_WEEK);
    while (next <= today) next = addDays(next, DAYS_PER_WEEK);
    return next;
  }
  let next = addDays(later(date, today), 1);
  if (repeat === "weekdays") while (isWeekend(next)) next = addDays(next, 1);
  return next;
}

// Ticking a repeating task records a session: it counts, keeps or restarts the streak, and moves to the next date.
export function recordSession(task, today) {
  const date = nextOccurrence(task.repeat, task.date, today);
  const shift = daysBetween(task.date, date);
  const remindAt = task.remindAt ? `${addDays(task.remindAt.slice(0, 10), shift)}${task.remindAt.slice(10)}` : "";
  const isOnTime = today <= task.date;
  return { ...task, date, remindAt, streak: isOnTime ? task.streak + 1 : 1, doneCount: task.doneCount + 1 };
}
