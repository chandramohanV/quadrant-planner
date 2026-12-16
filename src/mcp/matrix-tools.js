// MCP tools for matrices and their tasks: list, add, update, complete and delete tasks, and add or rename matrices.
import { isRealDate, addDays } from "../shared/dates.js";
import { REMIND_CHANNELS, REMIND_BEFORE_MINUTES, REMIND_AT_PATTERN, reminderDefaults, followQuadrant } from "../matrix/quadrants.js";
import { DEFAULT_MINUTES } from "../matrix/calendar.js";
import { recordSession } from "../goals/repeat.js";
import { fail, requireText, resolveMatrix, resolveGoal, schema, matrixRef, statusField, personaField, checkPersona, onPersonaBoard } from "./arguments.js";
import { taskView } from "./views.js";
import { setDone } from "../matrix/status.js";
import { DEFAULT_PERSONA } from "../personas/validate.js";
import { applyProgressArgs, stopTracking, progressField, blockedReasonField, progressFilter, progressFilterFor } from "./progress.js";
import {
  GOAL_QUADRANT, TASK_GOAL_SCHEMA, newTaskGoal, newTaskGoalFields, requireGoalMatrix, requireRepeatDate, applyPlacementArgs,
  applyRepeatArg, requireRepeatHasDate,
} from "./goal-tools.js";

const MAX_MINUTES = 24 * 60;
const WEEK_DAYS = 7;
const DEFAULT_QUADRANT = 1;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/* ---------- argument checks ---------- */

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

function findTask(tasks, id) {
  return tasks.find(t => t.id === id) ?? fail(`No task with id "${id}". Use list_tasks to find ids.`);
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
  const inPersona = onPersonaBoard(state.boards, args.persona);
  const matrices = state.boards.filter(b => inPersona(b.id)).map(b => {
    const tasks = state.tasks.filter(t => t.boardId === b.id);
    return { id: b.id, name: b.name, persona: b.persona, open_tasks: tasks.filter(t => !t.done).length, done_tasks: tasks.filter(t => t.done).length };
  });
  return { result: { matrices } };
}

function listTasks(args, { state, today, timeZone }) {
  const board = args.matrix === undefined ? null : resolveMatrix(state.boards, args.matrix);
  const goal = args.goal === undefined ? null : resolveGoal(state.goals, args.goal);
  const quadrant = args.quadrant === undefined ? null : checkQuadrant(args.quadrant);
  const status = STATUS_FILTERS[args.status ?? "open"] ?? fail('status must be "open", "done" or "all"');
  const progress = args.progress === undefined ? () => true : progressFilterFor(args.progress);
  const due = DUE_FILTERS[args.due ?? "any"] ?? fail('due must be "overdue", "today", "week" or "any"');
  const search = typeof args.search === "string" ? args.search.toLowerCase() : "";
  const inPersona = onPersonaBoard(state.boards, args.persona);
  const tasks = state.tasks.filter(t => (!board || t.boardId === board.id) && inPersona(t.boardId) && (!goal || t.goalId === goal.id)
    && (!quadrant || t.q === quadrant) && status(t) && progress(t) && due(t, today)
    && (!search || `${t.title}\n${t.notes}`.toLowerCase().includes(search)));
  return { result: { today, count: tasks.length, tasks: tasks.map(t => taskView(t, state, timeZone)) } };
}

// The matrix a new task goes to: the one named, its goal's, or the first.
function newTaskMatrix(args, goal, boards) {
  if (args.matrix !== undefined) return resolveMatrix(boards, args.matrix);
  if (goal) return boards.find(b => b.id === goal.boardId);
  return boards[0] ?? fail("Create a matrix first");
}

