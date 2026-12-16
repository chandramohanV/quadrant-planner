// Loads and saves the whole {boards, tasks, goals} state in D1 as one revision, with the matrix and goal columns.
import { insertSql, rowValues, itemFromRow } from "../shared/columns.js";
import { BOARD_COLUMNS, TASK_MATRIX_COLUMNS } from "../matrix/rows.js";
import { TASK_STATUS_COLUMNS } from "../matrix/status.js";
import { GOAL_COLUMNS, STAGE_COLUMNS, TASK_GOAL_COLUMNS, goalsFromRows, stagesWithGoal } from "../goals/rows.js";
import { listDeletedItemIds, deletedChangeStatements } from "../deleted/store.js";

const TASK_COLUMNS = [...TASK_MATRIX_COLUMNS, ...TASK_GOAL_COLUMNS, ...TASK_STATUS_COLUMNS];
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
    rev,
    boards: boards.results.map(row => itemFromRow(BOARD_COLUMNS, row)),
    tasks: tasks.results.map(row => itemFromRow(TASK_COLUMNS, row)),
    goals: goalsFromRows(goals.results, stages.results),
  };
}

// Saves only when the caller started from the latest revision, so a device holding an old copy cannot
// overwrite newer changes. The revision read and the batch are separate calls; the gap is milliseconds and
// this is a single-owner app, so that window is accepted. The batch itself is one transaction, and it also records
// what the save removed in Recently deleted, so a save never lands without that record.
export async function saveState(db, state, expectedRev, { now = Date.now(), newId = () => crypto.randomUUID() } = {}) {
  const [before, existing] = await Promise.all([loadState(db), listDeletedItemIds(db)]);
  const { rev } = before;
  if (rev !== expectedRev) return { ok: false, rev };
  const { boards, tasks, goals } = state;
  const nextRev = rev + 1;
  const insert = (table, columns) => {
    const statement = db.prepare(insertSql(table, columns));
    return (item, position) => statement.bind(...rowValues(columns, item, position));
  };
  const insertBoard = insert("boards", BOARD_COLUMNS);
  const insertGoal = insert("goals", GOAL_COLUMNS);
  const insertStage = insert("stages", STAGE_COLUMNS);
  const insertTask = insert("tasks", TASK_COLUMNS);
  await db.batch([
    db.prepare("UPDATE meta SET rev = ? WHERE rev = ?").bind(nextRev, rev),
    db.prepare("DELETE FROM tasks"),
    db.prepare("DELETE FROM stages"),
    db.prepare("DELETE FROM goals"),
    db.prepare("DELETE FROM boards"),
    ...boards.map(insertBoard),
    ...goals.map(insertGoal),
    ...stagesWithGoal(goals).map(({ stage, position }) => insertStage(stage, position)),
    ...tasks.map(insertTask),
    ...deletedChangeStatements(db, { before, after: state, existing, now, newId }),
  ]);
  return { ok: true, rev: nextRev };
}
