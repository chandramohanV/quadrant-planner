// Finds what a save removed (matrices, goals, stages, tasks) as Recently deleted entries, and summarises entries.

const idsOf = list => new Set(list.map(item => item.id));
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function matrixEntries(before, after, now) {
  const keptBoards = idsOf(after.boards), keptTasks = idsOf(after.tasks), keptGoals = idsOf(after.goals);
  return before.boards.flatMap((board, position) => (keptBoards.has(board.id) ? [] : [{
    kind: "matrix", itemId: board.id, title: board.name, deletedAt: now,
    payload: {
      board, position,
      tasks: before.tasks.filter(t => t.boardId === board.id && !keptTasks.has(t.id)),
      goals: before.goals.filter(g => g.boardId === board.id && !keptGoals.has(g.id)),
    },
  }]));
}

// A goal whose matrix is gone was removed with the matrix, so it is only its own entry when the matrix survives.
function goalEntries(before, after, now) {
  const keptBoards = idsOf(after.boards), keptGoals = idsOf(after.goals), keptTasks = idsOf(after.tasks);
  return before.goals.flatMap((goal, position) => {
    if (keptGoals.has(goal.id) || !keptBoards.has(goal.boardId)) return [];
    const goalTasks = before.tasks.filter(t => t.goalId === goal.id);
    return [{
      kind: "goal", itemId: goal.id, title: goal.title, deletedAt: now,
      payload: {
        goal, position,
        tasks: goalTasks.filter(t => !keptTasks.has(t.id)),
        links: goalTasks.filter(t => keptTasks.has(t.id)).map(t => ({ taskId: t.id, stageId: t.stageId })),
      },
    }];
  });
}

function stageEntries(before, after, now) {
  const keptTasks = idsOf(after.tasks);
  return before.goals.flatMap(goal => {
    const kept = after.goals.find(g => g.id === goal.id);
    if (!kept) return [];
    const keptStages = idsOf(kept.stages);
    return goal.stages.flatMap((stage, position) => (keptStages.has(stage.id) ? [] : [{
      kind: "stage", itemId: stage.id, title: stage.title, deletedAt: now,
      payload: {
        goalId: goal.id, goalTitle: goal.title, stage, position,
        taskIds: before.tasks.filter(t => t.stageId === stage.id && keptTasks.has(t.id)).map(t => t.id),
      },
    }]));
  });
}

function taskEntries(before, after, now, covered) {
  const keptTasks = idsOf(after.tasks);
  const boardNames = new Map(before.boards.map(b => [b.id, b.name]));
  return before.tasks.flatMap((task, position) => (keptTasks.has(task.id) || covered.has(task.id) ? [] : [{
    kind: "task", itemId: task.id, title: task.title, deletedAt: now,
    payload: { task, position, boardName: boardNames.get(task.boardId) ?? "" },
  }]));
}

export function findDeletions(before, after, now) {
  const grouped = [...matrixEntries(before, after, now), ...goalEntries(before, after, now)];
  const covered = new Set(grouped.flatMap(entry => entry.payload.tasks.map(t => t.id)));
  return [...grouped, ...stageEntries(before, after, now), ...taskEntries(before, after, now, covered)];
}

export function returnedItemIds(state) {
  const stages = state.goals.flatMap(g => g.stages);
  return new Set([...state.boards, ...state.goals, ...stages, ...state.tasks].map(item => item.id));
}

export function describeEntry({ kind, payload }) {
  if (kind === "matrix") return `${plural(payload.tasks.length, "task")}, ${plural(payload.goals.length, "goal")}`;
  if (kind === "goal") return `${plural(payload.goal.stages.length, "stage")}, ${plural(payload.tasks.length + payload.links.length, "task")}`;
  if (kind === "stage") return `in “${payload.goalTitle}” · ${plural(payload.taskIds.length, "task")}`;
  return `in “${payload.boardName}”`;
}

// What lists show of an entry: everything but the stored payload.
export const entryView = entry => ({
  id: entry.id, kind: entry.kind, title: entry.title, deletedAt: entry.deletedAt, detail: describeEntry(entry),
});
