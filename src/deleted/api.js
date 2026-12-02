// Recently deleted routes behind sign-in: list the entries and restore one into the planner.
import { json, error } from "../shared/http.js";
import { loadState, saveState } from "../state/store.js";
import { validateState } from "../state/validate.js";
import { describeEntry } from "./detect.js";
import { restoreEntry } from "./restore.js";
import { listDeleted } from "./store.js";

const LIST_PATH = "/api/deleted";
const RESTORE_PATTERN = /^\/api\/deleted\/([^/]+)\/restore$/;
const MAX_RESTORE_ATTEMPTS = 2;

export const entryView = entry => ({
  id: entry.id, kind: entry.kind, title: entry.title, deletedAt: entry.deletedAt, detail: describeEntry(entry),
});

// Restores on fresh data, retrying once when another device saved in between.
async function restore(db, id, now) {
  for (let attempt = 0; attempt < MAX_RESTORE_ATTEMPTS; attempt++) {
    const [{ rev, ...state }, entries] = await Promise.all([loadState(db), listDeleted(db)]);
    const entry = entries.find(e => e.id === id);
    if (!entry) return error(404, "Not in Recently deleted any more");
    const result = restoreEntry(state, entry);
    if (!result.ok) return error(409, result.error);
    const valid = validateState(result.state);
    if (!valid.ok) return error(409, `Can't restore it: ${valid.error}`);
    const saved = await saveState(db, valid.state, rev, { now: now() });
    if (saved.ok) return json({ rev: saved.rev, ...valid.state, note: result.note });
  }
  return error(409, "Changed on another device; try again");
}

// deps: {db, now} — the D1 binding and a clock returning milliseconds.
export async function handleDeletedApi(request, pathname, { db, now }) {
  if (pathname === LIST_PATH) {
    if (request.method !== "GET") return error(405, "Use GET");
    return json({ items: (await listDeleted(db)).map(entryView) });
  }
  const match = RESTORE_PATTERN.exec(pathname);
  if (!match) return error(404, "Not found");
  if (request.method !== "POST") return error(405, "Use POST");
  return restore(db, decodeURIComponent(match[1]), now);
}
