// The Quadrant app: rendering, editing, menus and sheets. Loaded after sync.js by index.html.
const Q = {
  1:{name:"Do first",  sub:"Urgent & important"},
  2:{name:"Schedule",  sub:"Important, not urgent"},
  3:{name:"Delegate",  sub:"Urgent, not important"},
  4:{name:"Eliminate", sub:"Neither urgent nor important"},
};
// The quadrant's colour, tint, and the colour of a number on the colour, for the style attribute of anything in it.
const quadrantStyle = q => `--qc:var(--q${q});--qs:var(--q${q}s);--on:var(--on-q${q})`;
const LEGACY_KEY = "quadrant-planner-v1";  // where tasks lived before they moved to the server
const PREFS_KEY = "quadrant-prefs";
const DEFAULT_PREFS = {activeByPersona:{}, active:null, persona:"personal", view:"matrix", listBoard:"all", listStatus:"open", listSort:"due", openGoal:null, todayPersona:"", inflightOpen:false};
const uid = () => Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

// A task with its quadrant's reminder defaults; the fields passed in win.
const newTask = fields => ({id:uid(), notes:"", date:"", time:"", dur:30, done:false, doneAt:0, created:Date.now(), goalId:"", stageId:"", repeat:"", streak:0, doneCount:0, status:"", blockedReason:"",
  ...QuadrantSync.reminderDefaults(fields.q), ...fields});
