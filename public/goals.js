// Goals: the Goals view (goal cards, and one goal's practice and stages), the goal editor, and goal and stage menus.
// Loaded before app.js; its functions use app.js's state and helpers (S, render, esc, …) when they run.
const REPEAT_LABELS = {daily: "Every day", weekdays: "Every weekday", weekly: "Every week"};
const NEW_MATRIX = "__new__";
const DAY_MS = 24 * 3600 * 1000;
const GOAL_QUADRANT = 2;  // goal work is usually important but not urgent

const goalById = id => S.goals.find(g => g.id === id);
const goalTasks = goal => S.tasks.filter(t => t.goalId === goal.id);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Progress counts one-off tasks; practice never "finishes".
function goalProgress(goal){
  const oneOff = goalTasks(goal).filter(t => !t.repeat);
  return {done: oneOff.filter(t => t.done).length, total: oneOff.length};
}

// The first open one-off task, in stage order, then by date.
function nextStep(goal){
  const order = new Map(goal.stages.map((s, i) => [s.id, i]));
  const rank = t => (order.has(t.stageId) ? order.get(t.stageId) : goal.stages.length);
  return sortTasks(goalTasks(goal).filter(t => !t.done && !t.repeat)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

function daysLeftText(targetDate){
  const days = Math.round((new Date(targetDate + "T00:00") - new Date(today() + "T00:00")) / DAY_MS);
  if (days < 0) return `${plural(-days, "day")} past the target`;
  if (days === 0) return "Target is today";
  return `${plural(days, "day")} left`;
}

function goalOptionsHTML(selectedId, {allPersonas = false} = {}){
  const choices = (allPersonas ? S.goals : personaGoals()).filter(g => !g.done || g.id === selectedId);
  return `<option value="">No goal</option>` + choices.map(g =>
    `<option value="${esc(g.id)}" ${g.id === selectedId ? "selected" : ""}>${esc(g.title)} (${esc(board(g.boardId)?.name ?? "")})</option>`).join("");
}

function progressHTML({done, total}){
  const percent = total ? Math.round(done / total * 100) : 0;
  return `<div class="gprog" role="img" aria-label="${done} of ${total} tasks done"><i style="width:${percent}%"></i></div>
    <span class="gprogtext">${total ? `${done} of ${plural(total, "task")} done` : "No tasks yet"}</span>`;
}

function goalMetaHTML(goal){
  const target = goal.targetDate ? `<span>${esc(daysLeftText(goal.targetDate))}</span>` : "";
  return `<p class="gmeta"><span>${esc(board(goal.boardId)?.name ?? "")}</span>${target}</p>`;
}

function goalCardHTML(goal){
  const next = nextStep(goal);
  const hasOneOff = goalProgress(goal).total > 0;
  const nextText = next ? `Next: ${esc(next.title)}` : hasOneOff ? "Every one-off task is done" : "Add the first task";
  const practice = goalTasks(goal).filter(t => t.repeat)
    .map(t => `<span class="tag">${icon("repeat")} ${esc(t.title)}${t.streak ? ` ${icon("flame")} ${t.streak}` : ""}</span>`).join("");
  return `<article class="gcard" data-goal-open="${esc(goal.id)}" tabindex="0" role="button" aria-label="Open goal ${esc(goal.title)}">
    <h3>${esc(goal.title)}</h3>${goalMetaHTML(goal)}
    ${goal.why ? `<p class="gwhy">${esc(goal.why)}</p>` : ""}
    ${progressHTML(goalProgress(goal))}
    <p class="gnext">${nextText}</p>
    ${practice ? `<div class="cmeta">${practice}</div>` : ""}
  </article>`;
}

// The tab row of the Goals view, in place of the matrix tabs: all goals, one tab per open goal, and New goal.
function goalTabsHTML(){
  const openTasks = goal => goalTasks(goal).filter(t => !t.done).length;
  const goals = personaGoals();
  const shown = goals.filter(g => !g.done || g.id === S.openGoal);
  return `<button class="board goal ${S.openGoal ? "" : "on"}" data-goal-tab="">All goals <span class="n">${goals.length}</span></button>`
    + shown.map(g => `<button class="board goal ${g.id === S.openGoal ? "on" : ""}" data-goal-tab="${esc(g.id)}">${icon("target")} <span class="gt">${esc(g.title)}</span> <span class="n">${openTasks(g)}</span></button>`).join("")
    + `<button class="board add" data-goal-new>+ New goal</button>`;
}

function renderGoalList(){
  const goals = personaGoals();
  const active = goals.filter(g => !g.done), finished = goals.filter(g => g.done);
  let h = `<div class="ghead2"><h2 class="gtitle">Goals</h2></div>`;
  if (!goals.length) {
    h += `<div class="gempty"><p>Set a goal: something you want to learn or achieve. Break it into stages, add the tasks for each stage, and add practice that repeats every day or week.</p></div>`;
  } else {
    h += `<div class="ggrid">${active.map(goalCardHTML).join("")}</div>`;
    if (finished.length) h += `<h3 class="gsection">Finished</h3><div class="ggrid">${finished.map(goalCardHTML).join("")}</div>`;
  }
  $("#main").innerHTML = h;
}

function goalTaskRowHTML(t){
  return `<div class="row ${t.done ? "done" : ""}" data-id="${esc(t.id)}" style="${quadrantStyle(t.q)}">
    ${checkHTML(t)}
    ${taskTitleHTML(t, blockedLineHTML(t))}
    <div class="cmeta"><span class="tag qtag">${Q[t.q].name}</span>${metaTags(t, false, {showGoal: false})}</div>
  </div>`;
}

function practiceRowHTML(t){
  return `<div class="row" data-id="${esc(t.id)}" style="${quadrantStyle(t.q)}">
    <button class="check" data-act="toggle" aria-label="Log a session of ${esc(t.title)}"></button>
    ${taskTitleHTML(t, `<small class="psub">${esc(REPEAT_LABELS[t.repeat])}, next session ${esc(shortDate(t.date))}</small>`)}
    <div class="pstats"><span role="img" aria-label="Streak ${t.streak}" title="Streak">${icon("flame")} ${t.streak}</span><span>${plural(t.doneCount, "session")}</span></div>
  </div>`;
}

function stageSectionHTML(stage, index, tasks){
  const title = stage ? esc(stage.title) : "No stage";
  return `<section class="stage">
    <div class="stagehead">${stage ? `<span class="stagenum">${index + 1}</span>` : ""}<h3>${title}</h3>
      <span class="stagecount">${tasks.filter(t => t.done).length} of ${tasks.length}</span>
      ${stage ? `<button class="mini" data-opens-menu data-stage-menu="${esc(stage.id)}" aria-label="Options for ${title}">⋮</button>` : ""}</div>
    <div class="rows">${tasks.length ? sortTasks(tasks).map(goalTaskRowHTML).join("") : `<div class="empty">No tasks in this stage yet</div>`}</div>
    <form class="stageadd" data-stage="${stage ? esc(stage.id) : ""}"><input placeholder="+ Add a task" enterkeyhint="done" aria-label="Add a task to ${title}"></form>
  </section>`;
}

function renderGoalDetail(goal){
  const tasks = goalTasks(goal);
  const practice = tasks.filter(t => t.repeat), oneOff = tasks.filter(t => !t.repeat);
  const stageIds = new Set(goal.stages.map(s => s.id));
  const unstaged = oneOff.filter(t => !stageIds.has(t.stageId));
  let h = `<div class="gdetail">
    <button class="backlink" data-goal-back>← All goals</button>
    <div class="gdhead"><div>
        <h2 class="gtitle">${esc(goal.title)}${goal.done ? ` <span class="tag">Finished</span>` : ""}</h2>
        ${goalMetaHTML(goal)}${goal.why ? `<p class="gwhy">${esc(goal.why)}</p>` : ""}
      </div><button class="iconbtn" data-opens-menu data-goal-menu="${esc(goal.id)}" aria-label="Goal options">⋯</button></div>
    ${progressHTML(goalProgress(goal))}
    <section class="stage">
      <div class="stagehead"><h3>Practice</h3><span class="stagecount">Repeats</span></div>
      <div class="rows">${practice.length ? practice.map(practiceRowHTML).join("")
        : `<div class="empty">Add something you'll do regularly, like “Practise 20 minutes”. Tick it each time you do it.</div>`}</div>
      <form class="stageadd" data-practice="1"><input placeholder="+ Add daily practice" enterkeyhint="done" aria-label="Add daily practice"></form>
    </section>`;
  h += goal.stages.map((s, i) => stageSectionHTML(s, i, oneOff.filter(t => t.stageId === s.id))).join("");
  if (unstaged.length || !goal.stages.length) h += stageSectionHTML(null, 0, unstaged);
  h += `<div class="btns"><button class="btn" data-stage-add>+ Add stage</button></div></div>`;
  $("#main").innerHTML = h;
}

function renderGoals(){
  const goal = goalById(S.openGoal);
  if (goal) return renderGoalDetail(goal);
  S.openGoal = null;
  renderGoalList();
}

/* ---------- Goal editor ---------- */
function openGoalEditor(goal){
  const isNew = !goal;
  const g = goal ? {...goal} : {id: uid(), boardId: "", title: "", why: "", targetDate: "", done: false, created: Date.now(), stages: []};
  const matrixOptions = (isNew ? `<option value="${NEW_MATRIX}">A new matrix for this goal</option>` : "")
    + boardOptionsHTML(g.boardId);
  $("#sheet").innerHTML = `<h2>${isNew ? "New goal" : "Edit goal"}</h2>
    <div class="field"><label for="gTitle">Goal</label><input id="gTitle" value="${esc(g.title)}" placeholder="What do you want to learn or achieve?" autocomplete="off"></div>
    <div class="field"><label for="gWhy">Why it matters</label><textarea id="gWhy" placeholder="e.g. Talk with family on the trip in March">${esc(g.why)}</textarea></div>
    <div class="grid2">
      <div class="field"><label for="gTarget">Target date</label><input id="gTarget" type="date" value="${esc(g.targetDate)}"></div>
      <div class="field"><label for="gBoard">Matrix</label><select id="gBoard">${matrixOptions}</select></div>
    </div>
    ${isNew ? `<div class="field"><label for="gStages">Stages, one per line (optional)</label><textarea id="gStages" placeholder="Basics&#10;Conversation&#10;Trip-ready"></textarea></div>` : ""}
    <div class="btns"><button class="btn" id="gCancel">Cancel</button><button class="btn primary" id="gSave">${isNew ? "Create goal" : "Save"}</button></div>`;
  $("#gCancel").onclick = closeSheet;
  $("#gSave").onclick = () => {
    const title = $("#gTitle").value.trim();
    if (!title){ $("#gTitle").focus(); toast("Name the goal"); return; }
    Object.assign(g, {title, why: $("#gWhy").value.trim(), targetDate: $("#gTarget").value});
    const chosen = $("#gBoard").value;
    if (chosen === NEW_MATRIX){
      const created = {id: uid(), name: title, persona: S.persona};
      S.boards.push(created);
      g.boardId = created.id;
    } else if (chosen !== g.boardId){
      // Moving a goal takes its tasks along, so they stay in the goal's matrix.
      goalTasks(g).forEach(t => { t.boardId = chosen; });
      g.boardId = chosen;
    }
    if (isNew){
      g.stages = $("#gStages").value.split("\n").map(s => s.trim()).filter(Boolean).map(stageTitle => ({id: uid(), title: stageTitle}));
      S.goals.push(g);
    } else {
      S.goals = S.goals.map(x => (x.id === g.id ? g : x));
    }
    S.view = "goals"; S.openGoal = g.id;
    closeSheet(); render(); toast(isNew ? "Goal created" : "Saved");
  };
  openSheet(); setTimeout(() => $("#gTitle").focus(), 50);
}

/* ---------- Goal and stage menus ---------- */
function goalMenu(anchor, goal){
  openMenu(anchor, [
    {label: "Edit goal", icon: "pencil", fn: () => openGoalEditor(goal)},
    {label: goal.done ? "Reopen goal" : "Mark goal finished", icon: goal.done ? "reopen" : "check", fn: () => { goal.done = !goal.done; render(); toast(goal.done ? "Goal finished" : "Goal reopened"); }},
    "-",
    {label: "Delete goal", icon: "trash", color: "var(--q1)", fn: async () => {
      if (!await askConfirm("Delete goal?", `“${goal.title}” is removed. Its ${plural(goalTasks(goal).length, "task")} stay in the matrix without a goal. ${RESTORE_HINT}`)) return;
      goalTasks(goal).forEach(t => { t.goalId = ""; t.stageId = ""; });
      S.goals = S.goals.filter(g => g.id !== goal.id); S.openGoal = null; render();
    }},
  ]);
}

function stageMenu(anchor, goal, stageId){
  const index = goal.stages.findIndex(s => s.id === stageId);
  const stage = goal.stages[index];
  const swap = other => { [goal.stages[index], goal.stages[other]] = [goal.stages[other], goal.stages[index]]; render(); };
  openMenu(anchor, [
    {label: "Rename stage", fn: async () => { const name = await askText("Rename stage", stage.title); if (name){ stage.title = name; render(); } }},
    ...(index > 0 ? [{label: "Move up", fn: () => swap(index - 1)}] : []),
    ...(index < goal.stages.length - 1 ? [{label: "Move down", fn: () => swap(index + 1)}] : []),
    "-",
    {label: "Delete stage", color: "var(--q1)", fn: async () => {
      const tasks = S.tasks.filter(t => t.stageId === stage.id);
      if (!await askConfirm("Delete stage?", `“${stage.title}” is removed. Its ${plural(tasks.length, "task")} move to No stage. ${RESTORE_HINT}`)) return;
      tasks.forEach(t => { t.stageId = ""; });
      goal.stages = goal.stages.filter(s => s.id !== stage.id); render();
    }},
  ]);
}

async function addStagePrompt(goal){
  const title = await askText("Add stage", "", "Stage name (e.g. Basics)");
  if (!title) return;
  goal.stages.push({id: uid(), title});
  render();
}

// Quick add inside a goal: a stage task (Schedule by default) or a daily practice starting today.
function addGoalTask(goal, form, title){
  const fields = {boardId: goal.boardId, q: GOAL_QUADRANT, goalId: goal.id, title};
  S.tasks.push(newTask(form.dataset.practice ? {...fields, repeat: "daily", date: today()} : {...fields, stageId: form.dataset.stage}));
}

function initGoalEvents(){
  $("#boards").addEventListener("click", e => {
    const tab = e.target.closest("[data-goal-tab]");
    if (tab){ S.openGoal = tab.dataset.goalTab || null; render(); window.scrollTo(0, 0); return; }
    if (e.target.closest("[data-goal-new]")) openGoalEditor();
  });
  const main = $("#main");
  main.addEventListener("click", e => {
    const open = e.target.closest("[data-goal-open]");
    if (open){ S.openGoal = open.dataset.goalOpen; render(); window.scrollTo(0, 0); return; }
    if (e.target.closest("[data-goal-back]")){ S.openGoal = null; render(); return; }
    const goalButton = e.target.closest("[data-goal-menu]");
    if (goalButton) return goalMenu(goalButton, goalById(goalButton.dataset.goalMenu));
    const stageButton = e.target.closest("[data-stage-menu]");
    if (stageButton) return stageMenu(stageButton, goalById(S.openGoal), stageButton.dataset.stageMenu);
    if (e.target.closest("[data-stage-add]")) addStagePrompt(goalById(S.openGoal));
  });
  main.addEventListener("keydown", e => {
    const card = e.target.closest("[data-goal-open]");
    if (card && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); card.click(); }
  });
  main.addEventListener("submit", e => {
    const form = e.target.closest(".stageadd");
    if (!form) return;
    e.preventDefault();
    const title = form.querySelector("input").value.trim();
    const goal = goalById(S.openGoal);
    if (!title || !goal) return;
    addGoalTask(goal, form, title);
    const selector = form.dataset.practice ? `.stageadd[data-practice]` : `.stageadd[data-stage="${form.dataset.stage}"]`;
    render();
    document.querySelector(`${selector} input`)?.focus();
  });
}
