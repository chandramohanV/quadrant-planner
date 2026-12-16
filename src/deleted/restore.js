// Puts one Recently deleted entry back into the planner state, fitting it to what still exists.
import { withStatusDefaults } from "../matrix/status.js";
import { withPersonaDefault } from "../personas/validate.js";

const NO_MATRIX = "Add a matrix first";

const restored = (state, note = "") => ({ ok: true, state, note });
const refused = error => ({ ok: false, error });
const hasId = (list, id) => list.some(item => item.id === id);
const missingFrom = list => item => !hasId(list, item.id);

function insertAt(list, item, position) {
  const index = Math.min(Math.max(position, 0), list.length);
  return [...list.slice(0, index), item, ...list.slice(index)];
}

// The item's own matrix if it still exists, otherwise the first one, with a note saying so.
function placeIn(boards, boardId) {
  const own = boards.find(b => b.id === boardId);
  if (own) return { board: own, note: "" };
  return { board: boards[0], note: `Put in “${boards[0].name}” because its matrix was deleted` };
}

// Keeps a task's goal and stage only while they still exist and the goal is in the task's matrix.
function fitGoalLinks(task, goals) {
  const goal = goals.find(g => g.id === task.goalId && g.boardId === task.boardId);
  if (!goal) return { ...task, goalId: "", stageId: "" };
  return hasId(goal.stages, task.stageId) ? task : { ...task, stageId: "" };
}

function restoreTask(state, { task, position }) {
  if (hasId(state.tasks, task.id)) return restored(state);
  if (!state.boards.length) return refused(NO_MATRIX);
  const { board, note } = placeIn(state.boards, task.boardId);
  const placed = fitGoalLinks(withStatusDefaults({ ...task, boardId: board.id }), state.goals);
  return restored({ ...state, tasks: insertAt(state.tasks, placed, position) }, note);
}

function restoreMatrix(state, { board, position, tasks, goals }) {
  const boards = hasId(state.boards, board.id) ? state.boards : insertAt(state.boards, withPersonaDefault(board), position);
  const allGoals = [...state.goals, ...goals.filter(missingFrom(state.goals))];
  const returned = tasks.filter(missingFrom(state.tasks)).map(t => fitGoalLinks(withStatusDefaults(t), allGoals));
  return restored({ ...state, boards, goals: allGoals, tasks: [...state.tasks, ...returned] });
}

function restoreGoal(state, { goal, position, tasks, links }) {
  if (hasId(state.goals, goal.id)) return restored(state);
  if (!state.boards.length) return refused(NO_MATRIX);
  const { board, note } = placeIn(state.boards, goal.boardId);
  const goals = insertAt(state.goals, { ...goal, boardId: board.id }, position);
  const stageByTask = new Map(links.map(link => [link.taskId, link.stageId]));
  const isFreeInMatrix = t => stageByTask.has(t.id) && t.goalId === "" && t.boardId === board.id;
  const relinked = state.tasks.map(t => (isFreeInMatrix(t) ? fitGoalLinks({ ...t, goalId: goal.id, stageId: stageByTask.get(t.id) }, goals) : t));
  const returned = tasks.filter(missingFrom(state.tasks)).map(t => fitGoalLinks(withStatusDefaults({ ...t, boardId: board.id }), goals));
  return restored({ ...state, goals, tasks: [...relinked, ...returned] }, note);
}

function restoreStage(state, { goalId, goalTitle, stage, position, taskIds }) {
  const goal = state.goals.find(g => g.id === goalId);
  if (!goal) return refused(`Restore the goal “${goalTitle}” first`);
  if (hasId(goal.stages, stage.id)) return restored(state);
  const goals = state.goals.map(g => (g === goal ? { ...g, stages: insertAt(g.stages, stage, position) } : g));
  const belongs = new Set(taskIds);
  const tasks = state.tasks.map(t => (belongs.has(t.id) && t.goalId === goalId && t.stageId === "" ? { ...t, stageId: stage.id } : t));
  return restored({ ...state, goals, tasks });
}

const RESTORERS = { task: restoreTask, matrix: restoreMatrix, goal: restoreGoal, stage: restoreStage };

export function restoreEntry(state, entry) {
  const restorer = RESTORERS[entry.kind];
  if (!restorer) return refused(`Unknown kind of deleted item "${entry.kind}"`);
  return restorer(state, entry.payload);
}
