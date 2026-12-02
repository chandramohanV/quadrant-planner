// MCP tools for Quadrant: their definitions, and pure functions that read or change the {boards, tasks} state.
import { REMIND_CHANNELS, REMIND_BEFORE_MINUTES, DEFAULT_REMIND_BEFORE, REMIND_AT_PATTERN, reminderDefaults, followQuadrant } from "./state.js";
import { todayIn, isRealDate, addDays } from "./dates.js";
import { REPEATS, recordSession } from "./repeat.js";

// Re-exported: the MCP server and older imports use them from here.
export { todayIn, addDays };

export const QUADRANT_NAMES = { 1: "Do first", 2: "Schedule", 3: "Delegate", 4: "Eliminate" };
// Same wording as the app's calendar export.
const QUADRANT_SUBTITLES = { 1: "Urgent & important", 2: "Important, not urgent", 3: "Urgent, not important", 4: "Neither urgent nor important" };
const GOOGLE_CALENDAR_URL = "https://calendar.google.com/calendar/render";
const DEFAULT_MINUTES = 30;
const MAX_MINUTES = 24 * 60;
const WEEK_DAYS = 7;
// Goal work is usually important but not urgent.
const GOAL_QUADRANT = 2;
const DEFAULT_QUADRANT = 1;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// Expected input problems; runTool turns them into tool errors the AI can read and correct.
class ToolInputError extends Error {}
const fail = message => { throw new ToolInputError(message); };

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

function checkRepeat(value) {
  if (value === "") return value;
  if (!REPEATS.includes(value)) fail(`repeat must be one of ${REPEATS.join(", ")}, or "" to stop repeating`);
  return value;
}

function checkTargetDate(value) {
  if (value !== "" && !isRealDate(value)) fail(`target_date "${value}" must be a real date in YYYY-MM-DD form`);
  return value;
}

function checkDeadline(date, time) {
  if (date !== "" && !isRealDate(date)) fail(`due_date "${date}" is not a real date in YYYY-MM-DD form`);
  if (time !== "" && !TIME_PATTERN.test(time)) fail(`due_time "${time}" must be HH:MM in 24-hour time`);
  if (time !== "" && date === "") fail("due_time needs a due_date");
}

/* ---------- lookups and output ---------- */

// Finds an item by id, or by its name compared without case, failing with the choices when it's ambiguous or missing.
function resolveByName(items, ref, nameOf, { one, many, hint }) {
  const byId = items.find(item => item.id === ref);
  if (byId) return byId;
  const wanted = String(ref).trim().toLowerCase();
  const matches = items.filter(item => nameOf(item).trim().toLowerCase() === wanted);
  if (matches.length === 1) return matches[0];
  const listed = list => list.map(item => `${nameOf(item)} (${item.id})`).join(", ");
  if (matches.length > 1) fail(`"${ref}" matches several ${many}; use an id: ${listed(matches)}`);
  return fail(items.length ? `No ${one} "${ref}". Available: ${listed(items)}` : `No ${one} "${ref}". ${hint}`);
}

const resolveMatrix = (boards, ref) => resolveByName(boards, ref, b => b.name, { one: "matrix", many: "matrices", hint: "Create one with add_matrix." });
const resolveGoal = (goals, ref) => resolveByName(goals, ref, g => g.title, { one: "goal", many: "goals", hint: "Create one with add_goal." });

function resolveStage(goal, ref) {
  const byName = goal.stages.find(s => s.id === ref || s.title.trim().toLowerCase() === String(ref).trim().toLowerCase());
  return byName ?? fail(`No stage "${ref}" in "${goal.title}". Stages: ${goal.stages.map(s => s.title).join(", ") || "none yet (add one with add_stage)"}`);
}

