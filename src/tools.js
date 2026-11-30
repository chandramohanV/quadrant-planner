// MCP tools for Quadrant: their definitions, and pure functions that read or change the {boards, tasks} state.
import { REMIND_CHANNELS, REMIND_BEFORE_MINUTES, DEFAULT_REMIND_BEFORE, REMIND_AT_PATTERN, reminderDefaults, followQuadrant } from "./state.js";

export const QUADRANT_NAMES = { 1: "Do first", 2: "Schedule", 3: "Delegate", 4: "Eliminate" };
// Same wording as the app's calendar export.
const QUADRANT_SUBTITLES = { 1: "Urgent & important", 2: "Important, not urgent", 3: "Urgent, not important", 4: "Neither urgent nor important" };
const GOOGLE_CALENDAR_URL = "https://calendar.google.com/calendar/render";
const DEFAULT_MINUTES = 30;
const MAX_MINUTES = 24 * 60;
const WEEK_DAYS = 7;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// Expected input problems; runTool turns them into tool errors the AI can read and correct.
class ToolInputError extends Error {}
const fail = message => { throw new ToolInputError(message); };

/* ---------- dates ---------- */

export function todayIn(timeZone, now) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function isRealDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/* ---------- argument checks ---------- */

function requireText(value, field) {
  if (typeof value !== "string" || !value.trim()) fail(`${field} must be a non-empty string`);
  return value.trim();
}

function checkQuadrant(value) {
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    fail("quadrant must be 1–4 (1 Do first, 2 Schedule, 3 Delegate, 4 Eliminate)");
  }
  return value;
}

function checkMinutes(value) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_MINUTES) fail(`duration_minutes must be 1–${MAX_MINUTES}`);
  return value;
}

function checkRemindBy(value) {
  const valid = Array.isArray(value) && value.every(c => REMIND_CHANNELS.includes(c));
  if (!valid) fail(`remind_by must be a list of: ${REMIND_CHANNELS.join(", ")}`);
  return REMIND_CHANNELS.filter(c => value.includes(c));
}

function checkRemindBefore(value) {
  if (!REMIND_BEFORE_MINUTES.includes(value)) {
    fail(`remind_before must be one of ${REMIND_BEFORE_MINUTES.slice(0, -1).join(", ")} or ${REMIND_BEFORE_MINUTES.at(-1)} minutes`);
  }
  return value;
}

function checkRemindAt(value) {
  if (value === "") return value;
  const valid = typeof value === "string" && REMIND_AT_PATTERN.test(value) && isRealDate(value.slice(0, 10));
  if (!valid) fail(`remind_at "${value}" must be a real local moment YYYY-MM-DDTHH:MM, or "" to clear it`);
  return value;
}

function checkDeadline(date, time) {
  if (date !== "" && !isRealDate(date)) fail(`due_date "${date}" is not a real date in YYYY-MM-DD form`);
  if (time !== "" && !TIME_PATTERN.test(time)) fail(`due_time "${time}" must be HH:MM in 24-hour time`);
  if (time !== "" && date === "") fail("due_time needs a due_date");
}

/* ---------- lookups and output ---------- */

function resolveMatrix(boards, ref) {
  const byId = boards.find(b => b.id === ref);
  if (byId) return byId;
  const wanted = String(ref).trim().toLowerCase();
  const matches = boards.filter(b => b.name.trim().toLowerCase() === wanted);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) fail(`"${ref}" matches several matrices; use an id: ${matches.map(b => `${b.name} (${b.id})`).join(", ")}`);
  return fail(`No matrix "${ref}". Available: ${boards.map(b => `${b.name} (${b.id})`).join(", ")}`);
}

function findTask(tasks, id) {
  return tasks.find(t => t.id === id) ?? fail(`No task with id "${id}". Use list_tasks to find ids.`);
}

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

function taskView(task, boards, timeZone) {
  const matrix = boards.find(b => b.id === task.boardId)?.name ?? "";
  return {
    id: task.id, title: task.title, matrix, quadrant: task.q, quadrant_name: QUADRANT_NAMES[task.q],
    due_date: task.date, due_time: task.time, duration_minutes: task.dur, notes: task.notes, done: task.done,
    remind_by: task.remindBy ?? [], remind_before: task.remindBefore ?? DEFAULT_REMIND_BEFORE, remind_at: task.remindAt ?? "",
    calendar_link: googleCalendarLink(task, matrix, timeZone),
  };
}

// Explicit reminder arguments override whatever the task (or its quadrant's defaults) had.
function applyReminderArgs(reminders, args) {
  const next = { ...reminders };
  if (args.remind_by !== undefined) next.remindBy = checkRemindBy(args.remind_by);
  if (args.remind_before !== undefined) next.remindBefore = checkRemindBefore(args.remind_before);
  if (args.remind_at !== undefined) next.remindAt = checkRemindAt(args.remind_at);
  return next;
}

