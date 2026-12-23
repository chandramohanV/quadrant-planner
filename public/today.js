// The Today page: which tasks of every matrix it lists, under which heading, and how the page shows and changes them.
// Loaded before app.js; the page functions use app.js's state and helpers (S, render, esc, …) when they run.
const SCHEDULE_QUADRANT = 2;
const TodayRules = (() => {
  const UNTIMED = "99:99"; // sorts after every clock time
  const STARTED_STATUSES = ["doing", "blocked"];

  const byTime = (a, b) => (a.time || UNTIMED).localeCompare(b.time || UNTIMED);
  const byDateThenTime = (a, b) => a.date.localeCompare(b.date) || byTime(a, b);
  const byTimeThenQuadrant = (a, b) => byTime(a, b) || a.q - b.q;
  const isStarted = task => STARTED_STATUSES.includes(task.status);

  // The first group that fits, or "" for a task Today does not list.
  function groupNameOf(task, todayIso) {
    if (task.date && task.date < todayIso) return "overdue";
    if (task.date === todayIso) return "today";
    if (isStarted(task)) return "inProgress";
    if (!task.date && task.q === SCHEDULE_QUADRANT) return "makeTimeFor";
    return "";
  }

  // A task just ticked stays on screen while it can still be undone. statusBeforeDone gives the status it had then, so
  // that it keeps its place, or null for a finished task that is no longer shown.
  function groupTasks(tasks, todayIso, statusBeforeDone = () => null) {
    const groups = { overdue: [], today: [], inProgress: [], makeTimeFor: [] };
    for (const task of tasks) {
      const status = task.done ? statusBeforeDone(task) : task.status;
      if (status === null) continue;
      const name = groupNameOf({ ...task, status }, todayIso);
      if (name) groups[name].push(task);
    }
    groups.overdue.sort(byDateThenTime);
    groups.today.sort(byTimeThenQuadrant);
    return groups;
  }

  const countLeft = ({ overdue, today }) => [...overdue, ...today].filter(task => !task.done).length;

  const tileTitles = (tasks, limit = 4) => ({ shown: tasks.slice(0, limit), moreCount: Math.max(0, tasks.length - limit) });

  return { groupTasks, countLeft, tileTitles };
})();

/* ---------- Today page ---------- */
const TODAY_GROUP_TITLES = {overdue:"Overdue", today:"Today", inProgress:"In progress", makeTimeFor:"Make time for"};
const MAKE_TIME_SHOWN = 3;
// Kept in memory, so that a re-render neither loses what is typed nor closes "Show all".
let todayDraft = "";
let showAllMakeTime = false;

function todayTasks(){
  if (!S.todayPersona) return S.tasks;
  const ids = personaBoardIds(S.todayPersona);
  return S.tasks.filter(t => ids.has(t.boardId));
}

// Where the add box puts a task: the persona on show, so that it doesn't vanish behind the filter.
const todayTargetBoardId = () => activeBoardIdOf(S.todayPersona || S.persona) ?? S.boards[0]?.id ?? null;

// One quiet label for where a task lives.
function todayWhereHTML(t){
  const b = board(t.boardId);
  return b ? `<span class="twhere">${PERSONA_LABELS[b.persona]} · ${esc(b.name)}</span>` : "";
}

function todayRowHTML(t, {canDoToday = false, showDay = true} = {}){
  const doTodayButton = canDoToday && !t.done ? `<button class="btn small" data-do-today>Do today</button>` : "";
  return `<div class="trow ${t.done ? "done" : ""}" data-id="${esc(t.id)}" style="--qc:${Q[t.q].c}">
    <span class="qnum" title="${Q[t.q].name}">${t.q}</span>
    ${checkHTML(t)}
    <div class="tmain">
      <div class="cbody" data-act="edit"><div class="ct">${esc(t.title)}${blockedLineHTML(t)}</div>
        <div class="cmeta">${todayWhereHTML(t)}${metaTags(t, false, {showDay})}</div></div>
      ${doTodayButton}
    </div>
    <button class="mini" data-act="menu" title="More" aria-label="More">⋮</button>
  </div>`;
}

const shownInGroup = (name, tasks) => (name === "makeTimeFor" && !showAllMakeTime ? tasks.slice(0, MAKE_TIME_SHOWN) : tasks);

function todayGroupHTML(name, tasks){
  if (!tasks.length) return "";
  const canDoToday = name === "makeTimeFor";
  const showDay = name !== "today";
  const shown = shownInGroup(name, tasks);
  const more = shown.length < tasks.length ? `<button class="showall" data-show-all>Show all ${tasks.length}</button>` : "";
  return `<section class="tgroup"><h3>${TODAY_GROUP_TITLES[name]}</h3>
    <div class="rows">${shown.map(t => todayRowHTML(t, {canDoToday, showDay})).join("")}${more}</div></section>`;
}

function todayHeadHTML(groups){
  const date = new Date().toLocaleDateString(undefined, {weekday:"long", day:"numeric", month:"long"});
  const hasDue = groups.overdue.length || groups.today.length;
  const left = hasDue ? `<span class="tleft">${TodayRules.countLeft(groups)} left</span>` : "";
  return `<div class="thead"><h2>Today</h2><span class="tdate">${date}</span>${left}</div>
    ${hasDue ? "" : `<p class="tnothing">Nothing due today.</p>`}`;
}