function requireGoalMatrix(goal, boardId, boards) {
  if (boardId === goal.boardId) return;
  const name = boards.find(b => b.id === goal.boardId)?.name ?? goal.boardId;
  fail(`Goal "${goal.title}" is in the matrix ${name}; leave matrix out or use ${name}`);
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

function taskView(task, state, timeZone) {
  const matrix = state.boards.find(b => b.id === task.boardId)?.name ?? "";
  const goal = state.goals.find(g => g.id === task.goalId);
  return {
    id: task.id, title: task.title, matrix, quadrant: task.q, quadrant_name: QUADRANT_NAMES[task.q],
    due_date: task.date, due_time: task.time, duration_minutes: task.dur, notes: task.notes, done: task.done,
    remind_by: task.remindBy ?? [], remind_before: task.remindBefore ?? DEFAULT_REMIND_BEFORE, remind_at: task.remindAt ?? "",
    calendar_link: googleCalendarLink(task, matrix, timeZone),
    goal: goal?.title ?? "", stage: goal?.stages.find(s => s.id === task.stageId)?.title ?? "", repeat: task.repeat ?? "",
    ...(task.repeat ? { next_date: task.date, streak: task.streak, sessions: task.doneCount } : {}),
  };
}

function goalView(goal, state) {
  const tasks = state.tasks.filter(t => t.goalId === goal.id);
  const oneOff = tasks.filter(t => !t.repeat);
  const counts = list => ({ open: list.filter(t => !t.done).length, done: list.filter(t => t.done).length });
  return {
    id: goal.id, title: goal.title, matrix: state.boards.find(b => b.id === goal.boardId)?.name ?? "", why: goal.why,
    target_date: goal.targetDate, done: goal.done, progress: { done: oneOff.filter(t => t.done).length, total: oneOff.length },
    stages: goal.stages.map(s => ({ id: s.id, title: s.title, ...counts(tasks.filter(t => t.stageId === s.id)) })),
    practice: tasks.filter(t => t.repeat).map(t => ({ id: t.id, title: t.title, repeat: t.repeat, next_date: t.date, streak: t.streak, sessions: t.doneCount })),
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
  const goal = args.goal === undefined ? null : resolveGoal(state.goals, args.goal);
  const quadrant = args.quadrant === undefined ? null : checkQuadrant(args.quadrant);
  const status = STATUS_FILTERS[args.status ?? "open"] ?? fail('status must be "open", "done" or "all"');
  const due = DUE_FILTERS[args.due ?? "any"] ?? fail('due must be "overdue", "today", "week" or "any"');
  const search = typeof args.search === "string" ? args.search.toLowerCase() : "";
  const tasks = state.tasks.filter(t => (!board || t.boardId === board.id) && (!goal || t.goalId === goal.id)
    && (!quadrant || t.q === quadrant) && status(t) && due(t, today)
    && (!search || `${t.title}\n${t.notes}`.toLowerCase().includes(search)));
  return { result: { today, count: tasks.length, tasks: tasks.map(t => taskView(t, state, timeZone)) } };
}

// A repeating task always has a date: the next session. Without one it starts today.
function requireRepeatDate(task, today) {
  return task.repeat && !task.date ? { ...task, date: today } : task;
}

function addTask(args, { state, newId, now, today, timeZone }) {
  const goal = args.goal ? resolveGoal(state.goals, args.goal) : null;
  const board = args.matrix !== undefined ? resolveMatrix(state.boards, args.matrix)
    : goal ? state.boards.find(b => b.id === goal.boardId) : state.boards[0] ?? fail("Create a matrix first");
  if (goal) requireGoalMatrix(goal, board.id, state.boards);
  if (args.stage && !goal) fail("stage needs a goal: pass goal too");
  const stage = args.stage ? resolveStage(goal, args.stage) : null;
  const date = args.due_date ?? "";
  const time = args.due_time ?? "";
  checkDeadline(date, time);
  const defaultQuadrant = goal ? GOAL_QUADRANT : DEFAULT_QUADRANT;
  const q = args.quadrant === undefined ? defaultQuadrant : checkQuadrant(args.quadrant);
  const task = requireRepeatDate({
    id: newId(), boardId: board.id, q,
    title: requireText(args.title, "title"), notes: typeof args.notes === "string" ? args.notes : "", date, time,
    dur: args.duration_minutes === undefined ? DEFAULT_MINUTES : checkMinutes(args.duration_minutes), done: false,
    created: now,
    ...applyReminderArgs(reminderDefaults(q), args),
    goalId: goal?.id ?? "", stageId: stage?.id ?? "", repeat: args.repeat === undefined ? "" : checkRepeat(args.repeat),
    streak: 0, doneCount: 0,
  }, today);
  const next = { ...state, tasks: [...state.tasks, task] };
  return { state: next, result: taskView(task, next, timeZone) };
}

// Applies matrix, goal and stage arguments together, so a task never ends up in a goal outside its matrix.
function applyPlacementArgs(task, args, state) {
  const placed = { ...task };
  if (args.matrix !== undefined) placed.boardId = resolveMatrix(state.boards, args.matrix).id;
  if (args.goal === "") Object.assign(placed, { goalId: "", stageId: "" });
  else if (args.goal !== undefined) {
    const goal = resolveGoal(state.goals, args.goal);
    if (args.matrix !== undefined) requireGoalMatrix(goal, placed.boardId, state.boards);
    const keepsStage = goal.stages.some(s => s.id === placed.stageId);
    Object.assign(placed, { boardId: goal.boardId, goalId: goal.id, stageId: keepsStage ? placed.stageId : "" });
  }
  const goal = state.goals.find(g => g.id === placed.goalId);
  if (goal && goal.boardId !== placed.boardId) Object.assign(placed, { goalId: "", stageId: "" });
  if (args.stage === "") placed.stageId = "";
  else if (args.stage !== undefined) {
    const current = state.goals.find(g => g.id === placed.goalId) ?? fail("stage needs a goal: pass goal too");
    placed.stageId = resolveStage(current, args.stage).id;
  }
  return placed;
}

function updateTask(args, { state, today, timeZone }) {
  const current = findTask(state.tasks, args.id);
  let updated = args.quadrant === undefined ? { ...current } : followQuadrant(current, checkQuadrant(args.quadrant));
  if (args.title !== undefined) updated.title = requireText(args.title, "title");
  updated = applyPlacementArgs(updated, args, state);
  if (args.due_date !== undefined) updated.date = args.due_date;
  if (args.due_time !== undefined) updated.time = args.due_time;
  if (args.duration_minutes !== undefined) updated.dur = checkMinutes(args.duration_minutes);
  if (args.notes !== undefined) updated.notes = String(args.notes);
  if (args.repeat !== undefined) updated = requireRepeatDate({ ...updated, repeat: checkRepeat(args.repeat) }, today);
  updated = { ...updated, ...applyReminderArgs(updated, args) };
  checkDeadline(updated.date, updated.time);
  if (updated.repeat && !updated.date) fail("A repeating task needs a due_date; pass repeat \"\" to stop it repeating first");
  const next = replaceTask(state, updated);
  return { state: next, result: taskView(updated, next, timeZone) };
}

// Ticking a repeating task records a practice session and moves it to its next date; it never becomes done.
function completeTask(args, { state, today, timeZone }) {
  const current = findTask(state.tasks, args.id);
  const isDone = args.done ?? true;
  const updated = current.repeat && isDone ? recordSession(current, today) : { ...current, done: isDone };
  const next = replaceTask(state, updated);
  return { state: next, result: taskView(updated, next, timeZone) };
}

/* ---------- goals ---------- */

const GOAL_STATUS_FILTERS = { open: goal => !goal.done, done: goal => goal.done, all: () => true };

function listGoals(args, { state }) {
  const board = args.matrix === undefined ? null : resolveMatrix(state.boards, args.matrix);
  const status = GOAL_STATUS_FILTERS[args.status ?? "open"] ?? fail('status must be "open", "done" or "all"');
  const goals = state.goals.filter(g => (!board || g.boardId === board.id) && status(g));
  return { result: { goals: goals.map(g => goalView(g, state)) } };
}

function stageTitles(value, newId) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail("stages must be a list of stage titles, in order");
  return value.map(title => ({ id: newId(), title: requireText(title, "each stage title") }));
}

function addGoal(args, { state, newId, now }) {
  const title = requireText(args.title, "title");
  const targetDate = checkTargetDate(args.target_date ?? "");
  let boards = state.boards;
  let board;
  if (args.new_matrix === true) {
    board = { id: newId(), name: title };
    boards = [...boards, board];
  } else if (args.matrix !== undefined) {
    board = resolveMatrix(boards, args.matrix);
  } else {
    fail("Pass matrix (an existing matrix) or new_matrix: true to give the goal a matrix of its own");
  }
  const stages = stageTitles(args.stages, newId);
  const goal = { id: newId(), boardId: board.id, title, why: typeof args.why === "string" ? args.why.trim() : "", targetDate,
    done: false, created: now, stages };
  const next = { ...state, boards, goals: [...state.goals, goal] };
  return { state: next, result: goalView(goal, next) };
}

function addStage(args, { state, newId }) {
  const goal = resolveGoal(state.goals, args.goal);
  const updated = { ...goal, stages: [...goal.stages, { id: newId(), title: requireText(args.title, "title") }] };
  const next = { ...state, goals: state.goals.map(g => (g.id === goal.id ? updated : g)) };
  return { state: next, result: goalView(updated, next) };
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
const goalRef = { type: "string", description: "Goal title (case-insensitive) or id. The task moves to the goal's matrix. \"\" unlinks it." };
const stageRef = { type: "string", description: "Stage title (case-insensitive) or id, within the goal. \"\" for no stage." };
const repeatField = { type: "string", enum: ["", ...REPEATS],
  description: "Repeating practice: daily, weekdays or weekly. due_date is the next session (today if not given). Completing it records a session and moves it to the next date. \"\" stops repeating." };
const taskGoalFields = { goal: goalRef, stage: stageRef, repeat: repeatField };

const DEFINITIONS = [
  { name: "list_matrices", handler: listMatrices, description: "List matrices (task boards) with open and done counts.",
    inputSchema: schema({}) },
  { name: "list_tasks", handler: listTasks, description: "List tasks with filters. Returns today's date for working out deadlines.",
    inputSchema: schema({
      matrix: matrixRef, quadrant: quadrantField,
      status: { type: "string", enum: ["open", "done", "all"], description: "Default open" },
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
      remind_by: remindBy, remind_before: remindBefore, remind_at: remindAt, ...taskGoalFields,
    }, ["title"]) },
  { name: "update_task", handler: updateTask, write: true,
    description: "Change a task's fields. Pass \"\" for due_date or due_time to clear it. Moving to another quadrant also moves reminders still on the old quadrant's defaults.",
    inputSchema: schema({
      id: { type: "string" }, title: { type: "string" }, matrix: matrixRef, quadrant: quadrantField, due_date: dueDate,
      due_time: dueTime, duration_minutes: { type: "integer", minimum: 1, maximum: MAX_MINUTES }, notes: { type: "string" },
      remind_by: remindBy, remind_before: remindBefore, remind_at: remindAt, ...taskGoalFields,
    }, ["id"]) },
  { name: "complete_task", handler: completeTask, write: true,
    description: "Mark a task done, or open again with done=false. For a repeating task this records a practice session (streak and count) and moves it to its next date.",
    inputSchema: schema({ id: { type: "string" }, done: { type: "boolean", description: "Default true" } }, ["id"]) },
  { name: "delete_task", handler: deleteTask, write: true, description: "Delete a task permanently.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]) },
  { name: "add_matrix", handler: addMatrix, write: true, description: "Create a new matrix.",
    inputSchema: schema({ name: { type: "string" } }, ["name"]) },
  { name: "rename_matrix", handler: renameMatrix, write: true, description: "Rename a matrix.",
    inputSchema: schema({ matrix: matrixRef, name: { type: "string" } }, ["matrix", "name"]) },
  { name: "list_goals", handler: listGoals,
    description: "List goals with their why, target date, progress of one-off tasks, stages with open/done counts, and repeating practice with streaks.",
    inputSchema: schema({ matrix: matrixRef, status: { type: "string", enum: ["open", "done", "all"], description: "Default open" } }) },
  { name: "add_goal", handler: addGoal, write: true,
    description: "Create a goal (something to learn or achieve) with optional ordered stages. Put it in an existing matrix, or give it its own with new_matrix. Then add tasks with add_task goal/stage, and repeating practice with repeat.",
    inputSchema: schema({
      title: { type: "string" }, why: { type: "string", description: "Why it matters; shown on the goal" },
      target_date: { type: "string", description: "Target date YYYY-MM-DD" }, matrix: { ...matrixRef, description: "Existing matrix for the goal" },
      new_matrix: { type: "boolean", description: "true: create a matrix named after the goal" },
      stages: { type: "array", items: { type: "string" }, description: "Stage titles in order, e.g. [\"Basics\", \"Conversation\"]" },
    }, ["title"]) },
  { name: "add_stage", handler: addStage, write: true, description: "Add a stage to the end of a goal.",
    inputSchema: schema({ goal: { type: "string", description: "Goal title or id" }, title: { type: "string" } }, ["goal", "title"]) },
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
