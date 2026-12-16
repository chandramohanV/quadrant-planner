// A small planner state with two matrices, a goal with stages and linked tasks, shared by the Recently deleted tests.
import { task } from "../helpers/tool-state.js";
import { defaultPersonas } from "../../src/personas/validate.js";

export const NOW = 1764600000000;

export const learnGoal = () => ({ id: "g1", boardId: "b1", title: "Learn Spanish", why: "Trip", targetDate: "", done: false, created: 1,
  stages: [{ id: "s1", title: "Basics" }, { id: "s2", title: "Conversation" }] });

export const planner = () => ({
  boards: [{ id: "b1", name: "Personal", persona: "personal" }, { id: "b2", name: "Work", persona: "work" }],
  personas: defaultPersonas(),
  goals: [learnGoal()],
  tasks: [
    task({ id: "t1", boardId: "b1", title: "Plan trip" }),
    task({ id: "t2", boardId: "b1", title: "100 words", goalId: "g1", stageId: "s1" }),
    task({ id: "t3", boardId: "b1", title: "Book tutor", goalId: "g1", stageId: "s2" }),
    task({ id: "t4", boardId: "b2", title: "Pay invoice" }),
  ],
});

export const without = (list, id) => list.filter(item => item.id !== id);
