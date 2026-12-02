// The D1 columns of goals and their stages, and the goal columns on the tasks table.
import { column, flagColumn, positionColumn, itemFromRow } from "../shared/columns.js";

export const GOAL_COLUMNS = [
  column("id", "id"), column("board_id", "boardId"), column("title", "title"), column("why", "why"),
  column("target_date", "targetDate"), flagColumn("done", "done"), column("created", "created"), positionColumn,
];

// A stage row also names its goal, which the stage object itself doesn't carry.
export const STAGE_COLUMNS = [
  column("id", "id"), { name: "goal_id", toRow: stage => stage.goalId }, column("title", "title"), positionColumn,
];

export const TASK_GOAL_COLUMNS = [
  column("goal_id", "goalId", ""), column("stage_id", "stageId", ""), column("repeat", "repeat", ""),
  column("streak", "streak", 0), column("done_count", "doneCount", 0),
];

export function goalsFromRows(goalRows, stageRows) {
  const byPosition = (a, b) => a.position - b.position;
  return [...goalRows].sort(byPosition).map(row => ({
    ...itemFromRow(GOAL_COLUMNS, row),
    stages: stageRows.filter(s => s.goal_id === row.id).sort(byPosition).map(s => itemFromRow(STAGE_COLUMNS, s)),
  }));
}

// Stage rows for every goal, each numbered within its own goal.
export const stagesWithGoal = goals => goals.flatMap(g => g.stages.map((s, position) => ({ stage: { ...s, goalId: g.id }, position })));