// Reminders the owner never changed follow the task to its new quadrant.
const moveTask = (t, q) => Object.assign(t, QuadrantSync.followQuadrant(t, q));
// Ticking a repeating task records a practice session and moves it to its next date instead of finishing it.
function toggleDone(t){
  if (t.repeat && !t.done){
    Object.assign(t, QuadrantSync.recordSession(t, today()));
    render();
    toast(`Session ${t.doneCount} logged, ${t.streak} in a row. Next: ${shortDate(t.date)}`, 3000);
    return;
  }
  const wasDone = t.done, before = progressOf(t);
  Object.assign(t, QuadrantSync.setDone(t, !t.done, Date.now()));
  afterDoneChange(t, wasDone, before);
}
// A task just finished stays on its card for a few seconds so a mis-tick can be undone, then leaves the quadrant.
// The same window as the Undo toast, so the card never leaves while Undo is still offered.
const UNDO_WINDOW_MS = 5000;
const leaving = new Map();  // task id -> {timer, before}; in memory only, so a reload simply drops finished tasks
const isInMatrix = t => !t.done || leaving.has(t.id);
// Today groups a just-ticked task by the status it had, so it keeps its place until it leaves.
const statusBeforeDone = t => leaving.get(t.id)?.before.status ?? null;
// What finishing a task overwrites, so that Undo can put it back.
const progressOf = ({status, blockedReason}) => ({status, blockedReason});
function stopLeaving(id){ clearTimeout(leaving.get(id)?.timer); leaving.delete(id); }
function startLeaving(id, before){
  stopLeaving(id);
  const timer = setTimeout(() => { leaving.delete(id); render(); }, UNDO_WINDOW_MS);
  leaving.set(id, {timer, before});
}
function reopenTask(t){
  stopLeaving(t.id);
  Object.assign(t, QuadrantSync.setDone(t, false, Date.now()));
  render();
}
function undoDone(id, before){
  const t = task(id); if (!t) return;
  stopLeaving(id);
  Object.assign(t, QuadrantSync.setDone(t, false, Date.now()), before);
  render();
}
function afterDoneChange(t, wasDone, before){
  if (t.done && !wasDone){
    startLeaving(t.id, before); render();
    showUndo("Done", () => undoDone(t.id, before));
    return;
  }
  if (!t.done) stopLeaving(t.id);
  render();
}
// Progress is opt-in: a tracked task shows its status in place of the tick box.
const STATUS_ICONS = {
  todo:  `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  doing: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 2.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/></svg>`,
  done:  `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="currentColor"/><path d="M6 10.2l2.7 2.7L14 7.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};
const statusFaceHTML = t => (t.status === "blocked" ? QuadrantSync.STATUS_LABELS.blocked : STATUS_ICONS[t.status]);
// The control that finishes a task: a tick box, or for a tracked task a button that opens its progress menu.
function checkHTML(t){
  if (!t.status) return `<button class="check ${t.done?"on":""}" data-act="toggle" aria-label="Done"></button>`;
  return `<button class="status s-${t.status}" data-act="status" aria-label="Progress: ${QuadrantSync.STATUS_LABELS[t.status]}">${statusFaceHTML(t)}</button>`;
}
// Why a task is blocked, under its title; the reason is user text, so it is escaped.
const blockedLineHTML = t => (t.status === "blocked" && t.blockedReason ? `<div class="why">${esc(t.blockedReason)}</div>` : "");
async function chooseStatus(t, status){
  let reason = "";
  if (status === "blocked"){
    reason = await askText("Blocked because…", t.blockedReason, "Reason (optional)", true);
    if (reason === null) return;
  }
  const wasDone = t.done, before = progressOf(t);
  Object.assign(t, QuadrantSync.setStatus(t, status, reason, Date.now()));
  afterDoneChange(t, wasDone, before);
  if (!t.done || wasDone) toast(`Progress: ${QuadrantSync.STATUS_LABELS[status]}`);
}
function statusMenu(anchor, t){
  openMenu(anchor, QuadrantSync.STATUSES.map(status => ({
    label: `${t.status === status ? "✓ " : ""}${QuadrantSync.STATUS_LABELS[status]}${status === "blocked" ? "…" : ""}`,
    fn: () => { const current = task(t.id); if (current) chooseStatus(current, status); },  // a refresh may have replaced it
  })));
}
const monthDay = iso => new Date(iso+"T00:00").toLocaleDateString(undefined, {month:"short", day:"numeric"});
const isLate = t => !t.done && Boolean(t.date) && t.date < today();
const shortDate = iso => (iso === today() ? "today" : new Date(iso+"T00:00").toLocaleDateString(undefined, {weekday:"short", month:"short", day:"numeric"}));
function defaultState(){
  const b1 = {id:uid(), name:"Personal", persona:"personal"}, b2 = {id:uid(), name:"Work", persona:"work"};
  return { boards:[b1,b2], goals:[], personas:QuadrantSync.defaultPersonas(), active:b1.id, view:"matrix", listBoard:"all", listStatus:"open", listSort:"due",
    tasks:[
      newTask({boardId:b1.id, q:1, title:"Pay electricity bill", date:today()}),
      newTask({boardId:b1.id, q:2, title:"Plan weekly workouts", dur:60}),
      newTask({boardId:b2.id, q:2, title:"Draft Q1 roadmap", notes:"Tap a task to edit · drag between quadrants on desktop", dur:90}),
      newTask({boardId:b2.id, q:3, title:"Reply to vendor emails"}),
    ]};
}
function today(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function readJson(key){ try { return JSON.parse(localStorage.getItem(key)) } catch(e) { return null } }

/* Matrices and tasks live on the server; only view preferences stay on this device. */
let S = {...DEFAULT_PREFS, ...readJson(PREFS_KEY), boards:[], tasks:[], goals:[], personas:QuadrantSync.defaultPersonas()};
S.activeByPersona = {...S.activeByPersona};  // the last matrix opened in each persona, on this device
const data = () => ({boards:S.boards, tasks:S.tasks, goals:S.goals, personas:S.personas});
const prefs = () => Object.fromEntries(Object.keys(DEFAULT_PREFS).map(k => [k, S[k]]));
const SYNC_LABELS = {saving:"Saving…", saved:"Saved", error:"Not saved — retrying", rejected:"Not saved — the server refused the data"};
const sync = QuadrantSync.createSync({
  fetchFn: (url, init) => fetch(url, init),
  storage: localStorage,
  onStatus: showSyncStatus,
  onUnauthorized: () => { sync.clearToken(); showLogin("You've been signed out. Sign in again."); },
  onConflict: async () => {
    await loadFromServer();
    toast("Another device changed your tasks, so the latest version was loaded. Redo your last change if it's missing.", 6000);
  },
});
const save = () => {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs())) } catch(e) {}
  sync.schedulePush(data());
};
const board = id => S.boards.find(b => b.id === id);
const task = id => S.tasks.find(t => t.id === id);

function showSyncStatus(status){
  const el = $("#syncStatus");
  el.textContent = SYNC_LABELS[status];
  el.classList.toggle("bad", status==="error" || status==="rejected");
  el.classList.toggle("quiet", status==="saved");
  if (status==="saved" && legacyUploadPending){ localStorage.removeItem(LEGACY_KEY); legacyUploadPending = false; }
}

/* ---------- Server: password, loading, first-time upload ---------- */
// True while this browser's old-version tasks have been added but not yet confirmed saved on the server.
let legacyUploadPending = false;
function readLegacy(){
  const legacy = QuadrantSync.normalizeData(readJson(LEGACY_KEY));
  return legacy && legacy.boards.length ? legacy : null;
}
/* Sign-in, or first-run setup of the owner's account while none exists. */
let loginMode = "signin";
const SETUP_INTRO = "Create the sign-in you'll use on every device. The setup key proves it's you: it's the app's old shared password.";
function setLoginMode(mode, msg){
  loginMode = mode;
  const isSetup = mode === "setup";
  $("#loginTitle").textContent = isSetup ? "Set up your sign-in" : "Sign in";
  $("#loginMsg").textContent = msg || (isSetup ? SETUP_INTRO : "");
  $("#fieldSetupKey").hidden = !isSetup;
  $("#fieldConfirm").hidden = !isSetup;
  $("#loginPw").autocomplete = isSetup ? "new-password" : "current-password";
  $("#loginBtn").textContent = isSetup ? "Create account" : "Sign in";
  $("#loginBtn").disabled = false;
  $("#login").hidden = false;
  (isSetup ? $("#loginKey") : $("#loginEmail")).focus();
}
async function showLogin(msg){
  try {
    const {setupNeeded} = await sync.requestJson("/api/account/status");
    setLoginMode(setupNeeded ? "setup" : "signin", msg);
  } catch(err) {
    setLoginMode("signin", "Can't reach the server. Check your connection, then try again.");
  }
}
async function submitLogin(){
  const email = $("#loginEmail").value.trim(), password = $("#loginPw").value;
  if (loginMode === "setup" && password !== $("#loginPw2").value){ $("#loginMsg").textContent = "The two passwords don't match."; return; }
  $("#loginBtn").disabled = true;
  try {
    const {token} = loginMode === "setup"
      ? await sync.requestJson("/api/account/setup", {method:"POST", body:{setupKey:$("#loginKey").value, email, password}})
      : await sync.requestJson("/api/account/login", {method:"POST", body:{email, password}});
    sync.setToken(token);
    ["#loginKey","#loginPw","#loginPw2"].forEach(id => { $(id).value = ""; });
    await loadFromServer();
  } catch(err) {
    $("#loginMsg").textContent = err.message;
    $("#loginBtn").disabled = false;
  }
}
// The server's data as the app holds it.
const contentOf = remote => ({boards:remote.boards, tasks:remote.tasks, goals:remote.goals ?? [], personas:remote.personas ?? QuadrantSync.defaultPersonas()});
function applyRemote(remote){
  sync.setBaseline(remote);
  Object.assign(S, contentOf(remote));
}
// An empty server gets this browser's old tasks if it has any, otherwise the sample matrices.
function seedServer(remote){
  const legacy = readLegacy();
  const seed = legacy || defaultState();
  legacyUploadPending = Boolean(legacy);
  sync.setBaseline({rev:remote.rev, boards:[], tasks:[], goals:[], personas:remote.personas ?? QuadrantSync.defaultPersonas()});
  S.boards = seed.boards; S.tasks = seed.tasks; S.goals = seed.goals ?? []; S.personas = seed.personas ?? QuadrantSync.defaultPersonas();
}
// When the server already has data, old-version tasks in this browser are only added when the user asks.
function mergeLegacy(){
  const legacy = readLegacy(); if (!legacy) return;
  const boardIds = new Set(S.boards.map(b => b.id)), taskIds = new Set(S.tasks.map(t => t.id));
  const newBoards = legacy.boards.filter(b => !boardIds.has(b.id)), newTasks = legacy.tasks.filter(t => !taskIds.has(t.id));
  if (!newBoards.length && !newTasks.length){ localStorage.removeItem(LEGACY_KEY); toast("Those tasks are already here"); return; }
  S.boards.push(...newBoards); S.tasks.push(...newTasks);
  legacyUploadPending = true;
  render(); toast(`Added ${newTasks.length} task${newTasks.length===1?"":"s"} from this browser`);
}
async function loadFromServer(){
  try {
    const remote = await sync.fetchState();
    remote.boards.length ? applyRemote(remote) : seedServer(remote);
    $("#login").hidden = true;
    render();
    refreshPushInfo();
    if (remote.boards.length && readLegacy()) toast("This browser has tasks from the old version. Add them from ⋯ → Data & backups.", 6000);
  } catch(err) {
    if (err instanceof QuadrantSync.Unauthorized){ sync.clearToken(); showLogin("Sign in to open your tasks."); }
    else setLoginMode("signin", "Can't reach the server. Check your connection, then try again.");
  }
}
// Pick up changes made on other devices or through MCP, unless this one has unsaved edits or the user is typing.
const REFRESH_INTERVAL_MS = 30000;
const isUserEditing = () => {
  const el = document.activeElement;
  const typing = ["INPUT","TEXTAREA"].includes(el?.tagName) && el.type !== "password" && el.value !== "";
  return isSheetOpen() || typing;
};
// A redraw between press and release would swallow the click, so it waits until the pointer is up.
const CLICK_SETTLE_MS = 100;  // a tap's click can follow its release by a few milliseconds
let isPointerHeld = false, isRefreshWaiting = false;
let renderedDate = "";  // the day on screen, so that Today rolls over at midnight
function holdPointer(){ isPointerHeld = true; }
function releasePointer(){
  isPointerHeld = false;
  if (!isRefreshWaiting) return;
  isRefreshWaiting = false;
  setTimeout(refreshFromServer, CLICK_SETTLE_MS);
}
// A drag cancels its pointer but is still a press, until it ends or drops.
let isDragging = false;
addEventListener("pointerdown", holdPointer, true);
addEventListener("dragstart", () => { isDragging = true; }, true);
["pointerup","pointercancel","blur"].forEach(type => addEventListener(type, () => { if (!isDragging) releasePointer(); }, true));
["dragend","drop"].forEach(type => addEventListener(type, () => { isDragging = false; releasePointer(); }, true));
async function refreshFromServer(){
  if (document.hidden || !$("#login").hidden || !S.boards.length || sync.isDirty() || isUserEditing()) return;
  try {
    const remote = await sync.fetchState();
    if (sync.isDirty() || isUserEditing() || !remote.boards.length) return;
    if (QuadrantSync.sameData(data(), contentOf(remote)) && renderedDate === today()){
      sync.setBaseline({rev:remote.rev, ...data()});
      return;
    }
    if (isPointerHeld){ isRefreshWaiting = true; return; }
    applyRemote(remote); render();
  } catch(err) {
    if (err instanceof QuadrantSync.Unauthorized){ sync.clearToken(); showLogin("You've been signed out. Sign in again."); }
  }
}
$("#loginForm").addEventListener("submit", e => { e.preventDefault(); submitLogin(); });
document.addEventListener("visibilitychange", refreshFromServer);
window.addEventListener("focus", refreshFromServer);
setInterval(refreshFromServer, REFRESH_INTERVAL_MS);

/* ---------- Light and dark mode (per device; no choice means follow the device) ---------- */
const THEME_KEY = "quadrant-theme";
const deviceDark = matchMedia("(prefers-color-scheme: dark)");
const chosenTheme = () => document.documentElement.dataset.theme || null;
const isDark = () => (chosenTheme() ?? (deviceDark.matches ? "dark" : "light")) === "dark";
function showTheme(){
  const label = isDark() ? "Switch to light mode" : "Switch to dark mode";
  const btn = $("#themeBtn");
  btn.innerHTML = icon(isDark() ? "sun" : "moon");
  btn.title = label; btn.setAttribute("aria-label", label);
  $("#themeColor").content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
}
// "light" or "dark" pins this device; null goes back to following the device setting.
function setTheme(theme){
  try { theme ? localStorage.setItem(THEME_KEY, theme) : localStorage.removeItem(THEME_KEY); } catch(e) { /* still applies for this visit */ }
  if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
  showTheme();
}
$("#themeBtn").onclick = () => setTheme(isDark() ? "light" : "dark");
deviceDark.addEventListener("change", showTheme);
showTheme();

function toast(msg, ms=1800){ const t=$("#toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove("show"),ms); }

/* ---------- Google Calendar & ICS ---------- */
function pad(n){return String(n).padStart(2,"0")}
function fmtLocal(d){return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+"T"+pad(d.getHours())+pad(d.getMinutes())+"00"}
function fmtDay(d){return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())}
function eventRange(t){
  const date = t.date || today();
  if (t.time){
    const start = new Date(date+"T"+t.time);
    const end = new Date(start.getTime() + (Number(t.dur)||30)*60000);
    return {allDay:false, start, end};
  }
  const start = new Date(date+"T00:00"); const end = new Date(start); end.setDate(end.getDate()+1);
  return {allDay:true, start, end};
}
function details(t){ const b=board(t.boardId); return (t.notes? t.notes+"\n\n" : "") + `Eisenhower: Q${t.q} · ${Q[t.q].name} (${Q[t.q].sub})` + (b? `\nBoard: ${b.name}`:""); }
function gcalUrl(t){
  const r = eventRange(t);
  const dates = r.allDay ? fmtDay(r.start)+"/"+fmtDay(r.end) : fmtLocal(r.start)+"/"+fmtLocal(r.end);
  const p = new URLSearchParams({action:"TEMPLATE", text:t.title, dates, details:details(t)});
  if (!r.allDay) p.set("ctz", Intl.DateTimeFormat().resolvedOptions().timeZone);
  return "https://calendar.google.com/calendar/render?" + p.toString();
}
function icsEscape(s){return String(s).replace(/\\/g,"\\\\").replace(/\n/g,"\\n").replace(/[,;]/g,m=>"\\"+m)}
function downloadICS(list){
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Quadrant//Planner//EN","CALSCALE:GREGORIAN"];
  const stamp = new Date().toISOString().replace(/[-:]/g,"").split(".")[0]+"Z";
  list.forEach(t=>{
    const r = eventRange(t);
    lines.push("BEGIN:VEVENT","UID:"+t.id+"@quadrant","DTSTAMP:"+stamp,
      r.allDay ? "DTSTART;VALUE=DATE:"+fmtDay(r.start) : "DTSTART:"+fmtLocal(r.start),
      r.allDay ? "DTEND;VALUE=DATE:"+fmtDay(r.end) : "DTEND:"+fmtLocal(r.end),
      "SUMMARY:"+icsEscape(t.title),"DESCRIPTION:"+icsEscape(details(t)),"CATEGORIES:Q"+t.q+" "+Q[t.q].name,"END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n")], {type:"text/calendar"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = list.length===1 ? list[0].title.replace(/[^\w-]+/g,"_").slice(0,40)+".ics" : "quadrant-tasks.ics";
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}

/* ---------- Reminders ---------- */
const REMIND_CHANNELS = ["phone", "email"];
const CHANNEL_LABELS = {phone:"Phone", email:"Email"};
const CHANNEL_ICONS = {phone:"phone", email:"mail"};
const REMIND_BEFORE_LABELS = {0:"At the deadline", 15:"15 minutes before", 60:"1 hour before", 1440:"1 day before"};
const REMIND_AT_OPTION = "at";
const hasReminder = t => !t.done && t.remindBy.length > 0 && Boolean(t.remindAt || t.date);
function fmtRemindAt(value){ return new Date(value).toLocaleString(undefined, {weekday:"short", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit"}); }
function reminderSummary(t){
  if (!t.remindBy.length) return t.remindAt || t.date ? "Pick Phone and/or Email to get this reminder." : "No reminder.";
  const how = t.remindBy.join(" and ");
  if (t.remindAt) return `Reminds by ${how} on ${fmtRemindAt(t.remindAt)}.`;
  if (!t.date) return `Set a date or pick a specific time to get reminded by ${how}.`;
  const when = t.remindBefore === 0 ? "at the deadline" : `${REMIND_BEFORE_LABELS[t.remindBefore].toLowerCase()} the deadline`;
  return `Reminds by ${how} ${when}${t.time ? "" : " (date-only tasks are due at 09:00)"}.`;
}
// The next whole hour on this device, as an <input type="datetime-local"> value.
function nextWholeHour(){
  const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}
const suggestedRemindAt = t => (t.date ? `${t.date}T${t.time || "09:00"}` : nextWholeHour());

/* ---------- Phone notifications and reminder setup ---------- */
let pushInfo = {publicKey:"", emailConfigured:false};  // what the server has set up
let deviceNotificationsOn = false;                     // whether this browser has a push subscription
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
async function currentSubscription(){
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function refreshPushInfo(){
  try { pushInfo = await sync.requestJson("/api/push/key"); } catch(e) { /* keep the last known setup */ }
  try { deviceNotificationsOn = Boolean(await currentSubscription()); } catch(e) { deviceNotificationsOn = false; }
}
// What still stands between the chosen channels and a delivered reminder.
function reminderWarnings(t){
  const warnings = [];
  if (t.remindBy.includes("phone") && !deviceNotificationsOn) warnings.push("Phone notifications are off on this device. Turn them on in ⋯ → Reminders.");
  if (t.remindBy.includes("email") && !pushInfo.emailConfigured) warnings.push("Email reminders aren't set up yet.");
  return warnings;
}
function base64UrlToBytes(text){
  const binary = atob(text.replace(/-/g,"+").replace(/_/g,"/") + "===".slice((text.length+3)%4));
  return Uint8Array.from(binary, c=>c.charCodeAt(0));
}
async function turnOnNotifications(){
  if (await Notification.requestPermission() !== "granted") return toast("Notifications weren't allowed");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:base64UrlToBytes(pushInfo.publicKey)});
  await sync.requestJson("/api/push/subscribe", {method:"POST", body:sub.toJSON()});
  deviceNotificationsOn = true;
  toast("Notifications are on for this device");
}
async function turnOffNotifications(){
  const sub = await currentSubscription();
  if (sub){ await sync.requestJson("/api/push/subscribe", {method:"DELETE", body:{endpoint:sub.endpoint}}); await sub.unsubscribe(); }
  deviceNotificationsOn = false;
  toast("Notifications are off for this device");
}
async function sendTestNotification(){
  const {delivered} = await sync.requestJson("/api/push/test", {method:"POST"});
  toast(delivered ? `Test sent to ${delivered} device${delivered===1?"":"s"}` : "No device accepted the test. Turn notifications off and on again.", 4000);
}
function phoneStatus(){
  if (!pushSupported()) return {actions:[], text: isIos() && !isStandalone()
    ? "On iPhone, notifications only work in the home-screen app: tap Share → Add to Home Screen, open Quadrant from there, then come back here."
    : "This browser can't show notifications."};
  if (!pushInfo.publicKey) return {actions:[], text:"Phone notifications aren't set up on the server yet (the VAPID keys are missing)."};
  if (Notification.permission==="denied") return {actions:[], text:"Notifications are blocked for this site. Allow them in the browser's site settings, then come back."};
  if (deviceNotificationsOn) return {text:"On for this device.", actions:[{id:"nTest", label:"Send test", fn:sendTestNotification}, {id:"nOff", label:"Turn off", fn:turnOffNotifications}]};
  return {text:"Off for this device.", actions:[{id:"nOn", label:"Turn on", primary:true, fn:turnOnNotifications}]};
}
function quadrantDefaultText(q){
  const {remindBy, remindBefore} = QuadrantSync.reminderDefaults(q);
  if (!remindBy.length) return "No reminder";
  const how = remindBy.join(" and ");
  return `${how[0].toUpperCase()}${how.slice(1)}, ${REMIND_BEFORE_LABELS[remindBefore].toLowerCase()}`;
}
const quadrantLegend = () => `<ul class="qlegend">${[1,2,3,4].map(q => `<li style="${quadrantStyle(q)}"><span class="qbadge">${q}</span><b>${Q[q].name}</b><span class="qdesc">${esc(quadrantDefaultText(q))}</span></li>`).join("")}</ul>`;
async function openNotifications(){
  await refreshPushInfo();
  const phone = phoneStatus();
  const email = pushInfo.emailConfigured
    ? "Reminder emails go to the owner's address."
    : "Not set up yet. Add the RESEND_API_KEY and REMINDER_EMAIL secrets to the Worker, as the README describes.";
  $("#sheet").innerHTML = `<h2>Reminders &amp; notifications</h2>
    <div class="nsec"><h3>Phone notifications</h3><p>${esc(phone.text)}</p>
      ${phone.actions.length ? `<div class="btns">${phone.actions.map(a=>`<button class="btn ${a.primary?"primary":""}" id="${a.id}">${esc(a.label)}</button>`).join("")}</div>` : ""}</div>
    <div class="nsec"><h3>Email</h3><p>${esc(email)}</p></div>
    <div class="nsec"><h3>Google Calendar</h3><p>Open a task and choose Google Calendar to add it, which alerts you with your calendar's default notification. Reminder emails include the same link.</p></div>
    <div class="nsec"><h3>Reminders for new tasks</h3><p>Each quadrant starts tasks with its own reminder. Moving a task brings the new quadrant's reminder unless you changed it.</p>${quadrantLegend()}</div>
    <div class="btns"><button class="btn primary" id="nClose">Done</button></div>`;
  phone.actions.forEach(a => { $("#"+a.id).onclick = async () => {
    try { await a.fn(); } catch(err) { toast(err.message || "That didn't work", 4000); }
    openNotifications();
  }; });
  $("#nClose").onclick = closeSheet;
  openSheet();
}

/* ---------- Account: sign-out, password and access tokens for AI assistants ---------- */
const fmtShortDate = ms => new Date(ms).toLocaleDateString(undefined, {year:"numeric", month:"short", day:"numeric"});
async function requestOrToast(path, init){
  try { return await sync.requestJson(path, init); }
  catch(err) {
    if (err instanceof QuadrantSync.Unauthorized){ closeSheet(); sync.clearToken(); showLogin("You've been signed out. Sign in again."); }
    else toast(err.message, 4000);
    return null;
  }
}
function openSetupFromAccount(){
  $("#sheet").innerHTML = `<h2>Account</h2>
    <div class="nsec"><h3>Your own sign-in</h3><p>Quadrant still opens with the old shared password. Set up your own email and password instead. Afterwards the shared password stops working, and AI assistants need an access token from this screen.</p>
      <div class="btns"><button class="btn primary" id="aSetup">Set up sign-in</button></div></div>`;
  $("#aSetup").onclick = () => { closeSheet(); setLoginMode("setup"); };
  openSheet();
}
async function openAccount(newToken){
  const status = await requestOrToast("/api/account/status");
  if (!status) return;
  if (status.setupNeeded) return openSetupFromAccount();
  const info = await requestOrToast("/api/account");
  if (!info) return;
  const mcpCommand = token => `claude mcp add --scope user --transport http quadrant ${location.origin}/mcp --header "Authorization: Bearer ${token}"`;
  $("#sheet").innerHTML = `<h2>Account</h2>
    <div class="nsec"><h3>Signed in as ${esc(info.email)}</h3>
      <div class="btns"><button class="btn" id="aPassword">Change password</button><button class="btn" id="aSignOut">Sign out</button></div></div>
    <div class="nsec"><h3>AI assistants</h3><p>An access token lets Claude Code, Gemini or another MCP client use your tasks. It's shown once, so copy it straight away.</p>
      ${newToken ? `<div class="tokenbox"><code id="aNewToken">${esc(newToken)}</code><button class="btn small" id="aCopy">Copy</button></div>
        <p class="tokenhint">For Claude Code, run: <code>${esc(mcpCommand(newToken))}</code></p>` : ""}
      <ul class="plainlist">${info.tokens.map(t => `<li><span class="grow">${esc(t.label)}<small>Created ${esc(fmtShortDate(t.created))}</small></span><button class="btn small danger" data-revoke="${esc(t.id)}">Revoke</button></li>`).join("")}</ul>
      <form class="tokenform" id="aTokenForm"><input id="aTokenLabel" placeholder="Where you'll use it, e.g. Claude Code" maxlength="60" aria-label="Token name"><button class="btn">Create token</button></form></div>
    <div class="btns"><button class="btn primary" id="aDone">Done</button></div>`;
  $("#aDone").onclick = closeSheet;
  $("#aPassword").onclick = openChangePassword;
  $("#aSignOut").onclick = async () => {
    await requestOrToast("/api/account/logout", {method:"POST", body:{}});
    sync.clearToken(); location.reload();
  };
  if (newToken) $("#aCopy").onclick = () => navigator.clipboard?.writeText(newToken).then(() => toast("Token copied"), () => toast("Select the token and copy it"));
  $("#aTokenForm").onsubmit = async e => {
    e.preventDefault();
    const created = await requestOrToast("/api/account/tokens", {method:"POST", body:{label:$("#aTokenLabel").value}});
    if (created) openAccount(created.token);
  };
  $("#sheet").querySelectorAll("[data-revoke]").forEach(b => { b.onclick = async () => {
    if (!await askConfirm("Revoke this token?", "Anything still using it loses access to your tasks.", "Revoke")) return openAccount();
    if (await requestOrToast(`/api/account/tokens/${encodeURIComponent(b.dataset.revoke)}`, {method:"DELETE"})) toast("Token revoked");
    openAccount();
  }; });
  openSheet();
}
function openChangePassword(){
  $("#sheet").innerHTML = `<h2>Change password</h2>
    <div class="field"><label for="pCurrent">Current password</label><input id="pCurrent" type="password" autocomplete="current-password"></div>
    <div class="field"><label for="pNext">New password (at least 10 characters)</label><input id="pNext" type="password" autocomplete="new-password"></div>
    <div class="field"><label for="pNext2">Repeat new password</label><input id="pNext2" type="password" autocomplete="new-password"></div>
    <p class="tokenhint">Other signed-in devices will need to sign in again. Access tokens keep working.</p>
    <div class="btns"><button class="btn" id="pCancel">Cancel</button><button class="btn primary" id="pSave">Change password</button></div>`;
  $("#pCancel").onclick = () => openAccount();
  $("#pSave").onclick = async () => {
    if ($("#pNext").value !== $("#pNext2").value) return toast("The new passwords don't match");
    const done = await requestOrToast("/api/account/password", {method:"POST", body:{current:$("#pCurrent").value, next:$("#pNext").value}});
    if (done){ toast("Password changed"); openAccount(); }
  };
  openSheet(); setTimeout(() => $("#pCurrent").focus(), 50);
}

/* ---------- Daily backups ---------- */
async function restoreBackup(date){
  const data = QuadrantSync.normalizeData(await requestOrToast(`/api/backups/${date}`));
  if (!data || !data.boards.length) return toast("That backup couldn't be read");
  const taskCount = `${data.tasks.length} task${data.tasks.length===1?"":"s"}`;
  if (!await askConfirm(`Restore the backup from ${date}?`, `All matrices and tasks on every device are replaced with this backup (${data.boards.length} matrices, ${taskCount}).`, "Restore")) return;
  S.boards = data.boards; S.tasks = data.tasks; S.goals = data.goals; S.personas = data.personas;
  render(); toast(`Restored the backup from ${date}`);
}
async function downloadBackup(date){
  const data = await requestOrToast(`/api/backups/${date}`);
  if (!data) return;
  downloadBackupFile(data, date);
}
function downloadBackupFile(data, date){
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type:"application/json"}));
  a.download = `quadrant-backup-${date}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function openBackups(){
  const result = await requestOrToast("/api/backups");
  if (!result) return;
  const body = !result.configured
    ? `<p>Daily backups aren't set up on the server yet. The README explains how to turn them on.</p>`
    : result.backups.length
      ? `<p>A copy of all matrices and tasks is saved every night, and the last 30 days are kept.</p>
         <ul class="plainlist">${result.backups.map(b => `<li><span class="grow">${esc(fmtShortDate(`${b.date}T12:00`))}<small>${Math.max(1, Math.round(b.size/1024))} KB</small></span>
           <button class="btn small" data-download="${esc(b.date)}">Download</button><button class="btn small" data-restore="${esc(b.date)}">Restore</button></li>`).join("")}</ul>`
      : `<p>The first backup is saved tonight at 03:00 UTC. A copy is then saved every night, and the last 30 days are kept.</p>`;
  $("#sheet").innerHTML = `<h2>Backups</h2><div class="nsec">${body}</div><div class="btns"><button class="btn primary" id="bDone">Done</button></div>`;
  $("#bDone").onclick = closeSheet;
  $("#sheet").querySelectorAll("[data-download]").forEach(b => { b.onclick = () => downloadBackup(b.dataset.download); });
  $("#sheet").querySelectorAll("[data-restore]").forEach(b => { b.onclick = () => restoreBackup(b.dataset.restore); });
  openSheet();
}

/* ---------- Recently deleted: anything deleted in the last 30 days, restored one at a time ---------- */
const RESTORE_HINT = "You can restore it from Recently deleted for 30 days.";
const DELETED_ICONS = {matrix:"grid", goal:"target", stage:"steps", task:"check"};
const SAVE_WAIT_STEP_MS = 200, SAVE_WAIT_LIMIT_MS = 10000;
function deletedAge(ms){
  const days = Math.round((new Date(today()+"T00:00").getTime() - new Date(ms).setHours(0,0,0,0)) / DAY_MS);  // DAY_MS from goals.js
  if (days <= 0) return "today";
  return days === 1 ? "yesterday" : `${days} days ago`;
}
// The server restores into its own copy, so this device's unsaved edits must reach it first or they'd be overwritten.
async function waitForSave(){
  for (let waited = 0; sync.isDirty(); waited += SAVE_WAIT_STEP_MS){
    if (waited >= SAVE_WAIT_LIMIT_MS) return false;
    await new Promise(res => setTimeout(res, SAVE_WAIT_STEP_MS));
  }
  return true;
}
async function restoreDeleted(id){
  if (!await waitForSave()) return toast("Still saving; try again in a moment");
  const remote = await requestOrToast(`/api/deleted/${encodeURIComponent(id)}/restore`, {method:"POST", body:{}});
  if (!remote) return openDeleted();
  applyRemote(remote); render();
  toast(remote.note || "Restored", remote.note ? 4000 : 1800);
  openDeleted();
}
async function openDeleted(){
  const result = await requestOrToast("/api/deleted");
  if (!result) return;
  const body = result.items.length
    ? `<p>Deleted tasks, stages, goals and matrices are kept for 30 days.</p>
       <ul class="plainlist">${result.items.map(item => `<li><span class="grow">${DELETED_ICONS[item.kind] ? icon(DELETED_ICONS[item.kind]) : ""} ${esc(item.title)}<small>${esc(deletedAge(item.deletedAt))} · ${esc(item.detail)}</small></span>
         <button class="btn small" data-undelete="${esc(item.id)}">Restore</button></li>`).join("")}</ul>`
    : `<p>Nothing deleted in the last 30 days.</p>`;
  $("#sheet").innerHTML = `<h2>Recently deleted</h2><div class="nsec">${body}</div><div class="btns"><button class="btn primary" id="rdDone">Done</button></div>`;
  $("#rdDone").onclick = closeSheet;
  $("#sheet").querySelectorAll("[data-undelete]").forEach(b => { b.onclick = () => { b.disabled = true; restoreDeleted(b.dataset.undelete); }; });
  openSheet();
}

/* ---------- Personas: URLs, scope and the switch ---------- */
const PERSONA_LABELS = {work:"Work", personal:"Personal"};
/* ---------- Done log: finished tasks leave the quadrants and are listed here by day ---------- */
const CLEAR_AFTER_DAYS = 30;
const mondayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const doneTasksOf = boardIds => S.tasks.filter(t => t.done && boardIds.has(t.boardId));
function renderDoneButton(){
  const button = $("#doneLog"), b = board(S.active);
  const done = b && S.view === "matrix" ? doneTasksOf(new Set([b.id])) : [];
  button.hidden = !done.length;
  if (!done.length) return;
  const week = done.filter(t => t.doneAt >= mondayStart()).length;
  button.textContent = week ? `Done this week: ${week} · ${b.name}` : `Done log · ${b.name}`;
}
const clockTime = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function doneDayLabel(ms){
  if (!ms) return "Earlier";
  const day = new Date(ms); day.setHours(0, 0, 0, 0);
  const daysAgo = Math.round((new Date().setHours(0, 0, 0, 0) - day.getTime()) / DAY_MS);
  if (daysAgo <= 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return day.toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"});
}
// Newest first; tasks with an unknown completion time (doneAt 0) come last under "Earlier".
function groupByDoneDay(tasks){
  const groups = new Map();
  tasks.slice().sort((a, b) => b.doneAt - a.doneAt).forEach(t => {
    const label = doneDayLabel(t.doneAt);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(t);
  });
  return [...groups];
}
function doneRowHTML(t, showMatrix){
  const where = showMatrix ? `<span class="tag">${esc(board(t.boardId)?.name ?? "")}</span>` : "";
  const time = t.doneAt ? `<span class="dtime">${clockTime(t.doneAt)}</span>` : "";
  return `<li class="donerow" data-id="${esc(t.id)}"><span class="qnum" style="${quadrantStyle(t.q)}">${t.q}</span>
    <span class="grow dtitle">${esc(t.title)} ${where}</span>${time}<button class="btn" data-reopen>Reopen</button></li>`;
}
function openDoneLog(scope = "this"){
  const current = board(S.active); if (!current) return;
  const ids = scope === "all" ? personaBoardIds() : new Set([current.id]);
  const tasks = doneTasksOf(ids);
  const groups = groupByDoneDay(tasks).map(([label, list]) =>
    `<h3 class="dday">${esc(label)}</h3><ul class="plainlist">${list.map(t => doneRowHTML(t, scope === "all")).join("")}</ul>`).join("");
  $("#sheet").innerHTML = `<h2>Done · ${esc(current.name)}</h2>
    <div class="field"><select id="dScope" aria-label="Scope"><option value="this">${esc(current.name)}</option><option value="all">All ${PERSONA_LABELS[S.persona]} matrices</option></select></div>
    ${tasks.length ? groups : `<p class="dempty">Nothing finished yet</p>`}
    <div class="btns"><button class="btn" id="dClear">Clear done older than ${CLEAR_AFTER_DAYS} days</button></div>`;
  $("#dScope").value = scope;
  $("#dScope").onchange = e => openDoneLog(e.target.value);
  $("#dClear").onclick = () => clearOldDone(scope, ids);
  $("#sheet").querySelectorAll("[data-reopen]").forEach(btn => btn.onclick = () => {
    reopenTask(task(btn.closest("[data-id]").dataset.id));
    openDoneLog(scope); toast("Reopened");
  });
  $("#scrim").classList.add("side");
  openSheet();
}
async function clearOldDone(scope, boardIds){
  const cutoff = Date.now() - CLEAR_AFTER_DAYS * DAY_MS;
  const old = doneTasksOf(boardIds).filter(t => t.doneAt < cutoff);  // doneAt 0 (unknown) counts as old
  if (!old.length){ toast(`Nothing done more than ${CLEAR_AFTER_DAYS} days ago`); return; }
  $("#scrim").classList.remove("side");  // the confirm is a normal dialog, not a side panel
  const confirmed = await askConfirm("Clear old done tasks", `Remove ${old.length} task${old.length === 1 ? "" : "s"} done more than ${CLEAR_AFTER_DAYS} days ago? ${RESTORE_HINT}`, "Clear");
  if (confirmed){
    const gone = new Set(old);
    S.tasks = S.tasks.filter(t => !gone.has(t));
    render(); toast(`Cleared ${old.length}`);
  }
  openDoneLog(scope);
}
const personaBoards = (persona = S.persona) => S.boards.filter(b => b.persona === persona);
const personaBoardIds = persona => new Set(personaBoards(persona).map(b => b.id));
const personaTasks = () => { const ids = personaBoardIds(); return S.tasks.filter(t => ids.has(t.boardId)); };
const personaGoals = () => { const ids = personaBoardIds(); return S.goals.filter(g => ids.has(g.boardId)); };
const personaSettings = id => S.personas.find(p => p.id === id);
// The matrix to open when this device has no valid choice: the persona's default, else its first.
function fallbackBoardId(persona){
  const boards = personaBoards(persona), preferred = personaSettings(persona)?.defaultBoardId;
  return (boards.find(b => b.id === preferred) ?? boards[0])?.id ?? null;
}
// The matrix last used in a persona, on this device.
function activeBoardIdOf(persona){
  const boards = personaBoards(persona);
  const usable = id => boards.some(b => b.id === id);
  const current = persona === S.persona ? S.active : null;
  return [current, S.activeByPersona[persona]].find(usable) ?? fallbackBoardId(persona);
}
function resolveActive(){
  S.active = activeBoardIdOf(S.persona);
  S.activeByPersona[S.persona] = S.active;
}
function boardOptionsHTML(selectedId, {allPersonas = false} = {}){
  const options = boards => boards.map(b => `<option value="${esc(b.id)}" ${b.id === selectedId ? "selected" : ""}>${esc(b.name)}</option>`).join("");
  if (!allPersonas) return options(personaBoards());
  return QuadrantSync.PERSONA_IDS.map(id => `<optgroup label="${PERSONA_LABELS[id]}">${options(personaBoards(id))}</optgroup>`).join("");
}
// Applies the persona and view in a path; a path that isn't one opens Today.
function applyRoute(){
  const route = Routes.parsePath(location.pathname);
  if (!route) history.replaceState(null, "", Routes.pathFor(S.persona, "today"));
  showRoute(route ?? {persona:null, view:"today"});
}
function switchPersona(persona){
  if (persona === S.persona) return;
  S.persona = persona; S.active = null; S.openGoal = null; S.listBoard = "all";
}
function showRoute({persona, view, quad = null}){
  if (persona) switchPersona(persona);
  S.view = view;
  S.quad = quad;  // part of the address only, never a saved preference
  renderHeader();  // title, switch and tabs are right before the first load and on the sign-in screen
}
function navigate(persona, view, {quad = null, historyState = null} = {}){
  const path = Routes.pathFor(persona, view, quad);
  if (path !== location.pathname) history.pushState(historyState, "", path);
  showRoute({persona, view, quad});
  if (S.boards.length) render();
}
const openQuadrant = quad => navigate(S.persona, "matrix", {quad, historyState:{fromTiles:true}});
// Back to the four tiles. Where a tile led here that is one step back, so Back never bounces between the two pages.
function leaveQuadrant(){
  if (history.state?.fromTiles) return history.back();
  history.replaceState(null, "", Routes.pathFor(S.persona, "matrix"));
  showRoute({persona:S.persona, view:"matrix"});
  render();
}
function makeCurrentMatrix(id){
  const {persona} = board(id);
  S.activeByPersona[persona] = id;
  switchPersona(persona);
  S.active = id;
}
// The one way on after the matrix on show has changed: another matrix starts from its tiles, at an address that says so.
const showActiveMatrix = () => (S.quad ? leaveQuadrant() : render());
function openMatrix(id){
  S.active = id;
  showActiveMatrix();
}
window.addEventListener("popstate", () => { applyRoute(); if (S.boards.length) render(); });
// On Today the switch filters the page (All, Work or Personal); elsewhere it opens the other persona's page.
function choosePersona(persona){
  if (S.view !== "today") return navigate(persona, S.view);
  S.todayPersona = persona;
  if (persona) switchPersona(persona);
  S.boards.length ? render() : renderHeader();
}
const VIEW_TABS = {today:"#vToday", matrix:"#vMatrix", goals:"#vGoals", list:"#vList"};
function renderPersonaSwitch(){
  const onToday = S.view === "today";
  const selected = onToday ? S.todayPersona : S.persona;
  document.title = `Quadrant · ${onToday ? "Today" : PERSONA_LABELS[S.persona]}`;
  document.querySelectorAll(".persona-seg [data-persona]").forEach(b => {
    b.setAttribute("aria-pressed", String(b.dataset.persona === selected));
    if (!b.dataset.persona) b.hidden = !onToday;
  });
}
function renderViewTabs(){
  for (const [view, tab] of Object.entries(VIEW_TABS)){
    view === S.view ? $(tab).setAttribute("aria-current", "page") : $(tab).removeAttribute("aria-current");
  }
  $(".subbar").hidden = S.view === "today";
}
function renderHeader(){ renderPersonaSwitch(); renderViewTabs(); }
const otherPersonaId = id => QuadrantSync.PERSONA_IDS.find(p => p !== id);
// A quiet pointer to the other persona: how much is waiting there, with a click to go.
function renderOtherPersona(){
  const other = otherPersonaId(S.persona);
  const ids = personaBoardIds(other);
  const open = S.tasks.filter(t => ids.has(t.boardId) && !t.done);
  const due = open.filter(t => t.date && t.date <= today()).length;
  const button = $("#otherPersona");
  button.dataset.persona = other;
  button.textContent = `${PERSONA_LABELS[other]}: ${open.length} open${due ? ` · ${due} due` : ""}`;
}
$("#doneLog").onclick = () => openDoneLog();
document.querySelectorAll(".persona-seg [data-persona]").forEach(b => b.addEventListener("click", () => choosePersona(b.dataset.persona)));
$("#otherPersona").onclick = e => choosePersona(e.currentTarget.dataset.persona);
async function addMatrix(){
  const name = await askText("New matrix", "", "Name (e.g. Side project, Home, Team)");
  if (!name) return;
  const b = {id:uid(), name, persona:S.persona};
  S.boards.push(b);
  if (S.view==="list") S.listBoard = b.id;
  openMatrix(b.id);
}

/* ---------- Rendering ---------- */
// A tag that is only a picture still needs its words, for a screen reader and on hover.
const iconTagHTML = (label, content) => `<span class="tag" role="img" aria-label="${esc(label)}" title="${esc(label)}">${content}</span>`;
// The words are hidden where a row has no room for them, and stay the tag's accessible name.
const goalTagHTML = goal => `<span class="tag goaltag" title="${esc(goal.title)}">${icon("target")} <span class="goalname">${esc(goal.title)}</span></span>`;
function repeatTagHTML(t){
  const label = [REPEAT_LABELS[t.repeat], t.streak ? `${t.streak} in a row` : "", plural(t.doneCount, "session")].filter(Boolean).join(", ");
  const content = t.streak ? `${icon("repeat")} ${icon("flame")} ${t.streak}` : `${icon("repeat")} ${REPEAT_LABELS[t.repeat]}`;
  return iconTagHTML(label, content);
}
// showDay false leaves the date out where a heading already says it, keeping the time.
function metaTags(t, showBoard, {showGoal = true, showDay = true} = {}){
  const out = [];
  if (showBoard){ const b = board(t.boardId); if (b) out.push(`<span class="tag">${esc(b.name)}</span>`); }
  const goal = showGoal && S.goals.find(g => g.id === t.goalId);
  if (goal) out.push(goalTagHTML(goal));
  if (t.repeat) out.push(repeatTagHTML(t));
  if (t.date){
    const day = t.date===today() ? "Today" : monthDay(t.date);
    const when = [showDay ? day : "", esc(t.time)].filter(Boolean).join(", ");
    if (when) out.push(`<span class="tag ${isLate(t)?"late":""}">${when}</span>`);
  }
  if (hasReminder(t)) out.push(iconTagHTML(reminderSummary(t), icon("bell")));
  if (t.notes) out.push(iconTagHTML("Has notes", icon("note")));
  return out.join("");
}
function sortTasks(arr){
  return arr.slice().sort((a,b)=> (a.done-b.done) || ((a.date||"9999")+(a.time||"99")).localeCompare((b.date||"9999")+(b.time||"99")) || a.created-b.created);
}
function renderBoards(){
  if (S.view === "goals"){ $("#boards").innerHTML = goalTabsHTML(); return; }
  const counts = id => S.tasks.filter(t=>t.boardId===id && !t.done).length;
  const boards = personaBoards();
  let h = "";
  const filters = S.view !== "matrix";
  if (filters) h += `<button class="board ${S.listBoard==="all"?"on":""}" data-board="all">All matrices <span class="n">${personaTasks().filter(t=>!t.done).length}</span></button>`;
  boards.forEach(b=>{
    const on = filters ? S.listBoard===b.id : S.active===b.id;
    h += `<button class="board ${on?"on":""}" data-board="${esc(b.id)}">${esc(b.name)} <span class="n">${counts(b.id)}</span></button>`;
  });
  h += `<button class="board add" id="addBoard">+ New matrix</button>`;
  $("#boards").innerHTML = h;
}
// The stylesheet's phone breakpoint: there the matrix is four tiles that open one quadrant at a time.
const phoneScreen = matchMedia("(max-width:760px)");
// Tiles hold more on a tall window, and a line per title on a low one.
const tallScreen = matchMedia("(min-height:780px)");
const lowScreen = matchMedia("(max-height:719px)");
[phoneScreen, tallScreen, lowScreen].forEach(screen => screen.addEventListener("change", () => { if (S.boards.length) render(); }));
const TILE_TITLES = 4, TALL_TILE_TITLES = 6;
const isOneQuadrantPage = () => phoneScreen.matches && Boolean(S.quad);
const activeMatrixTasks = () => S.tasks.filter(t=>t.boardId===S.active && isInMatrix(t));
// Saved order (see moveWithinQuadrant); undo-window tasks last.
const quadrantTasks = (tasks, q) => tasks.filter(t=>t.q===q).sort((a,b)=>a.done-b.done);
const flyingTasks = () => activeMatrixTasks().filter(TodayRules.isStarted);

// One closed line for the tasks in progress or blocked, so they're seen without hunting through the quadrants.
function renderInflightButton(){
  const button = $("#inflightBtn");
  const flying = S.view === "matrix" && !isOneQuadrantPage() ? flyingTasks() : [];
  button.hidden = !flying.length;
  button.setAttribute("aria-expanded", String(S.inflightOpen));
  // the chips it controls exist only while it is open
  S.inflightOpen && flying.length ? button.setAttribute("aria-controls", "flights") : button.removeAttribute("aria-controls");
  const counts = [["doing", "in progress"], ["blocked", "blocked"]]
    .map(([status, label]) => [flying.filter(t => t.status === status).length, label]);
  button.textContent = counts.filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(" · ");
}
function toggleInflight(){
  S.inflightOpen = !S.inflightOpen;
  render();
}
function inflightHTML(){
  const flying = S.inflightOpen ? flyingTasks() : [];
  return flying.length ? `<div class="flights" id="flights">${sortTasks(flying).map(flightChipHTML).join("")}</div>` : "";
}
function flightChipHTML(t){
  const reason = t.blockedReason ? `<small class="freason">${esc(t.blockedReason)}</small>` : "";
  return `<button class="flight" data-id="${esc(t.id)}" data-act="edit" style="${quadrantStyle(t.q)}"><span class="qnum">${t.q}</span>
    <span class="status s-${t.status}">${statusFaceHTML(t)}</span><span class="ftext"><span class="ftitle">${esc(t.title)}</span>${reason}</span></button>`;
}
function tileTitleHTML(t){
  const status = TodayRules.isStarted(t) ? `<span class="status s-${t.status}" role="img" aria-label="${QuadrantSync.STATUS_LABELS[t.status]}">${statusFaceHTML(t)}</span>` : "";
  const late = isLate(t) ? `<span class="tlate">${monthDay(t.date)}</span>` : "";
  return `<span class="ttitle">${status}${late}${esc(t.title)}</span>`;
}
// A quadrant in brief; inTodayCount stands for open tasks that are listed elsewhere on the page.
function tileHTML(q, tasks, {inTodayCount = 0, limit = TILE_TITLES, action = "Open list"} = {}){
  const open = tasks.filter(t => !t.done);
  const {shown, moreCount} = TodayRules.tileTitles(open, limit);
  const isOneLine = lowScreen.matches || shown.length > TILE_TITLES;
  const count = open.length + inTodayCount;
  const rest = [moreCount ? `+${moreCount} more` : "", inTodayCount ? `+${inTodayCount} in Today` : ""].filter(Boolean).join(" · ");
  const blockedCount = open.filter(t => t.status === "blocked").length;
  const details = [`${count} open`, inTodayCount ? `${inTodayCount} in Today` : "", blockedCount ? `${blockedCount} blocked` : ""].filter(Boolean).join(", ");
  return `<button type="button" class="tile ${isOneLine ? "oneline" : ""}" data-tile="${q}" style="${quadrantStyle(q)}" aria-label="${Q[q].name}, ${details}. ${action}">
    <span class="tilehead"><span class="qbadge">${q}</span><span class="qtitle">${Q[q].name}</span><span class="tilecount">${count}</span></span>
    ${shown.map(tileTitleHTML).join("")}${rest ? `<span class="tilerest">${rest}</span>` : ""}
  </button>`;
}
function quadrantHTML(q, tasks){
  const list = quadrantTasks(tasks, q);
  const open = list.filter(t=>!t.done).length;
  const key = esc(`${S.active}/${q}`);  // lets a re-render keep this list's scroll position and typed text
  return `<section class="quad" data-q="${q}" style="${quadrantStyle(q)}">
    <div class="qhead"><div class="qbadge">${q}</div><div class="qname"><div class="qtitle">${Q[q].name}</div><div class="qsub">${Q[q].sub}</div></div><span class="qcount">${open}</span></div>
    <div class="qlist" data-keep="${key}">${list.length? list.map(t=>cardHTML(t)).join("") : `<div class="empty">Drop or add tasks here</div>`}</div>
    <form class="qadd" data-q="${q}" data-keep="${key}"><input placeholder="+ Add a task" enterkeyhint="done" aria-label="Quick add"></form>
  </section>`;
}
function tilesHTML(tasks){
  const limit = tallScreen.matches ? TALL_TILE_TITLES : TILE_TITLES;
  return `<div class="tiles">${[1,2,3,4].map(q => tileHTML(q, quadrantTasks(tasks, q), {limit})).join("")}</div>`;
}
const oneQuadrantHTML = tasks => `<button class="backlink" data-all-quadrants>← All quadrants</button>
  <div class="matrix solo">${quadrantHTML(S.quad, tasks)}</div>`;
const fullMatrixHTML = tasks => `<div class="axis"><i></i><span>Urgent</span><span>Not urgent</span></div>
  <div class="matrix-wrap"><div class="vaxis"><span>Important</span><span>Not important</span></div>
    <div class="matrix">${[1,2,3,4].map(q => quadrantHTML(q, tasks)).join("")}</div></div>`;
function matrixBodyHTML(tasks){
  if (isOneQuadrantPage()) return oneQuadrantHTML(tasks);
  return inflightHTML() + (phoneScreen.matches ? tilesHTML(tasks) : fullMatrixHTML(tasks));
}
function renderMatrix(){
  if (!S.active){
    $("#main").innerHTML = `<div class="gempty"><p>No ${PERSONA_LABELS[S.persona]} matrices yet.</p><div class="btns"><button class="btn primary" id="emptyAdd">+ New matrix</button></div></div>`;
    return;
  }
  $("#main").innerHTML = `<div class="fill">${matrixBodyHTML(activeMatrixTasks())}</div>`;
}
// What a re-render would lose in the quadrants: how far each list is scrolled, and what is typed in each add box.
function keptQuadrantState(){
  return [...document.querySelectorAll("#main [data-keep]")].map(el => {
    const input = el.querySelector(".qadd > input, .dictate > input");
    if (!input) return {selector:".qlist", key:el.dataset.keep, scrollTop:el.scrollTop};
    const selection = input === document.activeElement ? [input.selectionStart, input.selectionEnd] : null;
    return {selector:".qadd", key:el.dataset.keep, value:input.value, selection};
  });
}
function restoreQuadrantState(kept){
  for (const {selector, key, scrollTop, value, selection} of kept){
    const el = document.querySelector(`#main ${selector}[data-keep="${CSS.escape(key)}"]`); if (!el) continue;
    if (selector === ".qlist"){ el.scrollTop = scrollTop; continue; }
    const input = el.querySelector("input");
    input.value = value;
    if (selection){ input.focus(); input.setSelectionRange(...selection); }
  }
}
// Keeps focus with the tiles: from a tile to the way back, and from there to the tile it came from.
function focusedTileQuadrant(){
  const el = document.activeElement?.closest("#main [data-tile], #main [data-all-quadrants]");
  return el ? el.dataset.tile ?? $("#main .quad").dataset.q : null;
}
function restoreTileFocus(q){
  if (q) ($("#main [data-all-quadrants]") ?? $(`#main [data-tile="${q}"]`))?.focus();
}
const GCAL_LABEL = "Add to Google Calendar";
const gcalLinkHTML = (t, extraClass = "") => `<a class="mini ${extraClass}" href="${esc(gcalUrl(t))}" target="_blank" rel="noopener" title="${GCAL_LABEL}" aria-label="${GCAL_LABEL}">${icon("calendar")}</a>`;
// The title is a button, so that a task opens from the keyboard; the rest of the block opens it by mouse or touch.
const taskTitleHTML = (t, details = "") => `<div class="cbody" data-act="edit"><button type="button" class="ct" data-act="edit">${esc(t.title)}</button>${details}</div>`;
function cardHTML(t){
  return `<div class="card ${t.done?"done":""}" draggable="true" data-id="${esc(t.id)}">
    ${checkHTML(t)}
    ${taskTitleHTML(t, `${blockedLineHTML(t)}<div class="cmeta">${metaTags(t,false)}</div>`)}
    <div class="cact">
      ${gcalLinkHTML(t, "hide-m")}
      <button class="mini" data-act="menu" title="More" aria-label="More">⋮</button>
    </div></div>`;
}
// How the open tasks split across the quadrants: one bar, each segment as wide as its share.
function spreadHTML(open){
  const counts = [1,2,3,4].map(n => ({n, count: open.filter(t=>t.q===n).length}));
  const bar = open.length
    ? counts.filter(c=>c.count).map(c=>`<button data-jump="${c.n}" style="${quadrantStyle(c.n)};flex:${c.count}" aria-label="${Q[c.n].name}: ${c.count} open"></button>`).join("")
    : "";
  const legend = counts.map(c=>`<button data-jump="${c.n}" style="${quadrantStyle(c.n)}"><i></i>${Q[c.n].name} <b>${c.count}</b></button>`).join("");
  return `<div class="spread"><div class="bar" role="img" aria-label="Open tasks by quadrant">${bar}</div><div class="legend">${legend}</div></div>`;
}
function renderList(){
  const q = (S.search||"").toLowerCase();
  let tasks = personaTasks().filter(t => S.listBoard==="all" || t.boardId===S.listBoard);
  const statsBase = tasks;
  if (S.listStatus==="open") tasks = tasks.filter(t=>!t.done);
  if (S.listStatus==="done") tasks = tasks.filter(t=>t.done);
  if (q) tasks = tasks.filter(t => (t.title+" "+t.notes).toLowerCase().includes(q));
  const showBoard = S.listBoard==="all";
  let h = spreadHTML(statsBase.filter(t=>!t.done)) + `
  <div class="toolbar">
    <input id="search" type="search" placeholder="Search tasks…" value="${esc(S.search||"")}">
    <select id="status"><option value="open">Open</option><option value="done">Completed</option><option value="all">All</option></select>
    <select id="sort"><option value="due">By quadrant, then due date</option><option value="flat">One list, by due date</option></select>
    <button class="btn" id="exportIcs" title="Download visible tasks as .ics">Export .ics</button>
  </div>`;
  const dot = (t, n) => `<button class="dot" style="${quadrantStyle(n)}" data-move="${n}" aria-pressed="${t.q===n}" title="Move to Q${n} · ${Q[n].name}" aria-label="Move to Q${n} · ${Q[n].name}">${n}</button>`;
  const row = t => `<div class="row ${t.done?"done":""}" data-id="${esc(t.id)}" style="${quadrantStyle(t.q)}">
      ${checkHTML(t)}
      ${taskTitleHTML(t, blockedLineHTML(t))}
      <div class="rowside"><div class="cmeta">${metaTags(t,showBoard)}</div>
        <div class="rowtools"><div class="dots">${[1,2,3,4].map(n => dot(t, n)).join("")}</div>${gcalLinkHTML(t)}</div></div></div>`;
  if (!tasks.length) h += `<div class="rows"><div class="empty">No tasks match.</div></div>`;
  else if (S.listSort==="flat") h += `<div class="rows">${sortTasks(tasks).map(row).join("")}</div>`;
  else [1,2,3,4].forEach(n=>{
    const g = sortTasks(tasks.filter(t=>t.q===n)); if (!g.length) return;
    h += `<div class="group" id="g${n}" style="${quadrantStyle(n)}"><div class="ghead"><div class="qbadge">${n}</div><h3>${Q[n].name}</h3><span class="gsub">${Q[n].sub}</span><span class="qcount">${g.length}</span></div><div class="rows">${g.map(row).join("")}</div></div>`;
  });
  $("#main").innerHTML = h;
  $("#status").value = S.listStatus; $("#sort").value = S.listSort;
}
// The focused control of the part render() replaces.
const pageFocusRef = () => (document.activeElement?.closest("#main, #boards") ? focusRefOf(document.activeElement) : "");
function render(){
  const addBoxSelection = todayAddSelection();
  const quadrantState = keptQuadrantState();
  const tileFocus = focusedTileQuadrant();
  const focusRef = pageFocusRef();
  renderedDate = today();
  resolveActive();
  if (S.listBoard!=="all" && !personaBoardIds().has(S.listBoard)) S.listBoard = "all";
  renderHeader(); renderOtherPersona(); renderDoneButton(); renderInflightButton();
  renderBoards();
  const views = {today: renderToday, matrix: renderMatrix, list: renderList, goals: renderGoals};
  (views[S.view] ?? renderMatrix)();
  attachQuickAddMics();
  // after the mic, which moves a box and so drops its focus
  restoreTodayAddSelection(addBoxSelection);
  restoreQuadrantState(quadrantState);
  focusByRef(focusRef);
  restoreTileFocus(tileFocus);
  save();
}

// A listening session that outlives its re-render is harmless: its result is dropped once the box is gone.
function quickAddMicLabel(form){
  if (form.matches(".qadd")) return `Dictate a task for ${Q[form.dataset.q].name}`;
  return form.querySelector("input").getAttribute("aria-label").replace(/^Add (a task|daily practice)/, (_, what)=>`Dictate ${what}`).replace(/ to /, " for ");
}
function attachQuickAddMics(){
  document.querySelectorAll("#main .qadd, #main .stageadd, #main .todayadd").forEach(form=>
    Dictation.attachMic(form.querySelector("input"), {label:quickAddMicLabel(form), submitOnText:true, onError:toast}));
}

/* ---------- Task editor ---------- */
// A task can be saved out of sight: in the persona Today's filter hides, or outside the one quadrant a phone shows.
function savedMessage(t, {isNew}){
  const b = board(t.boardId);
  const isHiddenOnToday = S.view === "today" && S.todayPersona && b?.persona !== S.todayPersona;
  const isAnotherMatrix = isOneQuadrantPage() && t.boardId !== S.active;
  if (b && (isHiddenOnToday || isAnotherMatrix)) return `${isNew ? "Added to" : "Saved in"} ${b.name}`;
  return isNew ? "Task added" : "Saved";
}
const selectOptionsHTML = (labels, selected) => Object.entries(labels)
  .map(([value,label])=>`<option value="${value}" ${selected===value?"selected":""}>${label}</option>`).join("");
function quadrantPickHTML(q){
  const buttons = [1,2,3,4].map(n=>`<button type="button" data-q="${n}" class="${q===n?"on":""}" style="${quadrantStyle(n)}">${Q[n].name}<small>${Q[n].sub}</small></button>`).join("");
  return `<div class="field"><label>Quadrant</label><div class="qpick">${buttons}</div></div>`;
}
// What nearly every task needs, so it is always on show.
function mainFieldsHTML(t){
  return `<div class="field"><label for="fTitle">Task</label><input id="fTitle" value="${esc(t.title)}" placeholder="What needs doing?" autocomplete="off"></div>
    ${quadrantPickHTML(t.q)}
    <div class="grid2">
      <div class="field"><label for="fDate">Date</label><input id="fDate" type="date" value="${esc(t.date)}"></div>
      <div class="field"><label for="fTime">Time</label><input id="fTime" type="time" value="${esc(t.time)}"></div>
    </div>`;
}
function reminderFieldHTML(){
  return `<div class="field remind" id="fRemind"><label>Remind me</label>
      <div class="chips">${REMIND_CHANNELS.map(c=>`<button type="button" class="chip" data-ch="${c}">${icon(CHANNEL_ICONS[c])} ${CHANNEL_LABELS[c]}</button>`).join("")}</div>
      <div class="remindwhen">
        <select id="fWhen" aria-label="When to remind">${selectOptionsHTML(REMIND_BEFORE_LABELS)}<option value="${REMIND_AT_OPTION}">At a specific time…</option></select>
        <input id="fRemindAt" type="datetime-local" aria-label="Reminder time">
      </div>
      <div id="fRemindHint" aria-live="polite"></div>
    </div>`;
}
function progressFieldsHTML(t){
  return `<div id="fProgressBox">
      <div class="field"><label for="fProgress">Progress</label><select id="fProgress"><option value="">Not tracked</option>${selectOptionsHTML(QuadrantSync.STATUS_LABELS, t.status)}</select></div>
      <div class="field" id="fReasonField"><label for="fReason">Blocked because</label><input id="fReason" maxlength="200" value="${esc(t.blockedReason)}" placeholder="What is it waiting on?" autocomplete="off"></div>
    </div>`;
}
function moreFieldsHTML(t, {allPersonas}){
  const repeatLabels = Object.fromEntries(Object.entries(REPEAT_LABELS).map(([value,label])=>[value, `${label} (practice)`]));
  return `<details id="fMore" class="more">
    <summary><span>More options</span><span id="fMoreSummary" class="moresum"></span></summary>
    <div class="field"><label for="fBoard">Matrix</label><select id="fBoard">${boardOptionsHTML(t.boardId, {allPersonas})}</select></div>
    <div class="grid2">
      <div class="field"><label for="fGoal">Goal</label><select id="fGoal">${goalOptionsHTML(t.goalId, {allPersonas})}</select></div>
      <div class="field"><label for="fStage">Stage</label><select id="fStage"></select></div>
    </div>
    <div class="grid2">
      <div class="field"><label for="fDur">Minutes</label><input id="fDur" type="number" min="1" value="${t.dur||30}"></div>
      <div class="field"><label for="fRepeat">Repeat</label><select id="fRepeat"><option value="">Doesn't repeat</option>${selectOptionsHTML(repeatLabels, t.repeat)}</select></div>
    </div>
    ${reminderFieldHTML()}
    ${progressFieldsHTML(t)}
    <div class="field"><label for="fNotes">Notes</label><textarea id="fNotes" placeholder="Details, links…">${esc(t.notes)}</textarea></div>
    <div class="btns">
      <a class="btn gcal" id="fGcal" href="#" target="_blank" rel="noopener">${icon("calendar")} Google Calendar</a>
      <button class="btn" id="fIcs" title="Apple / Outlook">${icon("download")} .ics</button>
    </div>
  </details>`;
}
function editorFootHTML(isNew){
  return `<div class="btns editorfoot">
      ${isNew?"":`<button class="btn danger" id="fDel">Delete</button>`}
      <button class="btn" id="fCancel">Cancel</button>
      <button class="btn primary" id="fSave">${isNew?"Add task":"Save"}</button>
    </div>`;
}

// The date and time as typed, which the task only takes on when it is saved.
const withTypedWhen = t => ({...t, date:$("#fDate").value, time:$("#fTime").value});
function refreshReminderFields(t){
  const typed = withTypedWhen(t);
  $("#sheet").querySelectorAll(".chip").forEach(b=>b.classList.toggle("on", t.remindBy.includes(b.dataset.ch)));
  const when = $("#fWhen"), at = $("#fRemindAt");
  [...when.options].forEach(o=>{ if (o.value!==REMIND_AT_OPTION) o.disabled = !typed.date; });
  when.value = t.remindAt ? REMIND_AT_OPTION : String(t.remindBefore);
  at.hidden = !t.remindAt; at.value = t.remindAt;
  $("#fRemind").style.cssText = quadrantStyle(t.q);
  $("#fRemindHint").innerHTML = `<p class="rsum">${esc(reminderSummary(typed))}</p>`
    + `<ul class="rwarn">${reminderWarnings(typed).map(w=>`<li>${esc(w)}</li>`).join("")}</ul>`;
}
function bindReminderFields(t){
  const refresh = () => refreshReminderFields(t);
  $("#sheet").querySelectorAll(".chip").forEach(b=>b.onclick=()=>{
    const ch = b.dataset.ch, on = t.remindBy.includes(ch);
    t.remindBy = REMIND_CHANNELS.filter(c => c===ch ? !on : t.remindBy.includes(c));
    refresh();
  });
  $("#fWhen").onchange = e => {
    if (e.target.value===REMIND_AT_OPTION) t.remindAt = suggestedRemindAt(withTypedWhen(t));
    else { t.remindBefore = +e.target.value; t.remindAt = ""; }
    refresh();
  };
  $("#fRemindAt").onchange = e => { t.remindAt = e.target.value; refresh(); };
  ["#fDate","#fTime"].forEach(id => $(id).addEventListener("input", refresh));
  refresh();
}
// The quadrant decides the reminder's defaults and colour, so picking one redraws the reminder too.
function bindQuadrantPick(t){
  const buttons = $("#sheet").querySelectorAll(".qpick button");
  buttons.forEach(b=>b.onclick=()=>{
    moveTask(t, +b.dataset.q);
    buttons.forEach(x=>x.classList.toggle("on",x===b));
    refreshReminderFields(t);
  });
}
function fillStages(t){
  const goal = S.goals.find(g => g.id === t.goalId), sel = $("#fStage");
  sel.innerHTML = `<option value="">No stage</option>` + (goal ? goal.stages.map(s=>`<option value="${esc(s.id)}">${esc(s.title)}</option>`).join("") : "");
  sel.value = goal && goal.stages.some(s => s.id === t.stageId) ? t.stageId : "";
  sel.disabled = !goal;
}
// Choosing a goal moves the task into the goal's matrix; choosing another matrix drops a goal from the old one.
function bindGoalFields(t){
  $("#fGoal").onchange = e => {
    t.goalId = e.target.value; t.stageId = "";
    const goal = S.goals.find(g => g.id === t.goalId);
    if (goal) $("#fBoard").value = goal.boardId;
    fillStages(t);
  };
  $("#fBoard").onchange = e => {
    const goal = S.goals.find(g => g.id === t.goalId);
    if (goal && goal.boardId !== e.target.value){ t.goalId = ""; t.stageId = ""; $("#fGoal").value = ""; fillStages(t); }
  };
  $("#fStage").onchange = e => { t.stageId = e.target.value; };
  fillStages(t);
}
// A repeating task is practice, not progress, so repeat hides the Progress fields.
function bindRepeatAndProgress(t){
  const refreshProgress = () => {
    $("#fProgressBox").hidden = Boolean(t.repeat);
    $("#fReasonField").hidden = $("#fProgress").value !== "blocked";
  };
  $("#fProgress").onchange = refreshProgress;
  $("#fRepeat").onchange = e => {
    t.repeat = e.target.value;
    if (t.repeat) $("#fProgress").value = "";
    refreshProgress();
    if (t.repeat && !$("#fDate").value){ $("#fDate").value = today(); refreshReminderFields(t); }
  };
  refreshProgress();
}
function refreshMoreSummary(t){
  $("#fMoreSummary").textContent = TaskForm.moreSummary({
    matrixName: $("#fBoard").selectedOptions[0]?.textContent,
    goalTitle: S.goals.find(g => g.id === t.goalId)?.title,
    repeatLabel: REPEAT_LABELS[t.repeat],
    hasReminder: hasReminder(withTypedWhen(t)),
    statusLabel: QuadrantSync.STATUS_LABELS[$("#fProgress").value],
    hasNotes: Boolean($("#fNotes").value.trim()),
  });
}
// Listens around the fields, so it runs after each field's own handler has updated the task.
function bindMoreSummary(t){
  const refresh = () => refreshMoreSummary(t);
  ["input","change","click"].forEach(type => $("#fFields").addEventListener(type, refresh));
  refresh();
}

function readEditor(t){
  Object.assign(t, withTypedWhen(t));
  t.title=$("#fTitle").value.trim(); t.boardId=$("#fBoard").value;
  t.dur=Math.round(+$("#fDur").value)||30; t.notes=$("#fNotes").value.trim();
  if (t.repeat && !t.date) t.date = today();  // a repeating task always has a next session
  Object.assign(t, QuadrantSync.setStatus(t, t.repeat ? "" : $("#fProgress").value, $("#fReason").value, Date.now()));
  return t;
}
// Shows the field that stops a save, opening More options when it is in there.
function pointAtField(selector, message){
  const field = $(selector), more = field.closest("details");
  if (more) more.open = true;
  field.focus();
  toast(message);
}
// Stores what the form says. False leaves the form open on the field to fix.
function commitEditor(t, {onCommit}){
  const minutesProblem = TaskForm.minutesProblem($("#fDur").value);
  const saved = readEditor(t);
  if (!saved.title){ pointAtField("#fTitle", "Give the task a name"); return false; }
  if (minutesProblem){ pointAtField("#fDur", minutesProblem); return false; }
  const i = S.tasks.findIndex(x=>x.id===saved.id); i>=0 ? S.tasks[i]=saved : S.tasks.push(saved);
  // One quadrant open on a phone stays put; the toast says where the task went.
  if (S.view==="matrix" && !isOneQuadrantPage()) S.active = saved.boardId;
  onCommit?.();
  return true;
}
function bindEditorActions(t, {isNew, onCommit}){
  const commit = () => commitEditor(t, {onCommit});
  $("#fCancel").onclick = closeSheet;
  $("#fSave").onclick = () => { if (commit()){ closeSheet(); render(); toast(savedMessage(t, {isNew})); } };
  $("#fGcal").onclick = e => { if (!commit()){ e.preventDefault(); return; } e.currentTarget.href = gcalUrl(t); render(); toast("Opening Google Calendar…"); };
  $("#fIcs").onclick = () => { if (commit()){ render(); downloadICS([t]); } };
  if (!isNew) $("#fDel").onclick = () => removeTask(t.id, true);
  pressOnEnter($("#fTitle"), $("#fSave"));
}
// presets fill a new task, e.g. its goal and stage when it's added from a goal. onCommit runs once the task is stored.
// Opened on Today, the Matrix and Goal lists cover both personas.
function openEditor(t, presets = {}, {onCommit} = {}){
  const allPersonas = S.view === "today";
  const isNew = !t;
  t = t ? {...t} : newTask({boardId: S.view!=="matrix" && S.listBoard!=="all" ? S.listBoard : S.active, q:openEditor.q||1, title:"", ...presets});
  openEditor.q = null;
  const sheet = $("#sheet");
  sheet.innerHTML = `<h2>${isNew?"New task":"Edit task"}</h2>
    <div id="fFields">${mainFieldsHTML(t)}${moreFieldsHTML(t, {allPersonas})}</div>
    ${editorFootHTML(isNew)}`;
  Dictation.attachMic($("#fTitle"), {label:"Dictate task", onError:toast});
  Dictation.attachMic($("#fNotes"), {label:"Dictate notes", onError:toast});
  bindQuadrantPick(t);
  bindReminderFields(t);
  bindGoalFields(t);
  bindRepeatAndProgress(t);
  bindMoreSummary(t);
  bindEditorActions(t, {isNew, onCommit});
  openSheet();
  sheet.scrollTop = 0;  // the sheet keeps its scroll position from the last time it was used
  if (isNew) setTimeout(()=>$("#fTitle").focus(), 50);
}
function removeTask(id, fromSheet){
  const t = task(id); if (!t) return;
  const idx = S.tasks.indexOf(t); S.tasks.splice(idx,1);
  if (fromSheet) closeSheet(); render();
  showUndo(`Deleted "${t.title.slice(0,24)}"`, ()=>{ S.tasks.splice(idx,0,t); render(); });
}
function showUndo(msg, undo){
  const tt=$("#toast"); tt.innerHTML = esc(msg)+` · <u id="undo">Undo</u>`; tt.classList.add("show");
  $("#undo").onclick = ()=>{ undo(); tt.classList.remove("show"); };
  clearTimeout(toast._t); toast._t=setTimeout(()=>tt.classList.remove("show"),UNDO_WINDOW_MS);
}
// Resolves to the trimmed text, or null on cancel (and on empty text unless allowEmpty).
function askText(title, value, label, allowEmpty = false){
  return new Promise(res=>{
    $("#sheet").innerHTML = `<h2>${esc(title)}</h2><div class="field"><label>${esc(label||"Name")}</label><input id="aIn" value="${esc(value||"")}" autocomplete="off"></div><div class="btns"><button class="btn" id="aNo">Cancel</button><button class="btn primary" id="aOk">OK</button></div>`;
    const done = v => { closeSheet(); res(v); };
    $("#aOk").onclick = () => done($("#aIn").value.trim() || (allowEmpty ? "" : null));
    $("#aNo").onclick = () => done(null);
    pressOnEnter($("#aIn"), $("#aOk"));
    openSheet(); setTimeout(()=>{ const i=$("#aIn"); i.focus(); i.select(); }, 50);
  });
}
function askConfirm(title, msg, okLabel){
  return new Promise(res=>{
    $("#sheet").innerHTML = `<h2>${esc(title)}</h2><p style="color:var(--muted);margin:0">${esc(msg)}</p><div class="btns"><button class="btn" id="aNo">Cancel</button><button class="btn primary" id="aOk" style="background:var(--q1);border-color:var(--q1)">${esc(okLabel||"Delete")}</button></div>`;
    $("#aOk").onclick = () => { closeSheet(); res(true); };
    $("#aNo").onclick = () => { closeSheet(); res(false); };
    openSheet();
  });
}
// The attributes that tell one control from its neighbours.
const FOCUS_ATTRIBUTES = ["data-id","data-act","data-tile","data-move","data-board","data-goal-tab","data-goal-new","data-goal-open","data-goal-back","data-goal-menu","data-stage-menu","data-stage-add","data-add-details","data-show-all","data-do-today","data-all-quadrants"];
// A selector that finds a control again after a re-render has replaced it; "" for one that can't be told apart.
function focusRefOf(el){
  if (!el || el === document.body) return "";
  if (el.id) return `#${CSS.escape(el.id)}`;
  const own = FOCUS_ATTRIBUTES.filter(a => el.hasAttribute(a)).map(a => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join("");
  if (!own) return "";
  const owner = el.parentElement.closest("[data-id]");
  return `${owner ? `[data-id="${CSS.escape(owner.dataset.id)}"] ` : ""}${el.tagName.toLowerCase()}${own}`;
}
function focusByRef(ref){
  if (ref) document.querySelector(ref)?.focus({preventScroll:true});
}
const isSheetOpen = () => $("#scrim").classList.contains("open");
let sheetOpener = "";  // what to give the focus back to
// Enter in a text box presses its button. The key is used up here: closing the sheet moves the focus, and the same
// Enter would otherwise press whatever got it.
function pressOnEnter(input, button){
  input.onkeydown = e => { if (e.key==="Enter"){ e.preventDefault(); button.click(); } };
}
function nameSheetFromHeading(sheet){
  sheet.querySelector("h2").id = "sheetTitle";
  sheet.setAttribute("aria-labelledby", "sheetTitle");
}
// Every sheet gets a close button and its heading as its name, whichever function filled it. The page behind it is out of reach while it is open.
function openSheet(){
  Dictation.stopAll();
  const sheet = $("#sheet");
  if (!isSheetOpen()) sheetOpener = focusRefOf(document.activeElement);
  if (!sheet.querySelector(".sheet-close")) sheet.insertAdjacentHTML("afterbegin", `<button type="button" class="sheet-close" aria-label="Close">✕</button>`);
  sheet.querySelector(".sheet-close").onclick = closeSheet;
  nameSheetFromHeading(sheet);
  $("#scrim").classList.add("open");
  $(".app").inert = true;
  sheet.focus({preventScroll:true});
}
function closeSheet(){
  Dictation.stopAll();
  if (!isSheetOpen()) return;
  $("#scrim").classList.remove("open", "side");
  $(".app").inert = false;
  focusByRef(sheetOpener);
}
// iOS shows the keyboard over the layout viewport; sizing the scrim to the visual one keeps the sheet and its close button on screen.
function syncVisualViewport(){
  const vv = window.visualViewport, root = document.documentElement.style;
  root.setProperty("--vv-top", `${vv ? vv.offsetTop : 0}px`);
  root.setProperty("--vv-height", vv ? `${vv.height}px` : `${window.innerHeight}px`);
}
const visualViewportEvents = window.visualViewport || window;
visualViewportEvents.addEventListener("resize", syncVisualViewport);
if (window.visualViewport) window.visualViewport.addEventListener("scroll", syncVisualViewport);
syncVisualViewport();
$("#scrim").addEventListener("mousedown", e=>{ if (e.target.id==="scrim") closeSheet(); });
document.addEventListener("keydown", e=>{ if (e.key==="Escape"){ closeSheet(); closeMenu(); } });

/* ---------- Menus ---------- */
function menuRowButtonHTML({text, name, pressed, disabled, style, fn}, actionAttr){
  const state = [pressed === undefined ? "" : `aria-pressed="${pressed}"`, disabled ? "disabled" : "", style ? `style="${style}"` : ""];
  return `<button type="button" ${actionAttr(fn)} aria-label="${name}" title="${name}" ${state.join(" ")}>${text}</button>`;
}
function menuRowHTML({label, buttons}, actionAttr){
  const buttonsHTML = buttons.map(button => menuRowButtonHTML(button, actionAttr)).join("");
  return `<div class="mrow" role="group" aria-label="${label}"><span aria-hidden="true">${label}</span><div>${buttonsHTML}</div></div>`;
}
// An item is "-" for a divider, a labelled row of buttons, or a single text button.
function menuItemHTML(item, actionAttr){
  if (item === "-") return `<hr style="border:0;border-top:1px solid var(--line);margin:4px 0">`;
  if (item.buttons) return menuRowHTML(item, actionAttr);
  const picture = item.icon ? icon(item.icon) : "";
  return `<button ${actionAttr(item.fn)} ${item.color?`style="color:${item.color}"`:""}>${picture}${item.label}</button>`;
}
function openMenu(anchor, items){
  const m = $("#menu"), actions = [];
  const actionAttr = fn => `data-i="${actions.push(fn)-1}"`;
  m.innerHTML = items.map(item => menuItemHTML(item, actionAttr)).join("");
  m.classList.add("open");
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth-mw-8, r.right-mw))+"px";
  m.style.top = (r.bottom+mh+8 > innerHeight ? Math.max(8, r.top-mh-4) : r.bottom+4)+"px";
  // back to the menu's button first, so that a sheet opened from here returns there
  m.querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>{ closeMenu(); anchor.focus({preventScroll:true}); actions[+b.dataset.i](); });
}
function closeMenu(){ $("#menu").classList.remove("open"); }
document.addEventListener("click", e=>{ if (!e.target.closest("#menu, [data-act=menu], [data-act=status], #moreBtn, [data-board], [data-opens-menu]")) closeMenu(); });

