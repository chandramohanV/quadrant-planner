// The deleted_items table: records what a save removed, drops entries whose item is back, lists and purges them.
import { findDeletions, returnedItemIds } from "./detect.js";

export const KEEP_DELETED_MS = 30 * 24 * 3600 * 1000;

const INSERT_SQL = "INSERT INTO deleted_items (id, kind, item_id, title, deleted_at, payload) VALUES (?, ?, ?, ?, ?, ?)";

const entryFromRow = row => ({
  id: row.id, kind: row.kind, itemId: row.item_id, title: row.title, deletedAt: row.deleted_at, payload: JSON.parse(row.payload),
});

export async function listDeleted(db) {
  const { results } = await db.prepare("SELECT * FROM deleted_items ORDER BY deleted_at DESC").all();
  return results.map(entryFromRow).sort((a, b) => b.deletedAt - a.deletedAt);
}

// Only the ids, for saves: parsing every stored payload on each save would be wasted work.
export async function listDeletedItemIds(db) {
  const { results } = await db.prepare("SELECT id, item_id FROM deleted_items").all();
  return results.map(row => ({ id: row.id, itemId: row.item_id }));
}

// Statements for one save: record what `after` lost compared with `before`, and drop entries whose item is back.
export function deletedChangeStatements(db, { before, after, existing, now, newId }) {
  const insert = db.prepare(INSERT_SQL);
  const records = findDeletions(before, after, now).map(entry =>
    insert.bind(newId(), entry.kind, entry.itemId, entry.title, entry.deletedAt, JSON.stringify(entry.payload)));
  const present = returnedItemIds(after);
  const drop = db.prepare("DELETE FROM deleted_items WHERE id = ?");
  const drops = existing.filter(entry => present.has(entry.itemId)).map(entry => drop.bind(entry.id));
  return [...drops, ...records];
}

export async function purgeDeleted(db, before) {
  await db.prepare("DELETE FROM deleted_items WHERE deleted_at < ?").bind(before).run();
}
