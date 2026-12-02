// What a valid goal looks like, and the goal, stage and repeat fields it adds to tasks.
import { isRealDate } from "../shared/dates.js";
import { isId, isString, isInteger, isBoolean, isCount, isOptionalId, isOptionalDate, isPlainObject } from "../shared/validate.js";
import { REPEATS } from "./repeat.js";

const isRepeat = value => value === "" || REPEATS.includes(value);
const isStages = value => Array.isArray(value) && value.every(s => isPlainObject(s) && isId(s.id) && isString(s.title));

export const GOAL_FIELDS = {
  id: isId, boardId: isId, title: isString, why: isString, targetDate: isOptionalDate, done: isBoolean, created: isInteger,
  stages: isStages,
};
export const TASK_GOAL_FIELDS = {
  goalId: { check: isOptionalId, fallback: () => "" },
  stageId: { check: isOptionalId, fallback: () => "" },
  repeat: { check: isRepeat, fallback: () => "" },
  streak: { check: isCount, fallback: () => 0 },
  doneCount: { check: isCount, fallback: () => 0 },
};

// Stages keep only their known fields.
export const trimGoal = goal => ({ ...goal, stages: goal.stages.map(({ id, title }) => ({ id, title })) });

export function goalProblem(goals, boardIds) {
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

// A task's goal must be in the task's matrix, and its stage must belong to that goal.
export function taskGoalProblem(task, goalsById) {
  if (task.repeat && !isRealDate(task.date)) return `task "${task.id}" repeats, so it needs a date`;
  if (task.stageId && !task.goalId) return `task "${task.id}" has a stage but no goal`;
  if (!task.goalId) return null;
  const goal = goalsById.get(task.goalId);
  if (!goal) return `task "${task.id}" points to a goal that does not exist`;
  if (goal.boardId !== task.boardId) return `task "${task.id}" is in a different matrix from its goal`;
  if (task.stageId && !goal.stages.some(s => s.id === task.stageId)) return `task "${task.id}" points to a stage outside its goal`;
  return null;
}
