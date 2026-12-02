// Validates the app's {boards, tasks, goals} state and maps it to and from D1 rows.
import { isRealDate } from "./dates.js";
import { REPEATS } from "./repeat.js";

const isString = value => typeof value === "string";
const isInteger = value => Number.isInteger(value);
const isBoolean = value => typeof value === "boolean";
const isQuadrant = value => isInteger(value) && value >= 1 && value <= 4;
// Ids end up in HTML attributes on every device, so only allow characters that can never break out of one.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const isId = value => isString(value) && ID_PATTERN.test(value);

export const REMIND_CHANNELS = ["phone", "email"];
export const REMIND_BEFORE_MINUTES = [0, 15, 60, 1440];
export const DEFAULT_REMIND_BEFORE = 60;
// A local wall-clock moment, the shape an <input type="datetime-local"> gives.
export const REMIND_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const isRemindBy = value => Array.isArray(value) && value.every(c => REMIND_CHANNELS.includes(c))
  && new Set(value).size === value.length;
const isRemindBefore = value => REMIND_BEFORE_MINUTES.includes(value);
const isRemindAt = value => value === "" || (isString(value) && REMIND_AT_PATTERN.test(value));

// Higher-priority quadrants remind sooner and on more channels. Mirrored in public/sync.js.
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

const isOptionalId = value => value === "" || isId(value);
const isRepeat = value => value === "" || REPEATS.includes(value);
const isCount = value => isInteger(value) && value >= 0;
const isOptionalDate = value => value === "" || isRealDate(value);
const isStages = value => Array.isArray(value) && value.every(s => isPlainObject(s) && isId(s.id) && isString(s.title));

const BOARD_FIELDS = { id: isId, name: isString };
const GOAL_FIELDS = {
  id: isId, boardId: isId, title: isString, why: isString, targetDate: isOptionalDate, done: isBoolean, created: isInteger,
  stages: isStages,
};
const OUT_OF_DATE_APP = "This version of the app is out of date. Reload the page, then make your change again.";
const TASK_FIELDS = {
  id: isId, boardId: isId, q: isQuadrant, title: isString, notes: isString,
  date: isString, time: isString, dur: isInteger, done: isBoolean, created: isInteger,
};
// Added later; older app versions don't send them, so they fall back to defaults instead of failing.
const TASK_OPTIONAL_FIELDS = {
  remindBy: { check: isRemindBy, fallback: () => [] },
  remindBefore: { check: isRemindBefore, fallback: () => DEFAULT_REMIND_BEFORE },
  remindAt: { check: isRemindAt, fallback: () => "" },
  goalId: { check: isOptionalId, fallback: () => "" },
  stageId: { check: isOptionalId, fallback: () => "" },
  repeat: { check: isRepeat, fallback: () => "" },
  streak: { check: isCount, fallback: () => 0 },
  doneCount: { check: isCount, fallback: () => 0 },
};

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Returns the item with only the known fields, or the name of the first field that fails its check.
function pickFields(item, fields, optionalFields) {
  if (!isPlainObject(item)) return { error: "is not an object" };
  const picked = {};
  for (const [name, check] of Object.entries(fields)) {
    if (!check(item[name])) return { error: `has an invalid "${name}"` };
    picked[name] = item[name];
  }
  for (const [name, { check, fallback }] of Object.entries(optionalFields)) {
    if (item[name] === undefined) picked[name] = fallback();
    else if (check(item[name])) picked[name] = item[name];
    else return { error: `has an invalid "${name}"` };
  }
  return { picked };
}

function validateList(list, fields, label, optionalFields = {}) {
  if (!Array.isArray(list)) return { error: `${label}s must be an array` };
  const items = [];
  const ids = new Set();
  for (const [index, item] of list.entries()) {
    const { picked, error } = pickFields(item, fields, optionalFields);
    if (error) return { error: `${label} ${index} ${error}` };
    if (ids.has(picked.id)) return { error: `${label} id "${picked.id}" is repeated` };
    ids.add(picked.id);
    items.push(picked);
  }
  return { items, ids };
}

function goalProblem(goals, boardIds) {
  const stageIds = new Set();
  for (const goal of goals) {
    if (!boardIds.has(goal.boardId)) return `goal "${goal.id}" points to a board that does not exist`;
    for (const stage of goal.stages) {
      if (stageIds.has(stage.id)) return `stage id "${stage.id}" is repeated`;
      stageIds.add(stage.id);
    }
  }
  return null;
}

function taskProblem(task, boardIds, goalsById) {
  if (!boardIds.has(task.boardId)) return `task "${task.id}" points to a board that does not exist`;
  if (task.repeat && !isRealDate(task.date)) return `task "${task.id}" repeats, so it needs a date`;
  if (task.stageId && !task.goalId) return `task "${task.id}" has a stage but no goal`;
  if (!task.goalId) return null;
  const goal = goalsById.get(task.goalId);
  if (!goal) return `task "${task.id}" points to a goal that does not exist`;
  if (goal.boardId !== task.boardId) return `task "${task.id}" is in a different matrix from its goal`;
  if (task.stageId && !goal.stages.some(s => s.id === task.stageId)) return `task "${task.id}" points to a stage outside its goal`;
  return null;
}