function addTask(args, { state, newId, now, today, timeZone }) {
  const { goal, stage } = newTaskGoal(args, state);
  const board = newTaskMatrix(args, goal, state.boards);
  if (goal) requireGoalMatrix(goal, board.id, state.boards);
  const date = args.due_date ?? "";
  const time = args.due_time ?? "";
  checkDeadline(date, time);
  const defaultQuadrant = goal ? GOAL_QUADRANT : DEFAULT_QUADRANT;
  const q = args.quadrant === undefined ? defaultQuadrant : checkQuadrant(args.quadrant);
  const task = requireRepeatDate({
    id: newId(), boardId: board.id, q,
    title: requireText(args.title, "title"), notes: typeof args.notes === "string" ? args.notes : "", date, time,
    dur: args.duration_minutes === undefined ? DEFAULT_MINUTES : checkMinutes(args.duration_minutes), done: false, status: "", blockedReason: "", doneAt: 0,
    created: now,
    ...applyReminderArgs(reminderDefaults(q), args),
    ...newTaskGoalFields(args, goal, stage),
  }, today);
  const tracked = applyProgressArgs(task, args, now);
  const next = { ...state, tasks: [...state.tasks, tracked] };
  return { state: next, result: taskView(tracked, next, timeZone) };
}

function updateTask(args, { state, today, now, timeZone }) {
  const current = findTask(state.tasks, args.id);
  let updated = args.quadrant === undefined ? { ...current } : followQuadrant(current, checkQuadrant(args.quadrant));
  if (args.title !== undefined) updated.title = requireText(args.title, "title");
  updated = applyPlacementArgs(updated, args, state);
  if (args.due_date !== undefined) updated.date = args.due_date;
  if (args.due_time !== undefined) updated.time = args.due_time;
  if (args.duration_minutes !== undefined) updated.dur = checkMinutes(args.duration_minutes);
  if (args.notes !== undefined) updated.notes = String(args.notes);
  updated = applyRepeatArg(updated, args, today);
  if (updated.repeat) updated = stopTracking(updated);
  updated = applyProgressArgs(updated, args, now);
  updated = { ...updated, ...applyReminderArgs(updated, args) };
  checkDeadline(updated.date, updated.time);
  requireRepeatHasDate(updated);
  const next = replaceTask(state, updated);
  return { state: next, result: taskView(updated, next, timeZone) };
}

// Ticking a repeating task records a practice session and moves it to its next date; it never becomes done.
function completeTask(args, { state, today, now, timeZone }) {
  const current = findTask(state.tasks, args.id);
  const isDone = args.done ?? true;
  const updated = current.repeat && isDone ? recordSession(current, today) : setDone(current, isDone, now);
  const next = replaceTask(state, updated);
  return { state: next, result: taskView(updated, next, timeZone) };
}

function deleteTask(args, { state }) {
  const removed = findTask(state.tasks, args.id);
  return { state: { ...state, tasks: state.tasks.filter(t => t.id !== removed.id) }, result: { deleted: removed.id, title: removed.title } };
}

function addMatrix(args, { state, newId }) {
  const board = { id: newId(), name: requireText(args.name, "name"), persona: args.persona === undefined ? DEFAULT_PERSONA : checkPersona(args.persona) };
  return { state: { ...state, boards: [...state.boards, board] }, result: board };
}

// A persona's default matrix must be one of its own, so moving that matrix away clears the default.
function clearDefaultsOf(personas, board) {
  return personas.map(p => (p.defaultBoardId === board.id && p.id !== board.persona ? { ...p, defaultBoardId: "" } : p));
}

function renameMatrix(args, { state }) {
  const current = resolveMatrix(state.boards, args.matrix);
  if (args.name === undefined && args.persona === undefined) fail("Pass name, persona or both");
  const board = { ...current, name: args.name === undefined ? current.name : requireText(args.name, "name"),
    persona: args.persona === undefined ? current.persona : checkPersona(args.persona) };
  const boards = state.boards.map(b => (b.id === board.id ? board : b));
  return { state: { ...state, boards, personas: clearDefaultsOf(state.personas, board) }, result: board };
}

/* ---------- definitions ---------- */

