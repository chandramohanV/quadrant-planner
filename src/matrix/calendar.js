// The Google Calendar link for a task, shared by the MCP tools and the reminders.
import { addDays } from "../shared/dates.js";
import { QUADRANT_NAMES } from "./quadrants.js";

// Same wording as the app's calendar export.
const QUADRANT_SUBTITLES = { 1: "Urgent & important", 2: "Important, not urgent", 3: "Urgent, not important", 4: "Neither urgent nor important" };
const GOOGLE_CALENDAR_URL = "https://calendar.google.com/calendar/render";
export const DEFAULT_MINUTES = 30;

// Local wall-clock stamp YYYYMMDDTHHMMSS, shifted by whole minutes (Date.UTC is only used as a calendar here).
function localStamp(date, time, addMinutes = 0) {
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day, hours, minutes + addMinutes));
  return shifted.toISOString().slice(0, 16).replace(/[-:]/g, "") + "00";
}

// Matches the app's gcalUrl(): a timed event in the owner's zone, or an all-day event when there is no time.
export function googleCalendarLink(task, matrixName, timeZone) {
  if (!task.date) return "";
  const details = (task.notes ? `${task.notes}\n\n` : "")
    + `Eisenhower: Q${task.q} · ${QUADRANT_NAMES[task.q]} (${QUADRANT_SUBTITLES[task.q]})`
    + (matrixName ? `\nBoard: ${matrixName}` : "");
  const dates = task.time
    ? `${localStamp(task.date, task.time)}/${localStamp(task.date, task.time, task.dur || DEFAULT_MINUTES)}`
    : `${task.date.replace(/-/g, "")}/${addDays(task.date, 1).replace(/-/g, "")}`;
  const params = new URLSearchParams({ action: "TEMPLATE", text: task.title, dates, details });
  if (task.time) params.set("ctz", timeZone);
  return `${GOOGLE_CALENDAR_URL}?${params}`;
}
