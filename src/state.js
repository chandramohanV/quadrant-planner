// Validates the app's {boards, tasks} state and maps it to and from D1 rows.

const isString = value => typeof value === "string";
const isInteger = value => Number.isInteger(value);
const isBoolean = value => typeof value === "boolean";
const isQuadrant = value => isInteger(value) && value >= 1 && value <= 4;
const isNonEmptyString = value => isString(value) && value.length > 0;

const BOARD_FIELDS = { id: isNonEmptyString, name: isString };
const TASK_FIELDS = {
  id: isNonEmptyString, boardId: isNonEmptyString, q: isQuadrant, title: isString, notes: isString,
  date: isString, time: isString, dur: isInteger, done: isBoolean, created: isInteger,
};

const isPlainObject = value => typeof value === "object" && value !== null && !Array.isArray(value);

// Returns the item with only the known fields, or the name of the first field that fails its check.
function pickFields(item, fields) {
  if (!isPlainObject(item)) return { error: "is not an object" };
  const picked = {};
  for (const [name, check] of Object.entries(fields)) {
    if (!check(item[name])) return { error: `has an invalid "${name}"` };
    picked[name] = item[name];
  }
  return { picked };
}

function validateList(list, fields, label) {
  if (!Array.isArray(list)) return { error: `${label}s must be an array` };
  const items = [];
  const ids = new Set();
  for (const [index, item] of list.entries()) {
    const { picked, error } = pickFields(item, fields);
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
  const tasks = validateList(body.tasks, TASK_FIELDS, "task");
  if (tasks.error) return { ok: false, error: tasks.error };
  const orphan = tasks.items.find(task => !boards.ids.has(task.boardId));
  if (orphan) return { ok: false, error: `task "${orphan.id}" points to a board that does not exist` };
  return { ok: true, state: { boards: boards.items, tasks: tasks.items } };
}

const boardFromRow = row => ({ id: row.id, name: row.name });
const taskFromRow = row => ({
  id: row.id, boardId: row.board_id, q: row.q, title: row.title, notes: row.notes, date: row.date, time: row.time,
  dur: row.dur, done: row.done === 1, created: row.created,
});

export async function loadState(db) {
  const [boards, tasks] = await Promise.all([
    db.prepare("SELECT * FROM boards ORDER BY position").all(),
    db.prepare("SELECT * FROM tasks ORDER BY position").all(),
  ]);
  return { boards: boards.results.map(boardFromRow), tasks: tasks.results.map(taskFromRow) };
}

const INSERT_BOARD = "INSERT INTO boards (id, name, position) VALUES (?, ?, ?)";
const INSERT_TASK = "INSERT INTO tasks (id, board_id, q, title, notes, date, time, dur, done, created, position) "
  + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

// One batch runs as a single transaction, so a failed save leaves the previous state intact.
export async function saveState(db, { boards, tasks }) {
  const insertBoard = db.prepare(INSERT_BOARD);
  const insertTask = db.prepare(INSERT_TASK);
  await db.batch([
    db.prepare("DELETE FROM tasks"),
    db.prepare("DELETE FROM boards"),
    ...boards.map((b, position) => insertBoard.bind(b.id, b.name, position)),
    ...tasks.map((t, position) => insertTask.bind(
      t.id, t.boardId, t.q, t.title, t.notes, t.date, t.time, t.dur, t.done ? 1 : 0, t.created, position)),
  ]);
}
