import { test } from "node:test";
import assert from "node:assert/strict";
import { writeDailyBackup, listBackups, readBackup } from "../../src/backups/backup.js";
import { handleBackupApi } from "../../src/backups/api.js";

// In-memory stand-in for an R2 bucket binding; lists in pages of two to exercise the cursor.
function fakeBucket(keys = []) {
  const objects = new Map(keys.map(k => [k, "{}"]));
  return {
    objects,
    async put(key, value, options) { objects.set(key, value); this.lastOptions = options; },
    async get(key) { return objects.has(key) ? { text: async () => objects.get(key) } : null; },
    async delete(keys) { for (const key of [keys].flat()) objects.delete(key); },
    async list({ prefix, cursor }) {
      const all = [...objects.keys()].filter(k => k.startsWith(prefix)).sort();
      const start = Number(cursor ?? 0);
      const page = all.slice(start, start + 2).map(key => ({ key, size: objects.get(key).length }));
      const truncated = start + 2 < all.length;
      return { objects: page, truncated, ...(truncated ? { cursor: String(start + 2) } : {}) };
    },
  };
}

const NOW = Date.parse("2026-12-01T02:00:00Z"); // 03:00 in Amsterdam
const state = { rev: 4, boards: [{ id: "b1", name: "Work" }], tasks: [{ id: "t1", boardId: "b1", title: "Plan" }], goals: [{ id: "g1", boardId: "b1", title: "Learn", stages: [] }] };
const store = { loadState: async () => state };

test("writes today's backup in the app's import format", async () => {
  const bucket = fakeBucket();
  const result = await writeDailyBackup({ store, bucket, now: NOW, timeZone: "Europe/Amsterdam" });
  assert.equal(result.date, "2026-12-01");
  const saved = JSON.parse(bucket.objects.get("backups/2026-12-01.json"));
  assert.deepEqual(saved, { exportedAt: "2026-12-01T02:00:00.000Z", boards: state.boards, tasks: state.tasks, goals: state.goals });
  assert.equal(bucket.lastOptions.httpMetadata.contentType, "application/json");
});

test("keeps the last 30 days and deletes older backups", async () => {
  const bucket = fakeBucket(["backups/2026-10-31.json", "backups/2026-11-01.json", "backups/2026-11-02.json", "backups/2026-11-30.json", "other/keep.txt"]);
  const result = await writeDailyBackup({ store, bucket, now: NOW, timeZone: "Europe/Amsterdam" });
  assert.deepEqual(result.deleted, ["2026-10-31", "2026-11-01"]);
  assert.deepEqual([...bucket.objects.keys()].sort(),
    ["backups/2026-11-02.json", "backups/2026-11-30.json", "backups/2026-12-01.json", "other/keep.txt"]);
});

test("listBackups pages through the bucket and lists newest first", async () => {
  const bucket = fakeBucket(["backups/2026-11-28.json", "backups/2026-11-30.json", "backups/2026-11-29.json", "backups/not-a-date.json"]);
  assert.deepEqual((await listBackups(bucket)).map(b => b.date), ["2026-11-30", "2026-11-29", "2026-11-28"]);
});

test("readBackup returns the file or null", async () => {
  const bucket = fakeBucket(["backups/2026-11-30.json"]);
  assert.equal(await readBackup(bucket, "2026-11-30"), "{}");
  assert.equal(await readBackup(bucket, "2026-11-29"), null);
});

const get = path => handleBackupApi(new Request(`https://x${path}`), path, { bucket: fakeBucket(["backups/2026-11-30.json"]) });

test("backup routes list and download", async () => {
  const list = await get("/api/backups");
  assert.deepEqual(await list.json(), { configured: true, backups: [{ date: "2026-11-30", size: 2 }] });
  const file = await get("/api/backups/2026-11-30");
  assert.equal(file.headers.get("Content-Type"), "application/json");
  assert.equal(await file.text(), "{}");
  assert.equal((await get("/api/backups/2026-11-29")).status, 404);
  assert.equal((await get("/api/backups/../secrets")).status, 404);
});

test("backup routes say when no bucket is set up", async () => {
  const res = await handleBackupApi(new Request("https://x/api/backups"), "/api/backups", { bucket: undefined });
  assert.deepEqual(await res.json(), { configured: false, backups: [] });
});
