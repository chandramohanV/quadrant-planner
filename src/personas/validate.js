// What a valid persona (Work or Personal) looks like: its reminder window, days and default matrix. Mirrored in public/sync.js.
import { isId, isString, isInteger, isOptionalId } from "../shared/validate.js";

export const PERSONA_IDS = ["work", "personal"];
export const DEFAULT_PERSONA = "personal";

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const isTime = value => isString(value) && TIME_PATTERN.test(value);
const isWeekday = value => isInteger(value) && value >= 0 && value <= 6;

export const isPersonaId = value => PERSONA_IDS.includes(value);

export const defaultPersonas = () => PERSONA_IDS.map(id => ({ id, remindFrom: "", remindTo: "", remindDays: [...ALL_DAYS], defaultBoardId: "" }));

// Shape only: the rules between the fields are in personasProblem, so one place words every refusal.
export const PERSONA_FIELDS = {
  id: isId, remindFrom: isString, remindTo: isString, remindDays: value => Array.isArray(value) && value.every(isInteger),
  defaultBoardId: isOptionalId,
};

// Boards saved before personas existed belong to Personal.
export const withPersonaDefault = board => ({ persona: DEFAULT_PERSONA, ...board });

function windowProblem({ remindFrom, remindTo, remindDays }) {
  if (remindFrom === "" && remindTo === "") return null;
  if (!isTime(remindFrom) || !isTime(remindTo)) return "needs both reminder times as HH:MM";
  if (remindFrom >= remindTo) return "must start its reminder window before it ends";
  if (!remindDays.length) return "needs at least one reminder day";
  return null;
}

function daysProblem({ remindDays }) {
  const valid = remindDays.every(isWeekday) && new Set(remindDays).size === remindDays.length;
  return valid ? null : "has invalid reminder days";
}

function defaultBoardProblem({ id, defaultBoardId }, boards) {
  if (defaultBoardId === "") return null;
  const board = boards.find(b => b.id === defaultBoardId);
  return board?.persona === id ? null : "has a default matrix that is not one of its matrices";
}

function personaProblem(persona, boards) {
  const problem = daysProblem(persona) ?? windowProblem(persona) ?? defaultBoardProblem(persona, boards);
  return problem && `persona "${persona.id}" ${problem}`;
}

export function personasProblem(personas, boards) {
  const ids = personas.map(p => p.id);
  const unknown = ids.find(id => !isPersonaId(id));
  if (unknown !== undefined) return `persona "${unknown}" does not exist`;
  if (new Set(ids).size !== ids.length) return "a persona is listed twice";
  if (ids.length !== PERSONA_IDS.length) return "there must be exactly one entry for each persona";
  for (const persona of personas) {
    const problem = personaProblem(persona, boards);
    if (problem) return problem;
  }
  return null;
}
