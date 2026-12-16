// Opt-in task progress (To do / In progress / Blocked / Done): the rule that keeps status and done in step. Mirrored in public/sync.js.
import { column } from "../shared/columns.js";
import { isString, isCount } from "../shared/validate.js";

export const STATUSES = ["todo", "doing", "blocked", "done"];
export const STATUS_LABELS = { todo: "To do", doing: "In progress", blocked: "Blocked", done: "Done" };
export const MAX_BLOCKED_REASON = 200;

const NOT_TRACKED = "";
const isStatus = value => value === NOT_TRACKED || STATUSES.includes(value);

export const TASK_STATUS_FIELDS = {
  status: { check: isStatus, fallback: () => NOT_TRACKED },
  blockedReason: { check: isString, fallback: () => "" },
  doneAt: { check: isCount, fallback: () => 0 },
};
export const TASK_STATUS_COLUMNS = [column("status", "status", NOT_TRACKED), column("blocked_reason", "blockedReason", ""), column("done_at", "doneAt", 0)];

// Tasks saved before progress existed have no status; they come back as not tracked, and ones from before the done log have no doneAt.
export const withStatusDefaults = task => ({ status: NOT_TRACKED, blockedReason: "", doneAt: 0, ...task });

// Becoming done stamps now, becoming not done clears it, and staying done keeps the original time.
const doneAtFor = (task, done, now) => {
  if (!done) return 0;
  return task.done ? task.doneAt : now;
};

const reasonFor = (status, reason) => (status === "blocked" ? reason.trim().slice(0, MAX_BLOCKED_REASON) : "");

// Returns the task with a new status; "" stops tracking and leaves done as it was.
export function setStatus(task, status, reason = "", now) {
  if (!isStatus(status)) throw new Error(`Unknown status "${status}"`);
  if (status !== NOT_TRACKED && task.repeat) throw new Error("A repeating task can't have a status");
  const done = status === NOT_TRACKED ? task.done : status === "done";
  return { ...task, status, done, doneAt: doneAtFor(task, done, now), blockedReason: reasonFor(status, reason) };
}

// Ticking or unticking: a tracked task moves between Done and To do, an untracked one just flips done.
export function setDone(task, done, now) {
  const doneAt = doneAtFor(task, done, now);
  if (task.status === NOT_TRACKED) return { ...task, done, doneAt };
  return { ...task, done, doneAt, status: done ? "done" : "todo", blockedReason: "" };
}

export function statusProblem(task) {
  const { id, status, done, repeat, blockedReason, doneAt } = task;
  if (!isStatus(status)) return `task "${id}" has an unknown status`;
  if (status !== NOT_TRACKED && done !== (status === "done")) return `task "${id}" has a status that does not match its done flag`;
  if (status !== NOT_TRACKED && repeat) return `task "${id}" repeats, so it can't have a status`;
  if (blockedReason && status !== "blocked") return `task "${id}" has a blocked reason but is not blocked`;
  if (blockedReason.length > MAX_BLOCKED_REASON) return `task "${id}" has a blocked reason over ${MAX_BLOCKED_REASON} characters`;
  if (!isCount(doneAt) || (!done && doneAt !== 0)) return `task "${id}" has an invalid doneAt`;
  return null;
}