const replaceTask = (state, updated) => ({ ...state, tasks: state.tasks.map(t => (t.id === updated.id ? updated : t)) });

/* ---------- tool handlers: (args, ctx) => {result, state?} ---------- */

const DUE_FILTERS = {
  any: () => true,
  overdue: (task, today) => task.date !== "" && task.date < today && !task.done,
  today: (task, today) => task.date === today,
  week: (task, today) => task.date !== "" && task.date >= today && task.date < addDays(today, WEEK_DAYS),
};
const STATUS_FILTERS = { open: task => !task.done, done: task => task.done, all: () => true };

function listMatrices(args, { state }) {
  const matrices = state.boards.map(b => {
    const tasks = state.tasks.filter(t => t.boardId === b.id);
    return { id: b.id, name: b.name, open_tasks: tasks.filter(t => !t.done).length, done_tasks: tasks.filter(t => t.done).length };
  });
  return { result: { matrices } };
}

function listTasks(args, { state, today, timeZone }) {
  const board = args.matrix === undefined ? null : resolveMatrix(state.boards, args.matrix);
  const quadrant = args.quadrant === undefined ? null : checkQuadrant(args.quadrant);
  const status = STATUS_FILTERS[args.status ?? "open"] ?? fail('status must be "open", "done" or "all"');
  const due = DUE_FILTERS[args.due ?? "any"] ?? fail('due must be "overdue", "today", "week" or "any"');
  const search = typeof args.search === "string" ? args.search.toLowerCase() : "";
  const tasks = state.tasks.filter(t => (!board || t.boardId === board.id) && (!quadrant || t.q === quadrant)
    && status(t) && due(t, today)
    && (!search || `${t.title}\n${t.notes}`.toLowerCase().includes(search)));
  return { result: { today, count: tasks.length, tasks: tasks.map(t => taskView(t, state.boards, timeZone)) } };
}

function addTask(args, { state, newId, now, timeZone }) {
  const board = args.matrix === undefined ? state.boards[0] ?? fail("Create a matrix first") : resolveMatrix(state.boards, args.matrix);
  const date = args.due_date ?? "";
  const time = args.due_time ?? "";
  checkDeadline(date, time);
  const q = args.quadrant === undefined ? 1 : checkQuadrant(args.quadrant);
  const task = {
    id: newId(), boardId: board.id, q,
    title: requireText(args.title, "title"), notes: typeof args.notes === "string" ? args.notes : "", date, time,
    dur: args.duration_minutes === undefined ? DEFAULT_MINUTES : checkMinutes(args.duration_minutes), done: false,
    created: now,
    ...applyReminderArgs(reminderDefaults(q), args),
  };
  const next = { ...state, tasks: [...state.tasks, task] };
  return { state: next, result: taskView(task, next.boards, timeZone) };
}

function updateTask(args, { state, timeZone }) {
  const current = findTask(state.tasks, args.id);
  let updated = args.quadrant === undefined ? { ...current } : followQuadrant(current, checkQuadrant(args.quadrant));
  if (args.title !== undefined) updated.title = requireText(args.title, "title");
  if (args.matrix !== undefined) updated.boardId = resolveMatrix(state.boards, args.matrix).id;
  if (args.due_date !== undefined) updated.date = args.due_date;
  if (args.due_time !== undefined) updated.time = args.due_time;
  if (args.duration_minutes !== undefined) updated.dur = checkMinutes(args.duration_minutes);
  if (args.notes !== undefined) updated.notes = String(args.notes);
  updated = { ...updated, ...applyReminderArgs(updated, args) };
  checkDeadline(updated.date, updated.time);
  const next = replaceTask(state, updated);
  return { state: next, result: taskView(updated, next.boards, timeZone) };
}

function completeTask(args, { state, timeZone }) {
  const updated = { ...findTask(state.tasks, args.id), done: args.done ?? true };
  const next = replaceTask(state, updated);
  return { state: next, result: taskView(updated, next.boards, timeZone) };
}

function deleteTask(args, { state }) {
  const removed = findTask(state.tasks, args.id);
  return { state: { ...state, tasks: state.tasks.filter(t => t.id !== removed.id) }, result: { deleted: removed.id, title: removed.title } };
}

function addMatrix(args, { state, newId }) {
  const board = { id: newId(), name: requireText(args.name, "name") };
  return { state: { ...state, boards: [...state.boards, board] }, result: board };
}

function renameMatrix(args, { state }) {
  const board = { ...resolveMatrix(state.boards, args.matrix), name: requireText(args.name, "name") };
  return { state: { ...state, boards: state.boards.map(b => (b.id === board.id ? board : b)) }, result: board };
}

/* ---------- definitions ---------- */

