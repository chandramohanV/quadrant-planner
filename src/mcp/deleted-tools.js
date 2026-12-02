// MCP tools for Recently deleted: list what was deleted in the last 30 days and restore one item.
import { entryView } from "../deleted/detect.js";
import { restoreEntry } from "../deleted/restore.js";
import { fail, schema } from "./arguments.js";

function listDeleted(args, { deleted }) {
  return { result: { items: deleted.map(entry => ({ ...entryView(entry), deletedAt: new Date(entry.deletedAt).toISOString() })) } };
}

function restoreDeleted(args, { state, deleted }) {
  const entry = deleted.find(e => e.id === args.id) ?? fail(`No deleted item with id "${args.id}". Use list_deleted to find ids.`);
  const outcome = restoreEntry(state, entry);
  if (!outcome.ok) fail(outcome.error);
  return { state: outcome.state, result: { restored: entry.title, kind: entry.kind, note: outcome.note } };
}

export const DELETED_TOOLS = [
  { name: "list_deleted", handler: listDeleted, usesDeleted: true,
    description: "List tasks, stages, goals and matrices deleted in the last 30 days, newest first.",
    inputSchema: schema({}) },
  { name: "restore_deleted", handler: restoreDeleted, write: true, usesDeleted: true,
    description: "Restore one deleted item by its id from list_deleted. A matrix comes back with its tasks and goals; a goal re-links its tasks.",
    inputSchema: schema({ id: { type: "string" } }, ["id"]) },
];
