// How a task's progress status is named for the AI ("in_progress") and turned back into the stored status ("doing").
import { fail } from "./arguments.js";
import { setStatus } from "../matrix/status.js";

const PROGRESS_BY_STATUS = { "": "not_tracked", todo: "todo", doing: "in_progress", blocked: "blocked", done: "done" };
const STATUS_BY_PROGRESS = Object.fromEntries(Object.entries(PROGRESS_BY_STATUS).map(([status, progress]) => [progress, status]));
const PROGRESS_VALUES = Object.values(PROGRESS_BY_STATUS);

export const progressOf = task => PROGRESS_BY_STATUS[task.status ?? ""];

export const progressField = { type: "string", enum: PROGRESS_VALUES,
  description: "Opt-in progress: not_tracked, todo, in_progress, blocked or done. done also ticks the task; a repeating task can't have progress." };
export const blockedReasonField = { type: "string", description: "Why the task is blocked (up to 200 characters); only with progress blocked" };
export const progressFilter = { type: "string", enum: ["tracked", "todo", "in_progress", "blocked"],
  description: "Only tasks with this progress; tracked = any task with progress" };

const PROGRESS_FILTERS = {
  tracked: task => task.status !== "",
  todo: task => task.status === "todo",
  in_progress: task => task.status === "doing",
  blocked: task => task.status === "blocked",
};

export const progressFilterFor = value => PROGRESS_FILTERS[value] ?? fail('progress must be "tracked", "todo", "in_progress" or "blocked"');

// Applies progress and blocked_reason arguments to a task; a blocked_reason alone edits the reason of a blocked task.
export function applyProgressArgs(task, args, now) {
  if (args.progress === undefined && args.blocked_reason === undefined) return task;
  if (args.progress === undefined && task.status !== "blocked") fail("blocked_reason only applies when progress is blocked");
  const progress = args.progress ?? PROGRESS_BY_STATUS[task.status];
  const status = STATUS_BY_PROGRESS[progress] ?? fail('progress must be "not_tracked", "todo", "in_progress", "blocked" or "done"');
  const reason = args.blocked_reason ?? task.blockedReason;
  if (typeof reason !== "string") fail("blocked_reason must be a string");
  return setStatusOrFail(task, status, reason, now);
}

// Stops tracking progress, as a task that starts repeating can't have it.
export const stopTracking = task => (task.status === "" ? task : setStatusOrFail(task, ""));

function setStatusOrFail(task, status, reason, now) {
  try {
    return setStatus(task, status, reason, now);
  } catch (err) {
    return fail(err.message);
  }
}
