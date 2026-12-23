// Talks to the Quadrant API (sign-in token on this device, loading, debounced saving with retry) and holds the data
// rules the server also enforces.
const QuadrantSync = (() => {
  const API_STATE = "/api/state";
  const TOKEN_KEY = "quadrant-token";
  // Before accounts, devices stored the shared password; it still works until the owner sets up their account.
  const LEGACY_PASSWORD_KEY = "quadrant-password";
  const SAVE_DELAY_MS = 600;
  const RETRY_DELAY_MS = 5000;
  const DEFAULT_MINUTES = 30;
  // Must match src/matrix/quadrants.js (test/sync.test.js checks the quadrant rules against it).
  const REMIND_CHANNELS = ["phone", "email"];
  const REMIND_BEFORE_MINUTES = [0, 15, 60, 1440];
  const DEFAULT_REMIND_BEFORE = 60;
  const REMIND_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
  const QUADRANT_REMINDERS = {
    1: { remindBy: ["phone", "email"], remindBefore: 60 },
    2: { remindBy: ["email"], remindBefore: 1440 },
    3: { remindBy: ["email"], remindBefore: 0 },
    4: { remindBy: [], remindBefore: DEFAULT_REMIND_BEFORE },
  };

  function reminderDefaults(q) {
    const { remindBy, remindBefore } = QUADRANT_REMINDERS[q];
    return { remindBy: [...remindBy], remindBefore, remindAt: "" };
  }

  const hasQuadrantDefaults = task => {
    const defaults = reminderDefaults(task.q);
    return task.remindAt === "" && task.remindBefore === defaults.remindBefore
      && task.remindBy.join() === defaults.remindBy.join();
  };

  // Reminders the owner never changed move with the task to its new quadrant; changed ones are kept.
  function followQuadrant(task, q) {
    return hasQuadrantDefaults(task) ? { ...task, q, ...reminderDefaults(q) } : { ...task, q };
  }

  // The open tasks a task is ordered against: same matrix and quadrant, in saved order (the order the matrix shows).
  const quadrantPeers = (tasks, task) => tasks.filter(t => t.boardId === task.boardId && t.q === task.q && !t.done);

  // The directions moveWithinQuadrant can take a task; none for a done task, which has no place among its peers.
  function possibleMoves(tasks, task) {
    const peers = quadrantPeers(tasks, task);
    const at = peers.indexOf(task);
    if (at < 0) return [];
    return [...(at > 0 ? ["top", "up"] : []), ...(at < peers.length - 1 ? ["down"] : [])];
  }

  // Returns a new list with the task moved to the top of its quadrant, or one place up or down among its peers.
  // Tasks of other matrices and quadrants, and done tasks, keep their relative order.
  function moveWithinQuadrant(tasks, id, direction) {
    const task = tasks.find(t => t.id === id);
    const peers = task ? quadrantPeers(tasks, task) : [];
    const at = peers.indexOf(task);
    const target = { top: peers[0], up: peers[at - 1], down: peers[at + 1] }[direction];
    if (at < 0 || !target || target === task) return tasks.slice();
    const rest = tasks.filter(t => t !== task);
    const insertAt = rest.indexOf(target) + (direction === "down" ? 1 : 0);
    return [...rest.slice(0, insertAt), task, ...rest.slice(insertAt)];
  }

  // Clearing a matrix's done tasks, and taking that back.
  function splitDone(tasks, boardId) {
    const isCleared = t => t.boardId === boardId && t.done;
    return { kept: tasks.filter(t => !isCleared(t)), cleared: tasks.filter(isCleared) };
  }

  // Adds removed tasks back to the data as it is now, which may have changed since they were removed: one already
  // there or whose matrix is gone is skipped, and links to a goal or stage that no longer exists are dropped.
  function restoreTasks({ boards, tasks, goals }, removed) {
    const boardIds = new Set(boards.map(b => b.id)), presentIds = new Set(tasks.map(t => t.id));
    const goalsById = new Map(goals.map(g => [g.id, g]));
    const missing = removed.filter(t => boardIds.has(t.boardId) && !presentIds.has(t.id));
    return [...tasks, ...missing.map(t => ({ ...t, ...goalLinks(t, goalsById) }))];
  }

  // Repeating practice, mirrored from src/goals/repeat.js (test/sync.test.js checks they agree).
  const REPEATS = ["daily", "weekdays", "weekly"];
  const DAY_MS = 24 * 3600 * 1000;
  const toUtc = iso => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const addDays = (iso, days) => new Date(toUtc(iso) + days * DAY_MS).toISOString().slice(0, 10);
  const isWeekend = iso => [0, 6].includes(new Date(toUtc(iso)).getUTCDay());

  function nextOccurrence(repeat, date, today) {
    if (repeat === "weekly") {
      let next = addDays(date, 7);
      while (next <= today) next = addDays(next, 7);
      return next;
    }
    let next = addDays(date > today ? date : today, 1);
    if (repeat === "weekdays") while (isWeekend(next)) next = addDays(next, 1);
    return next;
  }

  // Ticking a repeating task records a session: it counts, keeps or restarts the streak, and moves to the next date.
  function recordSession(task, today) {
    const date = nextOccurrence(task.repeat, task.date, today);
    const shift = Math.round((toUtc(date) - toUtc(task.date)) / DAY_MS);
    const remindAt = task.remindAt ? `${addDays(task.remindAt.slice(0, 10), shift)}${task.remindAt.slice(10)}` : "";
    const isOnTime = today <= task.date;
    return { ...task, date, remindAt, streak: isOnTime ? task.streak + 1 : 1, doneCount: task.doneCount + 1 };
  }

  // Opt-in task progress, mirrored from src/matrix/status.js (test/sync.test.js checks they agree).
  const STATUSES = ["todo", "doing", "blocked", "done"];
  const STATUS_LABELS = { todo: "To do", doing: "In progress", blocked: "Blocked", done: "Done" };
  const MAX_BLOCKED_REASON = 200;
  const isStatus = value => value === "" || STATUSES.includes(value);

  // Returns the task with a new status; "" stops tracking and leaves done as it was.
  // Callers that predate the done log pass no clock, so the browser falls back to the current time.
  const doneAtFor = (task, done, now) => {
    if (!done) return 0;
    return task.done ? task.doneAt : now;
  };

  function setStatus(task, status, reason = "", now = Date.now()) {
    if (!isStatus(status)) throw new Error(`Unknown status "${status}"`);
    if (status !== "" && task.repeat) throw new Error("A repeating task can't have a status");
    const done = status === "" ? task.done : status === "done";
    const blockedReason = status === "blocked" ? reason.trim().slice(0, MAX_BLOCKED_REASON) : "";
    return { ...task, status, done, doneAt: doneAtFor(task, done, now), blockedReason };
  }

  // Ticking or unticking: a tracked task moves between Done and To do, an untracked one just flips done.
  function setDone(task, done, now = Date.now()) {
    const doneAt = doneAtFor(task, done, now);
    if (task.status === "") return { ...task, done, doneAt };
    return { ...task, done, doneAt, status: done ? "done" : "todo", blockedReason: "" };
  }

  // Work and Personal, mirrored from src/personas/validate.js (test/sync.test.js checks they agree).
  const PERSONA_IDS = ["work", "personal"];
  const DEFAULT_PERSONA = "personal";
  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
  const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

  const defaultPersonas = () => PERSONA_IDS.map(id => ({ id, remindFrom: "", remindTo: "", remindDays: [...ALL_DAYS], defaultBoardId: "" }));

  class Unauthorized extends Error {}

  // Must match the server's id rule: ids are written into HTML attributes.
  const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
  const isObject = value => typeof value === "object" && value !== null;
  const text = value => (typeof value === "string" ? value : "");
  const quadrant = value => ([1, 2, 3, 4].includes(value) ? value : 1);
  const wholeNumber = (value, fallback) => (Number.isFinite(value) ? Math.round(value) : fallback);
  const remindChannels = value => (Array.isArray(value) ? REMIND_CHANNELS.filter(c => value.includes(c)) : []);
  const remindBefore = value => (REMIND_BEFORE_MINUTES.includes(value) ? value : DEFAULT_REMIND_BEFORE);
  const remindAt = value => (typeof value === "string" && REMIND_AT_PATTERN.test(value) ? value : "");

  function uniqueById(items) {
    const seen = new Set();
    return items.filter(item => isObject(item) && typeof item.id === "string" && ID_PATTERN.test(item.id)
      && !seen.has(item.id) && seen.add(item.id));
  }

  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  const dateText = value => (typeof value === "string" && DATE_PATTERN.test(value) ? value : "");
  const count = value => Math.max(0, wholeNumber(value, 0));

  const isWeekday = value => Number.isInteger(value) && value >= 0 && value <= 6;

  function hasValidWindow({ remindFrom, remindTo, remindDays }) {
    if (remindFrom === "" && remindTo === "") return true;
    return TIME_PATTERN.test(remindFrom) && TIME_PATTERN.test(remindTo) && remindFrom < remindTo && remindDays.length > 0;
  }

  function isValidPersona(p, boards) {
    const days = p.remindDays;
    const hasValidDays = Array.isArray(days) && days.every(isWeekday) && new Set(days).size === days.length;
    const isDefaultBoardOwn = p.defaultBoardId === "" || boards.some(b => b.id === p.defaultBoardId && b.persona === p.id);
    return typeof p.remindFrom === "string" && typeof p.remindTo === "string" && hasValidDays && hasValidWindow(p)
      && typeof p.defaultBoardId === "string" && isDefaultBoardOwn;
  }

  // Both personas, in order; one that is missing or breaks the rules falls back to its defaults.
  function normalizePersonas(input, boards) {
    const given = Array.isArray(input) ? input.filter(isObject) : [];
    return defaultPersonas().map(defaults => {
      const p = given.find(candidate => candidate.id === defaults.id);
      if (!p || !isValidPersona(p, boards)) return defaults;
      return { id: defaults.id, remindFrom: p.remindFrom, remindTo: p.remindTo, remindDays: [...p.remindDays], defaultBoardId: p.defaultBoardId };
    });
  }

  function normalizeGoals(input, boardIds) {
    const seenStages = new Set();
    return uniqueById(Array.isArray(input) ? input : []).filter(g => boardIds.has(g.boardId)).map(g => ({
      id: g.id, boardId: g.boardId, title: text(g.title) || "Untitled goal", why: text(g.why), targetDate: dateText(g.targetDate),
      done: g.done === true, created: wholeNumber(g.created, Date.now()),
      stages: uniqueById(Array.isArray(g.stages) ? g.stages : []).filter(s => !seenStages.has(s.id) && seenStages.add(s.id))
        .map(s => ({ id: s.id, title: text(s.title) || "Untitled stage" })),
    }));
  }

  // A task keeps its goal only if the goal is in the same matrix, and its stage only if the goal has it.
  function goalLinks(t, goalsById) {
    const goal = goalsById.get(t.goalId);
    if (!goal || goal.boardId !== t.boardId) return { goalId: "", stageId: "" };
    return { goalId: goal.id, stageId: goal.stages.some(s => s.id === t.stageId) ? t.stageId : "" };
  }

  // Shapes backups and older saved data into exactly what the API accepts, or null if it isn't Quadrant data.
  function normalizeData(input) {
    if (!isObject(input) || !Array.isArray(input.boards) || !Array.isArray(input.tasks)) return null;
    const boards = uniqueById(input.boards).map(b => ({ id: b.id, name: text(b.name) || "Untitled", persona: PERSONA_IDS.includes(b.persona) ? b.persona : DEFAULT_PERSONA }));
    const boardIds = new Set(boards.map(b => b.id));
    const goals = normalizeGoals(input.goals, boardIds);
    const goalsById = new Map(goals.map(g => [g.id, g]));
    const tasks = uniqueById(input.tasks).filter(t => boardIds.has(t.boardId)).map(t => {
      const date = text(t.date);
      const repeat = REPEATS.includes(t.repeat) && dateText(date) ? t.repeat : "";
      return {
        id: t.id, boardId: t.boardId, q: quadrant(t.q), title: text(t.title), notes: text(t.notes), date,
        time: text(t.time), dur: wholeNumber(t.dur, DEFAULT_MINUTES), done: t.done === true,
        created: wholeNumber(t.created, Date.now()), remindBy: remindChannels(t.remindBy), remindBefore: remindBefore(t.remindBefore),
        remindAt: remindAt(t.remindAt), ...goalLinks(t, goalsById),
        repeat, streak: count(t.streak), doneCount: count(t.doneCount), ...progressOf(t, t.done === true, repeat),
      };
    });
    return { boards, tasks, goals, personas: normalizePersonas(input.personas, boards) };
  }

  // A done task keeps a valid completion time (0 = unknown); a task that is not done has none.
  const doneAtOf = (t, done) => (done && Number.isInteger(t.doneAt) && t.doneAt > 0 ? t.doneAt : 0);

  // Keeps a task's progress only when the rules allow it; anything else falls back to not tracked.
  function progressOf(t, done, repeat) {
    const status = STATUSES.includes(t.status) && !repeat ? t.status : "";
    if (status === "") return { status, done, blockedReason: "", doneAt: doneAtOf(t, done) };
    return { status, done: status === "done", blockedReason: status === "blocked" ? text(t.blockedReason).slice(0, MAX_BLOCKED_REASON) : "",
      doneAt: doneAtOf(t, status === "done") };
  }

  function createSync({ fetchFn, storage, onStatus, onUnauthorized, onConflict }) {
    let baseline = null;   // JSON the server is known to hold
    let rev = null;        // server revision the baseline came from; sent with every save
    let pending = null;    // JSON waiting to be sent
    let timer = null;
    let inFlight = false;
    let lastStatus = null;

    function report(status) {
      if (status === lastStatus) return;
      lastStatus = status;
      onStatus(status);
    }

    const token = () => storage.getItem(TOKEN_KEY) || storage.getItem(LEGACY_PASSWORD_KEY) || "";
    const authHeaders = () => ({ Authorization: `Bearer ${token()}` });

    function wait(ms) {
      clearTimeout(timer);
      timer = setTimeout(push, ms);
    }

    // An authorized JSON call to another API route; the server's error message becomes the thrown message.
    async function requestJson(path, { method = "GET", body } = {}) {
      const headers = { ...authHeaders(), ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
      const res = await fetchFn(path, { method, headers, cache: "no-store", body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Unauthorized(data.error || "Signed out");
      if (!res.ok) throw new Error(data.error || `Server answered ${res.status}`);
      return data;
    }

    async function fetchState() {
      const res = await fetchFn(API_STATE, { headers: authHeaders(), cache: "no-store" });
      if (res.status === 401) throw new Unauthorized("Signed out");
      if (!res.ok) throw new Error(`Server answered ${res.status}`);
      return res.json();
    }

    async function push() {
      if (inFlight || pending === null) return;
      const body = pending;
      inFlight = true;
      let res = null;
      try {
        res = await fetchFn(API_STATE, {
          method: "PUT",
          headers: { ...authHeaders(), "Content-Type": "application/json", "If-Match": String(rev) },
          body,
        });
        if (res.ok) rev = (await res.json()).rev;
      } catch {
        res = null; // network failure: handled as retryable below
      } finally {
        inFlight = false;
      }
      settle(body, res);
    }

    function settle(body, res) {
      if (res === null || res.status >= 500) {
        report("error");
        wait(RETRY_DELAY_MS);
        return;
      }
      if (res.status === 401) {
        pending = null;
        onUnauthorized();
        return;
      }
      if (res.status === 409) {
        pending = null;
        onConflict();
        return;
      }
      if (!res.ok) {
        pending = null;
        report("rejected");
        return;
      }
      baseline = body;
      if (pending === body) {
        pending = null;
        report("saved");
      } else {
        wait(SAVE_DELAY_MS);
      }
    }

    function schedulePush(data) {
      const body = JSON.stringify(data);
      if (body === (pending ?? baseline)) return;
      if (body === baseline) {  // an edit was undone before it was sent
        pending = null;
        clearTimeout(timer);
        report("saved");
        return;
      }
      pending = body;
      report("saving");
      wait(SAVE_DELAY_MS);
    }

    return {
      token,
      setToken: value => { storage.setItem(TOKEN_KEY, value); storage.removeItem(LEGACY_PASSWORD_KEY); },
      clearToken: () => { storage.removeItem(TOKEN_KEY); storage.removeItem(LEGACY_PASSWORD_KEY); },
      fetchState,
      requestJson,
      schedulePush,
      setBaseline: ({ rev: loadedRev, boards, tasks, goals, personas }) => {
        rev = loadedRev;
        baseline = JSON.stringify({ boards, tasks, goals, personas });
        pending = null;
        clearTimeout(timer);
      },
      isDirty: () => pending !== null || inFlight,
    };
  }

  // JSON with every object's keys sorted, so that equal content reads the same.
  const canonicalJson = value => JSON.stringify(value, (key, v) =>
    (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
  const sameData = (a, b) => canonicalJson(a) === canonicalJson(b);

  return { sameData, createSync, normalizeData, reminderDefaults, followQuadrant, quadrantPeers, moveWithinQuadrant, possibleMoves, splitDone, restoreTasks, recordSession, PERSONA_IDS, defaultPersonas, REPEATS, STATUSES, STATUS_LABELS, setStatus, setDone, Unauthorized };
})();
