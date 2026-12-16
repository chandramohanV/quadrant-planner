// Validates the whole {boards, tasks, goals, personas} state a device saves, using the matrix and goal rules.
import { isPlainObject, validateList } from "../shared/validate.js";
import { BOARD_FIELDS, TASK_FIELDS, TASK_REMINDER_FIELDS, taskMatrixProblem } from "../matrix/validate.js";
import { TASK_STATUS_FIELDS, statusProblem } from "../matrix/status.js";
import { PERSONA_FIELDS, personasProblem } from "../personas/validate.js";
import { GOAL_FIELDS, TASK_GOAL_FIELDS, trimGoal, goalProblem, taskGoalProblem } from "../goals/validate.js";

const OUT_OF_DATE_APP = "This version of the app is out of date. Reload the page, then make your change again.";
const TASK_OPTIONAL_FIELDS = { ...TASK_REMINDER_FIELDS, ...TASK_GOAL_FIELDS, ...TASK_STATUS_FIELDS };

function firstTaskProblem(tasks, boardIds, goals) {
  const goalsById = new Map(goals.map(g => [g.id, g]));
  for (const task of tasks) {
    const problem = taskMatrixProblem(task, boardIds) ?? statusProblem(task) ?? taskGoalProblem(task, goalsById);
    if (problem) return problem;
  }
  return null;
}

export function validateState(body) {
  if (!isPlainObject(body)) return { ok: false, error: "Body must be a JSON object with boards, tasks and goals" };
  // Older app versions don't know goals; saving their copy would delete every goal, so refuse it.
  if (!Array.isArray(body.goals)) return { ok: false, error: OUT_OF_DATE_APP };
  // Older apps don't send status either; saving their copy would wipe every task's progress.
  if (Array.isArray(body.tasks) && body.tasks.some(t => isPlainObject(t) && !Object.hasOwn(t, "status"))) {
    return { ok: false, error: OUT_OF_DATE_APP };
  }
  // Nor do they send doneAt; saving their copy would erase when every task was completed.
  if (Array.isArray(body.tasks) && body.tasks.some(t => isPlainObject(t) && !Object.hasOwn(t, "doneAt"))) {
    return { ok: false, error: OUT_OF_DATE_APP };
  }
  // Nor do they know personas; their boards would all fall back to Personal and the reminder windows would be lost.
  if (!Array.isArray(body.personas)) return { ok: false, error: OUT_OF_DATE_APP };
  if (Array.isArray(body.boards) && body.boards.some(b => isPlainObject(b) && !Object.hasOwn(b, "persona"))) {
    return { ok: false, error: OUT_OF_DATE_APP };
  }
  const boards = validateList(body.boards, BOARD_FIELDS, "board");
  if (boards.error) return { ok: false, error: boards.error };
  const personas = validateList(body.personas, PERSONA_FIELDS, "persona");
  if (personas.error) return { ok: false, error: personas.error };
  const goals = validateList(body.goals, GOAL_FIELDS, "goal");
  if (goals.error) return { ok: false, error: goals.error };
  const goalItems = goals.items.map(trimGoal);
  const tasks = validateList(body.tasks, TASK_FIELDS, "task", TASK_OPTIONAL_FIELDS);
  if (tasks.error) return { ok: false, error: tasks.error };
  const problem = personasProblem(personas.items, boards.items) ?? goalProblem(goalItems, boards.ids) ?? firstTaskProblem(tasks.items, boards.ids, goalItems);
  if (problem) return { ok: false, error: problem };
  return { ok: true, state: { boards: boards.items, tasks: tasks.items, goals: goalItems, personas: personas.items } };
}