function quadrantRow(t){
  return {label:"Quadrant", buttons:[1,2,3,4].map(n=>({
    text:n, name:`${n} · ${Q[n].name}`, pressed:t.q===n, style:quadrantStyle(n),
    fn:()=>{
      const current = task(t.id);  // a background refresh replaces the task objects while the menu is open
      if (!current || current.q===n) return;
      moveTask(current, n); render(); toast(`Moved to ${Q[n].name}`);
    },
  }))};
}
const ORDER_MOVES = [
  {direction:"top", text:"Top", name:"Move to top"},
  {direction:"up", text:"Up", name:"Move up"},
  {direction:"down", text:"Down", name:"Move down"},
];
// Every move is always listed, so the buttons never change place.
function orderRow(t){
  const possible = QuadrantSync.possibleMoves(S.tasks, t);
  return {label:"Order", buttons:ORDER_MOVES.map(({direction, text, name})=>({
    text, name, disabled:!possible.includes(direction),
    fn:()=>{ S.tasks = QuadrantSync.moveWithinQuadrant(S.tasks, t.id, direction); render(); },
  }))};
}
// Today sorts what is due by date and time, so a saved order would change nothing there.
const isOrderedByDate = t => S.view === "today" && Boolean(t.date) && t.date <= today();
function taskMenu(anchor, t){
  const orderRows = isOrderedByDate(t) ? [] : [orderRow(t)];
  openMenu(anchor, [quadrantRow(t), ...orderRows, "-", {label:"Delete", icon:"trash", color:"var(--q1)", fn:()=>removeTask(t.id)}]);
}
function boardMenu(anchor, id){
  openMenu(anchor, [
    {label:"Edit matrix…", fn:()=>openEditMatrix(id)},
    "-",
    {label:"Delete matrix", color:"var(--q1)", fn:()=>deleteBoard(id)},
  ]);
}

