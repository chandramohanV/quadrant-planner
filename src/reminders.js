// Decides which reminders are due: deadlines in the owner's time zone, lead times, and once-per-deadline keys.
import { QUADRANT_NAMES, todayIn, addDays } from "./tools.js";

const DATE_ONLY_TIME = "09:00";
const MINUTE_MS = 60 * 1000;
const CATCH_UP_MS = 24 * 60 * MINUTE_MS;

// How far the zone's wall clock is ahead of UTC at a given instant.
function zoneOffsetMs(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  }).formatToParts(instant).map(p => [p.type, Number(p.value)]));
  const wallClockAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return wallClockAsUtc - Math.floor(instant / MINUTE_MS) * MINUTE_MS;
}

// Wall-clock date and time in a zone → epoch ms. The second pass corrects for a DST change between guess and answer.
export function zonedTimeToUtc(date, time, timeZone) {
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hours, minutes);
  const firstGuess = wallClockAsUtc - zoneOffsetMs(wallClockAsUtc, timeZone);
  return wallClockAsUtc - zoneOffsetMs(firstGuess, timeZone);
}

function whenText(task, now, timeZone) {
  const today = todayIn(timeZone, new Date(now));
  const day = task.date === today ? "today" : task.date === addDays(today, 1) ? "tomorrow" : `on ${task.date}`;
  if (!task.time) return { sentence: `is due ${day}`, short: `Due ${day}` };
  const prefix = day === "today" ? "" : `${day} `;
  return { sentence: `is due ${prefix}at ${task.time}`, short: `Due ${prefix}at ${task.time}` };
}

function reminderText(task, matrixName, isOverdue, now, timeZone) {
  const where = `${matrixName} · ${QUADRANT_NAMES[task.q]}`;
  const when = isOverdue ? { sentence: "is now overdue", short: "Overdue" } : whenText(task, now, timeZone);
  return { text: `⏰ ${task.title} ${when.sentence} (${where})`, title: `⏰ ${task.title}`, body: `${when.short} · ${where}` };
}

export const sentKey = (taskId, channel, dueKey) => `${taskId}|${channel}|${dueKey}`;

export function dueReminders(state, sentKeys, now, timeZone) {
  const boardNames = new Map(state.boards.map(b => [b.id, b.name]));
  const reminders = [];
  for (const task of state.tasks) {
    if (task.done || !task.date || !task.remindBy?.length) continue;
    const time = task.time || DATE_ONLY_TIME;
    const deadline = zonedTimeToUtc(task.date, time, timeZone);
    const fireAt = deadline - task.remindBefore * MINUTE_MS;
    if (now < fireAt || now > deadline + CATCH_UP_MS) continue;
    const dueKey = `${task.date}T${time}/${task.remindBefore}`;
    const message = reminderText(task, boardNames.get(task.boardId) ?? "", now > deadline, now, timeZone);
    for (const channel of task.remindBy) {
      if (!sentKeys.has(sentKey(task.id, channel, dueKey))) reminders.push({ taskId: task.id, channel, dueKey, ...message });
    }
  }
  return reminders;
}
