// Opt-in task progress (To do / In progress / Blocked / Done): the rule that keeps status and done in step. Mirrored in public/sync.js.
import { column } from "../shared/columns.js";
import { isString } from "../shared/validate.js";

export const STATUSES = ["todo", "doing", "blocked", "done"];
export const STATUS_LABELS = { todo: "To do", doing: "In progress", blocked: "Blocked", done: "Done" };
export const MAX_BLOCKED_REASON = 200;

const NOT_TRACKED = "";
const isStatus = value => value === NOT_TRACKED || STATUSES.includes(value);

export const TASK_STATUS_FIELDS = {
  status: { check: isStatus, fallback: () => NOT_TRACKED },
  blockedReason: { check: isString, fallback: () => "" },
};
export const TASK_STATUS_COLUMNS = [column("status", "status", NOT_TRACKED), column("blocked_reason", "blockedReason", "")];

// Tasks saved before progress existed have no status; they come back as not tracked.
export const withStatusDefaults = task => ({ status: NOT_TRACKED, blockedReason: "", ...task });

const reasonFor = (status, reason) => (status === "blocked" ? reason.trim().slice(0, MAX_BLOCKED_REASON) : "");

// Returns the task with a new status; "" stops tracking and leaves done as it was.
export function setStatus(task, status, reason = "") {
  if (!isStatus(status)) throw new Error(`Unknown status "${status}"`);
  if (status !== NOT_TRACKED && task.repeat) throw new Error("A repeating task can't have a status");
  const done = status === NOT_TRACKED ? task.done : status === "done";
  return { ...task, status, done, blockedReason: reasonFor(status, reason) };
}

// Ticking or unticking: a tracked task moves between Done and To do, an untracked one just flips done.
export function setDone(task, done) {
  if (task.status === NOT_TRACKED) return { ...task, done };
  return { ...task, done, status: done ? "done" : "todo", blockedReason: "" };
}

export function statusProblem(task) {
  const { id, status, done, repeat, blockedReason } = task;
  if (!isStatus(status)) return `task "${id}" has an unknown status`;
  if (status !== NOT_TRACKED && done !== (status === "done")) return `task "${id}" has a status that does not match its done flag`;
  if (status !== NOT_TRACKED && repeat) return `task "${id}" repeats, so it can't have a status`;
  if (blockedReason && status !== "blocked") return `task "${id}" has a blocked reason but is not blocked`;
  if (blockedReason.length > MAX_BLOCKED_REASON) return `task "${id}" has a blocked reason over ${MAX_BLOCKED_REASON} characters`;
  return null;
}
