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
  // Must match src/state.js (test/sync.test.js checks the quadrant rules against it).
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

  // Shapes backups and older saved data into exactly what the API accepts, or null if it isn't Quadrant data.
  function normalizeData(input) {
    if (!isObject(input) || !Array.isArray(input.boards) || !Array.isArray(input.tasks)) return null;
    const boards = uniqueById(input.boards).map(b => ({ id: b.id, name: text(b.name) || "Untitled" }));
    const boardIds = new Set(boards.map(b => b.id));
    const tasks = uniqueById(input.tasks).filter(t => boardIds.has(t.boardId)).map(t => ({
      id: t.id, boardId: t.boardId, q: quadrant(t.q), title: text(t.title), notes: text(t.notes), date: text(t.date),
      time: text(t.time), dur: wholeNumber(t.dur, DEFAULT_MINUTES), done: t.done === true,
      created: wholeNumber(t.created, Date.now()), remindBy: remindChannels(t.remindBy), remindBefore: remindBefore(t.remindBefore),
      remindAt: remindAt(t.remindAt),
    }));
    return { boards, tasks };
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
      setBaseline: ({ rev: loadedRev, boards, tasks }) => {
        rev = loadedRev;
        baseline = JSON.stringify({ boards, tasks });
        pending = null;
        clearTimeout(timer);
      },
      isDirty: () => pending !== null || inFlight,
    };
  }

  return { createSync, normalizeData, reminderDefaults, followQuadrant, Unauthorized };
})();
