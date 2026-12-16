// Daily backups of all matrices and tasks to an R2 bucket, in the same format as the app's Export backup.
import { todayIn, addDays } from "../shared/dates.js";

const PREFIX = "backups/";
const KEEP_DAYS = 30;
const KEY_PATTERN = /^backups\/(\d{4}-\d{2}-\d{2})\.json$/;
export const BACKUP_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const keyFor = date => `${PREFIX}${date}.json`;

async function listKeys(bucket) {
  const keys = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix: PREFIX, ...(cursor ? { cursor } : {}) });
    keys.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

// Newest first. Objects under the prefix that aren't dated backups are ignored.
export async function listBackups(bucket) {
  const objects = await listKeys(bucket);
  return objects
    .map(object => ({ date: KEY_PATTERN.exec(object.key)?.[1], size: object.size }))
    .filter(backup => backup.date)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function readBackup(bucket, date) {
  const object = await bucket.get(keyFor(date));
  return object ? object.text() : null;
}

async function pruneBefore(bucket, oldestKept) {
  const old = (await listBackups(bucket)).filter(b => b.date < oldestKept).map(b => b.date).sort();
  if (old.length) await bucket.delete(old.map(keyFor));
  return old;
}

// One file per day (named by the owner's local date); a second run the same day replaces it.
export async function writeDailyBackup({ store, bucket, now, timeZone }) {
  const { boards, tasks, goals, personas } = await store.loadState();
  const date = todayIn(timeZone, new Date(now));
  const body = JSON.stringify({ exportedAt: new Date(now).toISOString(), boards, tasks, goals, personas }, null, 2);
  await bucket.put(keyFor(date), body, { httpMetadata: { contentType: "application/json" } });
  const deleted = await pruneBefore(bucket, addDays(date, 1 - KEEP_DAYS));
  return { date, deleted };
}