const matrixRef = { type: "string", description: "Matrix name (case-insensitive) or id" };
const quadrantField = { type: "integer", minimum: 1, maximum: 4, description: "1 Do first, 2 Schedule, 3 Delegate, 4 Eliminate" };
const dueDate = { type: "string", description: "Deadline date YYYY-MM-DD in the owner's time zone" };
const dueTime = { type: "string", description: "Deadline time HH:MM (24h); needs due_date" };
const schema = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const remindBy = { type: "array", items: { type: "string", enum: REMIND_CHANNELS },
  description: "Reminder channels: phone (push notification) and/or email. [] turns reminders off. "
    + "New tasks default by quadrant: 1 phone+email, 2 and 3 email, 4 none." };
const remindBefore = { type: "integer", enum: REMIND_BEFORE_MINUTES,
  description: "Minutes before the deadline to remind: 0 (at the deadline), 15, 60 or 1440 (1 day). Date-only deadlines count as 09:00. "
    + "New tasks default by quadrant: 1 → 60, 2 → 1440, 3 → 0." };
const remindAt = { type: "string",
  description: "Remind at this exact local moment YYYY-MM-DDTHH:MM instead of before the deadline; works without a deadline. \"\" clears it." };

const DEFINITIONS = [
  { name: "list_matrices", handler: listMatrices, description: "List matrices (task boards) with open and done counts.",
    inputSchema: schema({}) },
  { name: "list_tasks", handler: listTasks, description: "List tasks with filters. Returns today's date for working out deadlines.",
    inputSchema: schema({
      matrix: matrixRef, quadrant: quadrantField,
      status: { type: "string", enum: ["open", "done", "all"], description: "Default open" },
      due: { type: "string", enum: ["overdue", "today", "week", "any"], description: "week = today and the next 6 days" },
      search: { type: "string", description: "Case-insensitive text in title or notes" },
    }) },
  { name: "add_task", handler: addTask, write: true,
    description: "Add a task. A deadline (due_date, optional due_time) is when it must be finished; overdue tasks show red in the app.",
    inputSchema: schema({
      title: { type: "string" }, matrix: { ...matrixRef, description: "Default: the first matrix" },
      quadrant: { ...quadrantField, description: "Default 1. " + quadrantField.description }, due_date: dueDate, due_time: dueTime,
      duration_minutes: { type: "integer", minimum: 1, maximum: MAX_MINUTES, description: "Default 30" }, notes: { type: "string" },
      remind_by: remindBy, remind_before: remindBefore, remind_at: remindAt,
    }, ["title"]) },
  { name: "update_task", handler: updateTask, write: true,
    description: "Change a task's fields. Pass \"\" for due_date or due_time to clear it. Moving to another quadrant also moves reminders still on the old quadrant's defaults.",
    inputSchema: schema({
      id: { type: "string" }, title: { type: "string" }, matrix: matrixRef, quadrant: quadrantField, due_date: dueDate,
      due_time: dueTime, duration_minutes: { type: "integer", minimum: 1, maximum: MAX_MINUTES }, notes: { type: "string" },
      remind_by: remindBy, remind_before: remindBefore, remind_at: remindAt,
    }, ["id"]) },
  { name: "complete_task", handler: completeTask, write: true, description: "Mark a task done, or open again with done=false.",
    inputSchema: schema({ id: { type: "string" }, done: { type: "boolean", description: "Default true" } }, ["id"]) },
  { name: "delete_task", handler: deleteTask, write: true, description: "Delete a task permanently.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]) },
  { name: "add_matrix", handler: addMatrix, write: true, description: "Create a new matrix.",
    inputSchema: schema({ name: { type: "string" } }, ["name"]) },
  { name: "rename_matrix", handler: renameMatrix, write: true, description: "Rename a matrix.",
    inputSchema: schema({ matrix: matrixRef, name: { type: "string" } }, ["matrix", "name"]) },
];

export const TOOLS = DEFINITIONS.map(({ name, description, inputSchema, write = false }) => ({ name, description, inputSchema, write }));
const DEFINITIONS_BY_NAME = new Map(DEFINITIONS.map(d => [d.name, d]));

// Models sometimes send null for options they don't use, or misname a field; a misnamed field
// must fail loudly, or a deadline sent as "deadline" would be dropped while the call reports success.
function cleanArguments(args, definition) {
  if (args !== undefined && args !== null && (typeof args !== "object" || Array.isArray(args))) fail("arguments must be an object");
  const given = Object.fromEntries(Object.entries(args ?? {}).filter(([, value]) => value !== null));
  const allowed = Object.keys(definition.inputSchema.properties);
  const unknown = Object.keys(given).filter(key => !allowed.includes(key));
  if (unknown.length) fail(`Unknown argument(s) ${unknown.join(", ")} for ${definition.name}. Allowed: ${allowed.join(", ") || "none"}`);
  return given;
}

export function runTool(name, args, ctx) {
  const definition = DEFINITIONS_BY_NAME.get(name);
  if (!definition) return { ok: false, error: `Unknown tool "${name}"` };
  try {
    return { ok: true, ...definition.handler(cleanArguments(args, definition), ctx) };
  } catch (err) {
    if (err instanceof ToolInputError) return { ok: false, error: err.message };
    throw err;
  }
}