/* ---------- Edit matrix: its name and the less frequent actions ---------- */
function openEditMatrix(id){
  const b = board(id); if (!b) return;
  const openedName = b.name, doneCount = doneTasksOf(new Set([id])).length;
  $("#sheet").innerHTML = `<h2>Edit matrix</h2>
    <div class="field"><label for="emName">Name</label><input id="emName" value="${esc(openedName)}" autocomplete="off"></div>
    <div class="nsec"><div class="btns stack">
      <button class="btn" id="emCopy">Duplicate (open tasks)</button>
      <button class="btn" id="emMove">Move to ${PERSONA_LABELS[otherPersonaId(b.persona)]}</button>
      <button class="btn" id="emClear"${doneCount ? "" : " disabled"}>Clear completed (${doneCount})</button>
    </div></div>
    <div class="btns"><button class="btn" id="emCancel">Cancel</button><button class="btn primary" id="emSave">Save</button></div>`;
  const typedName = () => $("#emName").value.trim();
  // A background refresh replaces the matrix objects, so look it up again; an untouched name must not undo a newer one.
  const closeWithName = then => () => {
    const current = board(id), name = typedName();
    closeSheet();
    if (!current) return;
    if (name && name !== openedName) current.name = name;
    then(current);
  };
  $("#emName").oninput = () => { $("#emSave").disabled = !typedName(); };
  pressOnEnter($("#emName"), $("#emSave"));
  $("#emCopy").onclick = closeWithName(duplicateBoard);
  $("#emMove").onclick = closeWithName(current => moveBoardToPersona(current, otherPersonaId(current.persona)));
  $("#emClear").onclick = closeWithName(clearCompleted);
  $("#emCancel").onclick = closeSheet;
  $("#emSave").onclick = closeWithName(render);
  openSheet();
}
function duplicateBoard(b){
  const copy = {id:uid(), name:b.name+" copy", persona:b.persona};
  S.boards.push(copy);
  S.tasks.filter(t=>t.boardId===b.id && !t.done).forEach(t=>S.tasks.push({...t, id:uid(), boardId:copy.id, goalId:"", stageId:"", doneAt:0}));
  openMatrix(copy.id);
}
function clearCompleted(b){
  const {kept, cleared} = QuadrantSync.splitDone(S.tasks, b.id);
  S.tasks = kept;
  render();
  if (cleared.length) showUndo(`Cleared ${cleared.length}`, ()=>{ S.tasks = QuadrantSync.restoreTasks(S, cleared); render(); });
}
async function deleteBoard(id){
  const b = board(id); if (!b) return;
  if (S.boards.length===1) return toast("Keep at least one matrix");
  const goalCount = S.goals.filter(g=>g.boardId===id).length;
  const goalsNote = goalCount ? `, ${goalCount} goal${goalCount===1?"":"s"}` : "";
  if (!await askConfirm("Delete matrix?", `“${b.name}” and its ${S.tasks.filter(t=>t.boardId===id).length} tasks${goalsNote} will be removed. ${RESTORE_HINT}`)) return;
  const wasShown = id===S.active;
  S.boards=S.boards.filter(x=>x.id!==id); S.tasks=S.tasks.filter(t=>t.boardId!==id); S.goals=S.goals.filter(g=>g.boardId!==id);
  S.personas.forEach(p=>{ if (p.defaultBoardId===id) p.defaultBoardId=""; });  // the server refuses a default that no longer exists
  wasShown ? showActiveMatrix() : render();
}

