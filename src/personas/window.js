// The reminder window of a persona: when a reminder that falls outside it may go out instead.
import { zonedTimeToUtc } from "../reminders/due.js";
import { todayIn, addDays, weekdayOf } from "../shared/dates.js";

const DAYS_IN_WEEK = 7;

// `atMs` when the window is open then (or there is none), else the next opening in the owner's time zone.
// Walks calendar dates so a DST change between today and the opening cannot shift it by an hour.
export function nextOpenMoment(persona, atMs, timeZone) {
  if (!persona.remindFrom) return atMs;
  const today = todayIn(timeZone, new Date(atMs));
  for (let offset = 0; offset <= DAYS_IN_WEEK; offset++) {
    const date = addDays(today, offset);
    if (!persona.remindDays.includes(weekdayOf(date))) continue;
    const opensAt = zonedTimeToUtc(date, persona.remindFrom, timeZone);
    const closesAt = zonedTimeToUtc(date, persona.remindTo, timeZone);
    if (atMs < opensAt) return opensAt;
    if (atMs < closesAt) return atMs;
  }
  // Unreachable with valid days; failing open sends the reminder rather than losing it.
  return atMs;
}
