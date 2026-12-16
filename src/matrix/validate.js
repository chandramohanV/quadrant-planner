// What a valid matrix (board) and task look like: their fields and the rules between them.
import { isId, isString, isInteger, isBoolean } from "../shared/validate.js";
import { isPersonaId } from "../personas/validate.js";
import { isQuadrant, REMIND_CHANNELS, REMIND_BEFORE_MINUTES, DEFAULT_REMIND_BEFORE, REMIND_AT_PATTERN } from "./quadrants.js";

const isRemindBy = value => Array.isArray(value) && value.every(c => REMIND_CHANNELS.includes(c))
  && new Set(value).size === value.length;
const isRemindBefore = value => REMIND_BEFORE_MINUTES.includes(value);
const isRemindAt = value => value === "" || (isString(value) && REMIND_AT_PATTERN.test(value));

export const BOARD_FIELDS = { id: isId, name: isString, persona: isPersonaId };
export const TASK_FIELDS = {
  id: isId, boardId: isId, q: isQuadrant, title: isString, notes: isString,
  date: isString, time: isString, dur: isInteger, done: isBoolean, created: isInteger,
};
export const TASK_REMINDER_FIELDS = {
  remindBy: { check: isRemindBy, fallback: () => [] },
  remindBefore: { check: isRemindBefore, fallback: () => DEFAULT_REMIND_BEFORE },
  remindAt: { check: isRemindAt, fallback: () => "" },
};

export function taskMatrixProblem(task, boardIds) {
  return boardIds.has(task.boardId) ? null : `task "${task.id}" points to a board that does not exist`;
}