/* ---------- Persona settings ---------- */
const WEEKDAYS = [["Mon",1],["Tue",2],["Wed",3],["Thu",4],["Fri",5],["Sat",6],["Sun",0]];  // shown Monday first, stored 0 = Sunday
function reminderWindowError(from, to, days){
  if (!from || !to) return "Set both a start and an end time.";
  if (from >= to) return "The start time must be before the end time.";
  if (!days.length) return "Pick at least one day.";
  return "";
}
function openPersonaSettings(){
  const id = S.persona, settings = personaSettings(id);
  const days = new Set(settings.remindDays);
  $("#sheet").innerHTML = `<h2>${PERSONA_LABELS[id]} settings</h2>
    <div class="field"><label><input id="psLimit" type="checkbox" style="width:auto;margin-right:8px"${settings.remindFrom ? " checked" : ""}>Only remind me during set hours</label></div>
    <div class="field"><label for="psFrom">From</label><input id="psFrom" type="time" value="${settings.remindFrom}"></div>
    <div class="field"><label for="psTo">To</label><input id="psTo" type="time" value="${settings.remindTo}"></div>
    <div class="field"><label>On these days</label><div class="chips" id="psDays">${WEEKDAYS.map(([label, n]) => `<button type="button" class="chip" data-day="${n}" aria-pressed="${days.has(n)}">${label}</button>`).join("")}</div></div>
    <div class="field"><label for="psBoard">Open this matrix first</label><select id="psBoard"><option value="">Last used</option>${personaBoards().map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select></div>
    ${chosenTheme() ? `<div class="field"><button type="button" class="btn" id="psTheme">${icon("contrast")} Match device theme</button></div>` : ""}
    <p class="tokenhint" id="psError" role="alert" style="color:var(--q1)"></p>
    <div class="btns"><button class="btn" id="psCancel">Cancel</button><button class="btn primary" id="psSave">Save</button></div>`;
  $("#psBoard").value = settings.defaultBoardId;
  const syncWindowControls = () => document.querySelectorAll("#psFrom, #psTo, #psDays button").forEach(el => { el.disabled = !$("#psLimit").checked; });
  syncWindowControls();
  $("#psLimit").onchange = syncWindowControls;
  $("#psDays").onclick = e => {
    const chip = e.target.closest("[data-day]"); if (!chip) return;
    const n = +chip.dataset.day;
    days.has(n) ? days.delete(n) : days.add(n);
    chip.setAttribute("aria-pressed", String(days.has(n)));
  };
  const themeButton = $("#psTheme");
  if (themeButton) themeButton.onclick = () => {
    setTheme(null); themeButton.parentElement.remove();  // only this control goes, so unsaved edits stay
    toast("Following your device's light or dark setting");
  };
  $("#psCancel").onclick = closeSheet;
  $("#psSave").onclick = () => {
    const limited = $("#psLimit").checked;
    const from = limited ? $("#psFrom").value : "", to = limited ? $("#psTo").value : "";
    const chosen = WEEKDAYS.map(([, n]) => n).filter(n => days.has(n));
    const error = limited ? reminderWindowError(from, to, chosen) : "";
    $("#psError").textContent = error;
    if (error) return;
    const remindDays = limited ? chosen : QuadrantSync.defaultPersonas()[0].remindDays;
    Object.assign(settings, {remindFrom: from, remindTo: to, remindDays, defaultBoardId: $("#psBoard").value});
    closeSheet(); render(); toast(`${PERSONA_LABELS[id]} settings saved`);
  };
  openSheet();
}
function moveBoardToPersona(b, target){
  S.personas.forEach(p => { if (p.id === b.persona && p.defaultBoardId === b.id) p.defaultBoardId = ""; });
  const wasShown = b.id === S.active;
  b.persona = target;
  if (wasShown) S.active = null;  // the view moves to another matrix of this persona
  wasShown ? showActiveMatrix() : render();
  toast(`Moved to ${PERSONA_LABELS[target]}`);
}