export function validateState(body) {
  if (!isPlainObject(body)) return { ok: false, error: "Body must be a JSON object with boards, tasks and goals" };
  // Older app versions don't know goals; saving their copy would delete every goal, so refuse it.
  if (!Array.isArray(body.goals)) return { ok: false, error: OUT_OF_DATE_APP };
  const boards = validateList(body.boards, BOARD_FIELDS, "board");
  if (boards.error) return { ok: false, error: boards.error };
  const goals = validateList(body.goals, GOAL_FIELDS, "goal");
  if (goals.error) return { ok: false, error: goals.error };
  const goalItems = goals.items.map(g => ({ ...g, stages: g.stages.map(({ id, title }) => ({ id, title })) }));
  const tasks = validateList(body.tasks, TASK_FIELDS, "task", TASK_OPTIONAL_FIELDS);
  if (tasks.error) return { ok: false, error: tasks.error };
  const linkError = goalProblem(goalItems, boards.ids);
  if (linkError) return { ok: false, error: linkError };
  const goalsById = new Map(goalItems.map(g => [g.id, g]));
  for (const task of tasks.items) {
    const problem = taskProblem(task, boards.ids, goalsById);
    if (problem) return { ok: false, error: problem };
  }
  return { ok: true, state: { boards: boards.items, tasks: tasks.items, goals: goalItems } };
}

const boardFromRow = row => ({ id: row.id, name: row.name });
const taskFromRow = row => ({
  id: row.id, boardId: row.board_id, q: row.q, title: row.title, notes: row.notes, date: row.date, time: row.time,
  dur: row.dur, done: row.done === 1, created: row.created,
  remindBy: row.remind_by ? row.remind_by.split(",") : [], remindBefore: row.remind_before ?? DEFAULT_REMIND_BEFORE,
  remindAt: row.remind_at ?? "",
  goalId: row.goal_id ?? "", stageId: row.stage_id ?? "", repeat: row.repeat ?? "", streak: row.streak ?? 0,
  doneCount: row.done_count ?? 0,
});

function goalsFromRows(goalRows, stageRows) {
  const byPosition = (a, b) => a.position - b.position;
  return [...goalRows].sort(byPosition).map(row => ({
    id: row.id, boardId: row.board_id, title: row.title, why: row.why, targetDate: row.target_date, done: row.done === 1,
    created: row.created,
    stages: stageRows.filter(s => s.goal_id === row.id).sort(byPosition).map(s => ({ id: s.id, title: s.title })),
  }));
}

const SELECT_REV = "SELECT rev FROM meta WHERE id = 1";

async function currentRev(db) {
  const { results } = await db.prepare(SELECT_REV).all();
  return results[0].rev;
}

export async function loadState(db) {
  const [rev, boards, tasks, goals, stages] = await Promise.all([
    currentRev(db),
    db.prepare("SELECT * FROM boards ORDER BY position").all(),
    db.prepare("SELECT * FROM tasks ORDER BY position").all(),
    db.prepare("SELECT * FROM goals ORDER BY position").all(),
    db.prepare("SELECT * FROM stages ORDER BY position").all(),
  ]);
  return {
    rev, boards: boards.results.map(boardFromRow), tasks: tasks.results.map(taskFromRow),
    goals: goalsFromRows(goals.results, stages.results),
  };
}

const INSERT_BOARD = "INSERT INTO boards (id, name, position) VALUES (?, ?, ?)";
const INSERT_TASK = "INSERT INTO tasks (id, board_id, q, title, notes, date, time, dur, done, created, position, remind_by, remind_before, remind_at, "
  + "goal_id, stage_id, repeat, streak, done_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
const INSERT_GOAL = "INSERT INTO goals (id, board_id, title, why, target_date, done, created, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)";
const INSERT_STAGE = "INSERT INTO stages (id, goal_id, title, position) VALUES (?, ?, ?, ?)";

// Saves only when the caller started from the latest revision, so a device holding an old copy cannot
// overwrite newer changes. The revision read and the batch are separate calls; the gap is milliseconds and
// this is a single-owner app, so that window is accepted. The batch itself is one transaction.
export async function saveState(db, { boards, tasks, goals }, expectedRev) {
  const rev = await currentRev(db);
  if (rev !== expectedRev) return { ok: false, rev };
  const nextRev = rev + 1;
  const insertBoard = db.prepare(INSERT_BOARD);
  const insertTask = db.prepare(INSERT_TASK);
  const insertGoal = db.prepare(INSERT_GOAL);
  const insertStage = db.prepare(INSERT_STAGE);
  await db.batch([
    db.prepare("UPDATE meta SET rev = ? WHERE rev = ?").bind(nextRev, rev),
    db.prepare("DELETE FROM tasks"),
    db.prepare("DELETE FROM stages"),
    db.prepare("DELETE FROM goals"),
    db.prepare("DELETE FROM boards"),
    ...boards.map((b, position) => insertBoard.bind(b.id, b.name, position)),
    ...goals.map((g, position) => insertGoal.bind(g.id, g.boardId, g.title, g.why, g.targetDate, g.done ? 1 : 0, g.created, position)),
    ...goals.flatMap(g => g.stages.map((s, position) => insertStage.bind(s.id, g.id, s.title, position))),
    ...tasks.map((t, position) => insertTask.bind(
      t.id, t.boardId, t.q, t.title, t.notes, t.date, t.time, t.dur, t.done ? 1 : 0, t.created, position,
      t.remindBy.join(","), t.remindBefore, t.remindAt, t.goalId, t.stageId, t.repeat, t.streak, t.doneCount)),
  ]);
  return { ok: true, rev: nextRev };
}
