// A sample planner state and a runTool caller with a fixed clock and ids, shared by the MCP tool tests.
import { runTool } from "../../src/mcp/tools.js";
import { defaultPersonas } from "../../src/personas/validate.js";

export const TODAY = "2026-11-27";
export const NOW = 1000;
export const task = (over = {}) => ({ id: "t1", boardId: "b1", q: 2, title: "Plan roadmap", notes: "", date: "", time: "",
  dur: 30, done: false, created: 1, remindBy: [], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0,
  doneCount: 0, status: "", blockedReason: "", doneAt: 0, ...over });
export const sampleState = () => ({
  boards: [{ id: "b1", name: "Personal", persona: "personal" }, { id: "b2", name: "Work", persona: "work" }],
  tasks: [
    task(),
    task({ id: "t2", boardId: "b2", q: 1, title: "Pay invoice", date: "2026-11-25", notes: "vendor ACME" }),
    task({ id: "t3", boardId: "b2", q: 1, title: "Call bank", date: TODAY, time: "09:00" }),
    task({ id: "t4", boardId: "b1", q: 4, title: "Old thing", done: true }),
    task({ id: "t5", boardId: "b1", q: 3, title: "Book trip", date: "2026-12-03" }),
  ],
  goals: [],
  personas: defaultPersonas(),
});
let counter = 0;
export const call = (name, args = {}, state = sampleState()) =>
  runTool(name, args, { state, today: TODAY, newId: () => `new${++counter}`, now: NOW, timeZone: "Europe/Amsterdam" });
export const ids = result => result.result.tasks.map(t => t.id);

export const spanish = { id: "g1", boardId: "b1", title: "Learn Spanish", why: "Trip", targetDate: "2027-03-31", done: false, created: 1,
  stages: [{ id: "s1", title: "Basics" }, { id: "s2", title: "Conversation" }] };
export const goalState = () => ({ ...sampleState(), goals: [structuredClone(spanish)], tasks: [
  ...sampleState().tasks,
  task({ id: "g-t1", title: "100 words", goalId: "g1", stageId: "s1", done: true }),
  task({ id: "g-t2", title: "Book tutor", goalId: "g1", stageId: "s2" }),
  task({ id: "g-t3", title: "Practise 20 min", goalId: "g1", stageId: "s2", repeat: "daily", date: TODAY, streak: 4, doneCount: 12 }),
] });