/* ---------- Data & backups ---------- */
function exportOpenTasks(){
  const open = S.tasks.filter(t=>!t.done);
  open.length ? downloadICS(open) : toast("No open tasks");
}
function openDataSheet(){
  const actions = [
    {label:"Backups", icon:"archive", fn:openBackups},
    {label:"Recently deleted", icon:"trash", fn:openDeleted},
    {label:"Export backup (.json)", icon:"download", fn:()=>downloadBackupFile(S, today())},
    {label:"Import backup", icon:"upload", fn:()=>$("#importFile").click()},
    {label:"Export all open tasks (.ics)", icon:"calendar", fn:exportOpenTasks},
    ...(readLegacy() ? [{label:"Add tasks from the old version (this browser)", icon:"upload", fn:mergeLegacy}] : []),
  ];
  $("#sheet").innerHTML = `<h2>Data &amp; backups</h2>
    <div class="btns stack">${actions.map((action, i) => `<button class="btn" data-action="${i}">${icon(action.icon)} ${action.label}</button>`).join("")}</div>`;
  $("#sheet").querySelectorAll("[data-action]").forEach(button => {
    button.onclick = () => { closeSheet(); actions[+button.dataset.action].fn(); };
  });
  openSheet();
}

/* ---------- Events ---------- */
for (const [view, tab] of Object.entries(VIEW_TABS)) $(tab).onclick = () => navigate(S.persona, view);
$("#fab").onclick = () => {
  if (S.view==="today") return openTodayForm("");
  if (!personaBoards().length) return toast("Add a matrix first");
  const goal = S.view==="goals" && goalById(S.openGoal);
  const shownQuadrant = isOneQuadrantPage() ? {q: S.quad} : {};
  openEditor(null, goal ? {boardId: goal.boardId, goalId: goal.id, q: GOAL_QUADRANT} : shownQuadrant);
};
$("#inflightBtn").onclick = toggleInflight;
initGoalEvents();
initTodayEvents();
$("#moreBtn").onclick = e => openMenu(e.currentTarget, [
  {label:"Settings", icon:"gear", fn:openPersonaSettings},
  {label:"Reminders", icon:"bell", fn:openNotifications},
  {label:"Account", icon:"user", fn:()=>openAccount()},
  {label:"Data & backups", icon:"archive", fn:openDataSheet},
]);
$("#importFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const d = QuadrantSync.normalizeData(JSON.parse(await f.text())); if (!d || !d.boards.length) throw 0; S.boards=d.boards; S.tasks=d.tasks; S.goals=d.goals; S.personas=d.personas; render(); toast("Imported"); }
  catch(_) { toast("That file isn't a Quadrant backup"); }
  e.target.value = "";
};