const quadrantField = { type: "integer", minimum: 1, maximum: 4, description: "1 Do first, 2 Schedule, 3 Delegate, 4 Eliminate" };
const dueDate = { type: "string", description: "Deadline date YYYY-MM-DD in the owner's time zone" };
const dueTime = { type: "string", description: "Deadline time HH:MM (24h); needs due_date" };
const remindBy = { type: "array", items: { type: "string", enum: REMIND_CHANNELS },
  description: "Reminder channels: phone (push notification) and/or email. [] turns reminders off. "
    + "New tasks default by quadrant: 1 phone+email, 2 and 3 email, 4 none." };
const remindBefore = { type: "integer", enum: REMIND_BEFORE_MINUTES,
  description: "Minutes before the deadline to remind: 0 (at the deadline), 15, 60 or 1440 (1 day). Date-only deadlines count as 09:00. "
    + "New tasks default by quadrant: 1 → 60, 2 → 1440, 3 → 0." };
const remindAt = { type: "string",
  description: "Remind at this exact local moment YYYY-MM-DDTHH:MM instead of before the deadline; works without a deadline. \"\" clears it." };

export const MATRIX_TOOLS = [
  { name: "list_matrices", handler: listMatrices, description: "List matrices (task boards) with open and done counts.",
    inputSchema: schema({ persona: personaField }) },
  { name: "list_tasks", handler: listTasks, description: "List tasks with filters. Returns today's date for working out deadlines.",
    inputSchema: schema({
      matrix: matrixRef, persona: personaField, quadrant: quadrantField, status: statusField, progress: progressFilter,
      due: { type: "string", enum: ["overdue", "today", "week", "any"], description: "week = today and the next 6 days" },
      search: { type: "string", description: "Case-insensitive text in title or notes" },
      goal: { type: "string", description: "Only tasks of this goal (title or id)" },
    }) },
  { name: "add_task", handler: addTask, write: true,
    description: "Add a task. A deadline (due_date, optional due_time) is when it must be finished; overdue tasks show red in the app.",
    inputSchema: schema({
      title: { type: "string" }, matrix: { ...matrixRef, description: "Default: the first matrix" },
      quadrant: { ...quadrantField, description: "Default 1, or 2 for a goal's task. " + quadrantField.description }, due_date: dueDate, due_time: dueTime,
      duration_minutes: { type: "integer", minimum: 1, maximum: MAX_MINUTES, description: "Default 30" }, notes: { type: "string" },
      remind_by: remindBy, remind_before: remindBefore, remind_at: remindAt, ...TASK_GOAL_SCHEMA,
      progress: progressField, blocked_reason: blockedReasonField,
    }, ["title"]) },
  { name: "update_task", handler: updateTask, write: true,
    description: "Change a task's fields. Pass \"\" for due_date or due_time to clear it. Moving to another quadrant also moves reminders still on the old quadrant's defaults.",
    inputSchema: schema({
      id: { type: "string" }, title: { type: "string" }, matrix: matrixRef, quadrant: quadrantField, due_date: dueDate,
      due_time: dueTime, duration_minutes: { type: "integer", minimum: 1, maximum: MAX_MINUTES }, notes: { type: "string" },
      remind_by: remindBy, remind_before: remindBefore, remind_at: remindAt, ...TASK_GOAL_SCHEMA,
      progress: progressField, blocked_reason: blockedReasonField,
    }, ["id"]) },
  { name: "complete_task", handler: completeTask, write: true,
    description: "Mark a task done, or open again with done=false. For a repeating task this records a practice session (streak and count) and moves it to its next date.",
    inputSchema: schema({ id: { type: "string" }, done: { type: "boolean", description: "Default true" } }, ["id"]) },
  { name: "delete_task", handler: deleteTask, write: true, description: "Delete a task. It can be restored with restore_deleted for 30 days.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]) },
  { name: "add_matrix", handler: addMatrix, write: true, description: "Create a new matrix.",
    inputSchema: schema({ name: { type: "string" }, persona: { ...personaField, description: "Default personal" } }, ["name"]) },
  { name: "rename_matrix", handler: renameMatrix, write: true, description: "Rename a matrix, or move it to another persona (Work or Personal), or both.",
    inputSchema: schema({ matrix: matrixRef, name: { type: "string" }, persona: personaField }, ["matrix"]) },
];
