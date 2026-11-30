// Validates the app's {boards, tasks} state and maps it to and from D1 rows.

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

const BOARD_FIELDS = { id: isId, name: isString };
const TASK_FIELDS = {
  id: isId, boardId: isId, q: isQuadrant, title: isString, notes: isString,
  date: isString, time: isString, dur: isInteger, done: isBoolean, created: isInteger,
};
// Added later; older app versions don't send them, so they fall back to defaults instead of failing.
const TASK_OPTIONAL_FIELDS = {
  remindBy: { check: isRemindBy, fallback: () => [] },
  remindBefore: { check: isRemindBefore, fallback: () => DEFAULT_REMIND_BEFORE },
  remindAt: { check: isRemindAt, fallback: () => "" },
};

const isPlainObject = value => typeof value === "object" && value !== null && !Array.isArray(value);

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

export function validateState(body) {
  if (!isPlainObject(body)) return { ok: false, error: "Body must be a JSON object with boards and tasks" };
  const boards = validateList(body.boards, BOARD_FIELDS, "board");
  if (boards.error) return { ok: false, error: boards.error };
  const tasks = validateList(body.tasks, TASK_FIELDS, "task", TASK_OPTIONAL_FIELDS);
  if (tasks.error) return { ok: false, error: tasks.error };
  const orphan = tasks.items.find(task => !boards.ids.has(task.boardId));
  if (orphan) return { ok: false, error: `task "${orphan.id}" points to a board that does not exist` };
  return { ok: true, state: { boards: boards.items, tasks: tasks.items } };
}

const boardFromRow = row => ({ id: row.id, name: row.name });
const taskFromRow = row => ({
  id: row.id, boardId: row.board_id, q: row.q, title: row.title, notes: row.notes, date: row.date, time: row.time,
  dur: row.dur, done: row.done === 1, created: row.created,
  remindBy: row.remind_by ? row.remind_by.split(",") : [], remindBefore: row.remind_before ?? DEFAULT_REMIND_BEFORE,
  remindAt: row.remind_at ?? "",
});

const SELECT_REV = "SELECT rev FROM meta WHERE id = 1";

async function currentRev(db) {
  const { results } = await db.prepare(SELECT_REV).all();
  return results[0].rev;
}

export async function loadState(db) {
  const [rev, boards, tasks] = await Promise.all([
    currentRev(db),
    db.prepare("SELECT * FROM boards ORDER BY position").all(),
    db.prepare("SELECT * FROM tasks ORDER BY position").all(),
  ]);
  return { rev, boards: boards.results.map(boardFromRow), tasks: tasks.results.map(taskFromRow) };
}

const INSERT_BOARD = "INSERT INTO boards (id, name, position) VALUES (?, ?, ?)";
const INSERT_TASK = "INSERT INTO tasks (id, board_id, q, title, notes, date, time, dur, done, created, position, remind_by, remind_before, remind_at) "
  + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

// Saves only when the caller started from the latest revision, so a device holding an old copy cannot
// overwrite newer changes. The revision read and the batch are separate calls; the gap is milliseconds and
// this is a single-owner app, so that window is accepted. The batch itself is one transaction.
export async function saveState(db, { boards, tasks }, expectedRev) {
  const rev = await currentRev(db);
  if (rev !== expectedRev) return { ok: false, rev };
  const nextRev = rev + 1;
  const insertBoard = db.prepare(INSERT_BOARD);
  const insertTask = db.prepare(INSERT_TASK);
  await db.batch([
    db.prepare("UPDATE meta SET rev = ? WHERE rev = ?").bind(nextRev, rev),
    db.prepare("DELETE FROM tasks"),
    db.prepare("DELETE FROM boards"),
    ...boards.map((b, position) => insertBoard.bind(b.id, b.name, position)),
    ...tasks.map((t, position) => insertTask.bind(
      t.id, t.boardId, t.q, t.title, t.notes, t.date, t.time, t.dur, t.done ? 1 : 0, t.created, position,
      t.remindBy.join(","), t.remindBefore, t.remindAt)),
  ]);
  return { ok: true, rev: nextRev };
}