$("#boards").addEventListener("click", e=>{
  if (e.target.closest("#addBoard")){ addMatrix(); return; }
  const btn = e.target.closest("[data-board]"); if (!btn) return;
  const id = btn.dataset.board;
  if (S.view!=="matrix"){ S.listBoard=id; render(); return; }
  if (S.active===id) boardMenu(btn, id); else openMatrix(id);
});
$("#boards").addEventListener("contextmenu", e=>{ const btn=e.target.closest("[data-board]"); if (btn && btn.dataset.board!=="all"){ e.preventDefault(); boardMenu(btn, btn.dataset.board); } });

$("#main").addEventListener("click", e=>{
  if (e.target.closest("#emptyAdd")){ addMatrix(); return; }
  if (e.target.closest("[data-all-quadrants]")){ leaveQuadrant(); return; }
  const tile = e.target.closest("[data-tile]");
  if (tile){ S.view === "today" ? openSideMatrix() : openQuadrant(+tile.dataset.tile); return; }
  const jump = e.target.closest("[data-jump]");
  if (jump){ const g=document.getElementById("g"+jump.dataset.jump); if (g) g.scrollIntoView({behavior:"smooth"}); else toast("No tasks in that quadrant"); return; }
  if (e.target.id==="exportIcs"){ const ids=[...document.querySelectorAll(".row[data-id]")].map(r=>r.dataset.id); ids.length?downloadICS(ids.map(task)):toast("No tasks to export"); return; }
  const el = e.target.closest("[data-id]"); if (!el) return;
  const t = task(el.dataset.id);
  const mv = e.target.closest("[data-move]");
  if (mv){ moveTask(t, +mv.dataset.move); render(); return; }
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act==="toggle") toggleDone(t);
  else if (act==="status") statusMenu(e.target.closest("[data-act]"), t);
  else if (act==="edit") openEditor(t);
  else if (act==="menu") taskMenu(e.target.closest("[data-act]"), t);
});
$("#main").addEventListener("submit", e=>{
  const f = e.target.closest(".qadd"); if (!f) return;
  e.preventDefault();
  const inp = f.querySelector("input"); const title = inp.value.trim(); if (!title) return;
  S.tasks.push(newTask({boardId:S.active, q:+f.dataset.q, title}));
  inp.value = "";  // or the re-render would keep it as a draft
  render(); const again = document.querySelector(`.qadd[data-q="${f.dataset.q}"] input`); again && again.focus();
});
$("#main").addEventListener("input", e=>{
  if (e.target.id==="search"){ S.search=e.target.value; const pos=e.target.selectionStart; renderList(); const s=$("#search"); s.focus(); s.setSelectionRange(pos,pos); }
});
$("#main").addEventListener("change", e=>{
  if (e.target.id==="status"){ S.listStatus=e.target.value; render(); }
  if (e.target.id==="sort"){ S.listSort=e.target.value; render(); }
});
$("#main").addEventListener("dblclick", e=>{ const q=e.target.closest(".quad"); if (q && !e.target.closest(".card") && !e.target.closest(".qadd")){ openEditor.q=+q.dataset.q; openEditor(); } });

