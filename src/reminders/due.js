// Decides which reminders are due: a lead time before the deadline or an exact moment, in the owner's time zone,
// each sent once per setting.
import { QUADRANT_NAMES } from "../matrix/quadrants.js";
import { googleCalendarLink } from "../matrix/calendar.js";
import { todayIn, addDays } from "../shared/dates.js";
import { nextOpenMoment } from "../personas/window.js";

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

const deadlineOf = (task, timeZone) => (task.date ? zonedTimeToUtc(task.date, task.time || DATE_ONLY_TIME, timeZone) : null);

function whenText(task, now, timeZone) {
  const today = todayIn(timeZone, new Date(now));
  const day = task.date === today ? "today" : task.date === addDays(today, 1) ? "tomorrow" : `on ${task.date}`;
  if (!task.time) return { sentence: `is due ${day}`, short: `Due ${day}` };
  const prefix = day === "today" ? "" : `${day} `;
  return { sentence: `is due ${prefix}at ${task.time}`, short: `Due ${prefix}at ${task.time}` };
}

function reminderText(task, matrixName, now, timeZone) {
  const where = `${matrixName} · ${QUADRANT_NAMES[task.q]}`;
  const title = `⏰ ${task.title}`;
  const deadline = deadlineOf(task, timeZone);
  if (deadline === null) return { text: `⏰ Reminder: ${task.title} (${where})`, title, body: `Reminder · ${where}` };
  const when = now > deadline ? { sentence: "is now overdue", short: "Overdue" } : whenText(task, now, timeZone);
  return { text: `⏰ ${task.title} ${when.sentence} (${where})`, title, body: `${when.short} · ${where}` };
}

// When the reminder fires, until when a missed one may still go out, and the key that marks it as sent.
// An exact moment wins over the lead time; changing either gives a new key, which re-arms the reminder.
function scheduleOf(task, timeZone) {
  if (task.remindAt) {
    const [date, time] = task.remindAt.split("T");
    const fireAt = zonedTimeToUtc(date, time, timeZone);
    return { fireAt, lastChance: fireAt + CATCH_UP_MS, dueKey: `at:${task.remindAt}` };
  }
  if (!task.date) return null;
  const deadline = deadlineOf(task, timeZone);
  return {
    fireAt: deadline - task.remindBefore * MINUTE_MS,
    lastChance: deadline + CATCH_UP_MS,
    dueKey: `${task.date}T${task.time || DATE_ONLY_TIME}/${task.remindBefore}`,
  };
}

// A reminder outside its persona's window waits for the next opening, and gets a fresh catch-up period from there.
function withinWindow(schedule, personaId, personas = [], timeZone) {
  const persona = personas.find(p => p.id === personaId);
  if (!schedule || !persona) return schedule;
  const fireAt = nextOpenMoment(persona, schedule.fireAt, timeZone);
  return { ...schedule, fireAt, lastChance: Math.max(schedule.lastChance, fireAt + CATCH_UP_MS) };
}

export const sentKey = (taskId, channel, dueKey) => `${taskId}|${channel}|${dueKey}`;

export function dueReminders(state, sentKeys, now, timeZone) {
  const boardNames = new Map(state.boards.map(b => [b.id, b.name]));
  const personaOfBoard = new Map(state.boards.map(b => [b.id, b.persona]));
  const reminders = [];
  for (const task of state.tasks) {
    if (task.done || !task.remindBy?.length) continue;
    const schedule = withinWindow(scheduleOf(task, timeZone), personaOfBoard.get(task.boardId), state.personas, timeZone);
    if (!schedule || now < schedule.fireAt || now > schedule.lastChance) continue;
    const matrixName = boardNames.get(task.boardId) ?? "";
    const message = { ...reminderText(task, matrixName, now, timeZone), calendarLink: googleCalendarLink(task, matrixName, timeZone) };
    for (const channel of task.remindBy) {
      if (!sentKeys.has(sentKey(task.id, channel, schedule.dueKey))) {
        reminders.push({ taskId: task.id, channel, dueKey: schedule.dueKey, ...message });
      }
    }
  }
  return reminders;
}