function todayAddHTML(){
  const target = board(todayTargetBoardId());
  const hint = target ? `<button type="button" class="addhint" data-add-details>Adds to ${esc(target.name)} · ${Q[SCHEDULE_QUADRANT].name} · today</button>` : "";
  return `<form class="todayadd"><input value="${esc(todayDraft)}" placeholder="+ Add a task" enterkeyhint="done" autocomplete="off" aria-label="Add a task for today"></form>${hint}`;
}

// The last used matrix beside the list (wide screens only). A task the list already shows is counted, not repeated.
function sideMatrixHTML(listedIds){
  const boardId = todayTargetBoardId(); if (!boardId) return "";
  const open = S.tasks.filter(t => t.boardId === boardId && !t.done);
  const tiles = [1,2,3,4].map(q => {
    const inQuadrant = quadrantTasks(open, q);
    const elsewhere = inQuadrant.filter(t => !listedIds.has(t.id));
    return tileHTML(q, elsewhere, {inTodayCount: inQuadrant.length - elsewhere.length});
  }).join("");
  return `<select id="sideMatrix" aria-label="Matrix">${boardOptionsHTML(boardId, {allPersonas:true})}</select><div class="tiles">${tiles}</div>`;
}

function renderToday(){
  const groups = TodayRules.groupTasks(todayTasks(), today(), statusBeforeDone);
  const names = Object.keys(TODAY_GROUP_TITLES);
  const sections = names.map(name => todayGroupHTML(name, groups[name])).join("");
  const listedIds = new Set(names.flatMap(name => shownInGroup(name, groups[name])).map(t => t.id));
  $("#main").innerHTML = `<div class="todaypage"><section class="todaylist">${todayHeadHTML(groups)}${todayAddHTML()}${sections}</section><aside class="todayside">${sideMatrixHTML(listedIds)}</aside></div>`;
}

const todayAddInput = () => $(".todayadd input");

// The cursor in the add box, if the user is in it, so that a re-render can put it back.
function todayAddSelection(){
  const input = todayAddInput();
  return input && input === document.activeElement ? [input.selectionStart, input.selectionEnd] : null;
}
function restoreTodayAddSelection(selection){
  const input = todayAddInput();
  if (!input || !selection) return;
  input.focus();
  input.setSelectionRange(...selection);
}

const todayTaskFields = (boardId, title) => ({boardId, q: SCHEDULE_QUADRANT, title, date: today()});

// A task added on Today can land in the persona the filter hides, so say where it went.
function addedMessage(t){
  const b = board(t.boardId);
  const isHidden = S.view === "today" && S.todayPersona && b && b.persona !== S.todayPersona;
  return isHidden ? `Added to ${b.name}` : "Task added";
}

function addTodayTask(){
  const title = todayDraft.trim(); if (!title) return;
  const boardId = todayTargetBoardId(); if (!boardId) return toast("Add a matrix first");
  const added = newTask(todayTaskFields(boardId, title));
  S.tasks.push(added);
  todayDraft = "";
  render();
  const message = addedMessage(added);
  if (message !== "Task added") toast(message);  // a task that shows up in the list needs no toast
  todayAddInput()?.focus();
}

// The full form, to choose something other than what the add box would.
function openTodayForm(title){
  const boardId = todayTargetBoardId(); if (!boardId) return toast("Add a matrix first");
  const clearsDraft = title ? {onCommit: () => { todayDraft = ""; }} : {};  // opened without it, the draft is left alone
  openEditor(null, todayTaskFields(boardId, title), clearsDraft);
}

function setTaskDate(id, date){
  const t = task(id); if (!t) return;
  t.date = date;
  render();
}
function doToday(id){
  const t = task(id); if (!t) return;
  const dateBefore = t.date;
  setTaskDate(id, today());
  showUndo("Moved to today", () => setTaskDate(id, dateBefore));
}

// Choosing a matrix beside Today makes it the current one; a filtered list follows it, so that both show the same persona.
function chooseSideMatrix(id){
  makeCurrentMatrix(id);
  if (S.todayPersona) S.todayPersona = S.persona;
  render();
  $("#sideMatrix")?.focus();
}
function openSideMatrix(){
  makeCurrentMatrix(todayTargetBoardId());
  navigate(S.persona, "matrix");
}

function initTodayEvents(){
  const main = $("#main");
  main.addEventListener("click", e => {
    const doButton = e.target.closest("[data-do-today]");
    if (doButton) return doToday(doButton.closest("[data-id]").dataset.id);
    if (e.target.closest("[data-show-all]")){ showAllMakeTime = true; render(); return; }
    if (e.target.closest("[data-add-details]")) openTodayForm(todayDraft.trim());
  });
  main.addEventListener("change", e => { if (e.target.id === "sideMatrix") chooseSideMatrix(e.target.value); });
  main.addEventListener("input", e => { if (e.target.closest(".todayadd")) todayDraft = e.target.value; });
  main.addEventListener("submit", e => {
    if (!e.target.closest(".todayadd")) return;
    e.preventDefault();
    addTodayTask();
  });
}
