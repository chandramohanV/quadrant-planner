// MCP tools for goals (list_goals, add_goal, add_stage), and the goal, stage and repeat options of the task tools.
import { isRealDate } from "../shared/dates.js";
import { REPEATS } from "../goals/repeat.js";
import { fail, requireText, resolveMatrix, resolveGoal, schema, matrixRef, statusField, personaField, onPersonaBoard } from "./arguments.js";
import { DEFAULT_PERSONA } from "../personas/validate.js";
import { goalView } from "./views.js";

// Goal work is usually important but not urgent.
export const GOAL_QUADRANT = 2;

function checkRepeat(value) {
  if (value === "") return value;
  if (!REPEATS.includes(value)) fail(`repeat must be one of ${REPEATS.join(", ")}, or "" to stop repeating`);
  return value;
}

function checkTargetDate(value) {
  if (value !== "" && !isRealDate(value)) fail(`target_date "${value}" must be a real date in YYYY-MM-DD form`);
  return value;
}

function resolveStage(goal, ref) {
  const byName = goal.stages.find(s => s.id === ref || s.title.trim().toLowerCase() === String(ref).trim().toLowerCase());
  return byName ?? fail(`No stage "${ref}" in "${goal.title}". Stages: ${goal.stages.map(s => s.title).join(", ") || "none yet (add one with add_stage)"}`);
}

export function requireGoalMatrix(goal, boardId, boards) {
  if (boardId === goal.boardId) return;
  const name = boards.find(b => b.id === goal.boardId)?.name ?? goal.boardId;
  fail(`Goal "${goal.title}" is in the matrix ${name}; leave matrix out or use ${name}`);
}

// A repeating task always has a date: the next session. Without one it starts today.
export function requireRepeatDate(task, today) {
  return task.repeat && !task.date ? { ...task, date: today } : task;
}

/* ---------- goal options of the task tools ---------- */

// The goal and stage a new task joins, from its goal and stage arguments.
export function newTaskGoal(args, state) {
  const goal = args.goal ? resolveGoal(state.goals, args.goal) : null;
  if (args.stage && !goal) fail("stage needs a goal: pass goal too");
  return { goal, stage: args.stage ? resolveStage(goal, args.stage) : null };
}

// The goal fields of a new task.
export function newTaskGoalFields(args, goal, stage) {
  const repeat = args.repeat === undefined ? "" : checkRepeat(args.repeat);
  return { goalId: goal?.id ?? "", stageId: stage?.id ?? "", repeat, streak: 0, doneCount: 0 };
}

// Applies matrix, goal and stage arguments together, so a task never ends up in a goal outside its matrix.
export function applyPlacementArgs(task, args, state) {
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

export function applyRepeatArg(task, args, today) {
  return args.repeat === undefined ? task : requireRepeatDate({ ...task, repeat: checkRepeat(args.repeat) }, today);
}

export function requireRepeatHasDate(task) {
  if (task.repeat && !task.date) fail("A repeating task needs a due_date; pass repeat \"\" to stop it repeating first");
}

export const TASK_GOAL_SCHEMA = {
  goal: { type: "string", description: "Goal title (case-insensitive) or id. The task moves to the goal's matrix. \"\" unlinks it." },
  stage: { type: "string", description: "Stage title (case-insensitive) or id, within the goal. \"\" for no stage." },
  repeat: { type: "string", enum: ["", ...REPEATS],
    description: "Repeating practice: daily, weekdays or weekly. due_date is the next session (today if not given). Completing it records a session and moves it to the next date. \"\" stops repeating." },
};

/* ---------- goal tools: (args, ctx) => {result, state?} ---------- */

const GOAL_STATUS_FILTERS = { open: goal => !goal.done, done: goal => goal.done, all: () => true };

function listGoals(args, { state }) {
  const board = args.matrix === undefined ? null : resolveMatrix(state.boards, args.matrix);
  const status = GOAL_STATUS_FILTERS[args.status ?? "open"] ?? fail('status must be "open", "done" or "all"');
  const inPersona = onPersonaBoard(state.boards, args.persona);
  const goals = state.goals.filter(g => (!board || g.boardId === board.id) && inPersona(g.boardId) && status(g));
  return { result: { goals: goals.map(g => goalView(g, state)) } };
}

function stageTitles(value, newId) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail("stages must be a list of stage titles, in order");
  return value.map(title => ({ id: newId(), title: requireText(title, "each stage title") }));
}

// The goal's matrix: a new one named after it, or an existing one.
function goalMatrix(args, boards, title, newId) {
  if (args.new_matrix === true) {
    const board = { id: newId(), name: title, persona: DEFAULT_PERSONA };
    return { board, boards: [...boards, board] };
  }
  if (args.matrix !== undefined) return { board: resolveMatrix(boards, args.matrix), boards };
  return fail("Pass matrix (an existing matrix) or new_matrix: true to give the goal a matrix of its own");
}

function addGoal(args, { state, newId, now }) {
  const title = requireText(args.title, "title");
  const targetDate = checkTargetDate(args.target_date ?? "");
  const { board, boards } = goalMatrix(args, state.boards, title, newId);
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

export const GOAL_TOOLS = [
  { name: "list_goals", handler: listGoals,
    description: "List goals with their why, target date, progress of one-off tasks, stages with open/done counts, and repeating practice with streaks.",
    inputSchema: schema({ matrix: matrixRef, persona: personaField, status: statusField }) },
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