/* Drag & drop (desktop + touch-capable browsers that support HTML5 DnD) */
let dragId = null;
$("#main").addEventListener("dragstart", e=>{ const c=e.target.closest(".card"); if (!c) return; dragId=c.dataset.id; c.classList.add("dragging"); e.dataTransfer.effectAllowed="move"; e.dataTransfer.setData("text/plain", dragId); });
$("#main").addEventListener("dragend", e=>{ e.target.closest?.(".card")?.classList.remove("dragging"); document.querySelectorAll(".quad.over").forEach(q=>q.classList.remove("over")); });
$("#main").addEventListener("dragover", e=>{ const q=e.target.closest(".quad"); if (!q||!dragId) return; e.preventDefault(); document.querySelectorAll(".quad.over").forEach(x=>x!==q&&x.classList.remove("over")); q.classList.add("over"); });
$("#main").addEventListener("drop", e=>{ const q=e.target.closest(".quad"); if (!q||!dragId) return; e.preventDefault(); const t=task(dragId); const n=+q.dataset.q; if (t && t.q!==n){ moveTask(t, n); toast(`Moved to ${Q[n].name}`); } dragId=null; render(); });

/* Touch: long-press a card to open the task menu */
let lp, didLongPress = false;
$("#main").addEventListener("touchstart", e=>{ didLongPress=false; const c=e.target.closest(".card, .trow"); if (!c||e.target.closest("button:not(.ct)")) return; lp=setTimeout(()=>{ didLongPress=true; navigator.vibrate?.(15); taskMenu(c, task(c.dataset.id)); }, 480); }, {passive:true});
["touchmove","touchcancel"].forEach(ev=>$("#main").addEventListener(ev, ()=>clearTimeout(lp), {passive:true}));
// Without this, the release after a long press would also click the title and open the task over its menu.
$("#main").addEventListener("touchend", e=>{ clearTimeout(lp); if (didLongPress) e.preventDefault(); }, {passive:false});

applyRoute();
sync.token() ? loadFromServer() : showLogin();
// localhost counts as secure, so notifications can be tried with `wrangler dev`.
const isSecureOrigin = location.protocol==="https:" || ["localhost","127.0.0.1"].includes(location.hostname);
if ("serviceWorker" in navigator && isSecureOrigin) navigator.serviceWorker.register("sw.js").catch(()=>{});
