// How tasks and goals are shown to the AI: snake_case fields with names instead of ids.
import { QUADRANT_NAMES, DEFAULT_REMIND_BEFORE } from "../matrix/quadrants.js";
import { googleCalendarLink } from "../matrix/calendar.js";
import { progressOf } from "./progress.js";

const matrixName = (state, boardId) => state.boards.find(b => b.id === boardId)?.name ?? "";

export function taskView(task, state, timeZone) {
  const matrix = matrixName(state, task.boardId);
  const goal = state.goals.find(g => g.id === task.goalId);
  return {
    id: task.id, title: task.title, matrix, quadrant: task.q, quadrant_name: QUADRANT_NAMES[task.q],
    due_date: task.date, due_time: task.time, duration_minutes: task.dur, notes: task.notes, done: task.done,
    progress: progressOf(task), blocked_reason: task.blockedReason ?? "", done_at: task.doneAt ? new Date(task.doneAt).toISOString() : "",
    remind_by: task.remindBy ?? [], remind_before: task.remindBefore ?? DEFAULT_REMIND_BEFORE, remind_at: task.remindAt ?? "",
    calendar_link: googleCalendarLink(task, matrix, timeZone),
    goal: goal?.title ?? "", stage: goal?.stages.find(s => s.id === task.stageId)?.title ?? "", repeat: task.repeat ?? "",
    ...(task.repeat ? { next_date: task.date, streak: task.streak, sessions: task.doneCount } : {}),
  };
}

export function goalView(goal, state) {
  const tasks = state.tasks.filter(t => t.goalId === goal.id);
  const oneOff = tasks.filter(t => !t.repeat);
  const counts = list => ({ open: list.filter(t => !t.done).length, done: list.filter(t => t.done).length });
  return {
    id: goal.id, title: goal.title, matrix: matrixName(state, goal.boardId), why: goal.why,
    target_date: goal.targetDate, done: goal.done, progress: { done: oneOff.filter(t => t.done).length, total: oneOff.length },
    stages: goal.stages.map(s => ({ id: s.id, title: s.title, ...counts(tasks.filter(t => t.stageId === s.id)) })),
    practice: tasks.filter(t => t.repeat).map(t => ({ id: t.id, title: t.title, repeat: t.repeat, next_date: t.date, streak: t.streak, sessions: t.doneCount })),
  };
}
