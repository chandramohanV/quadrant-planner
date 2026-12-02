// All MCP tools (matrix, goal and Recently deleted tools) and running one by name with checked arguments.
import { ToolInputError, fail } from "./arguments.js";
import { MATRIX_TOOLS } from "./matrix-tools.js";
import { GOAL_TOOLS } from "./goal-tools.js";
import { DELETED_TOOLS } from "./deleted-tools.js";

const DEFINITIONS = [...MATRIX_TOOLS, ...GOAL_TOOLS, ...DELETED_TOOLS];

export const TOOLS = DEFINITIONS.map(({ name, description, inputSchema, write = false, usesDeleted = false }) =>
  ({ name, description, inputSchema, write, usesDeleted }));
const DEFINITIONS_BY_NAME = new Map(DEFINITIONS.map(d => [d.name, d]));

// Models sometimes send null for options they don't use, or misname a field; a misnamed field
// must fail loudly, or a deadline sent as "deadline" would be dropped while the call reports success.
function cleanArguments(args, definition) {
  if (args !== undefined && args !== null && (typeof args !== "object" || Array.isArray(args))) fail("arguments must be an object");
  const given = Object.fromEntries(Object.entries(args ?? {}).filter(([, value]) => value !== null));
  const allowed = Object.keys(definition.inputSchema.properties);
  const unknown = Object.keys(given).filter(key => !allowed.includes(key));
  if (unknown.length) fail(`Unknown argument(s) ${unknown.join(", ")} for ${definition.name}. Allowed: ${allowed.join(", ") || "none"}`);
  return given;
}

export function runTool(name, args, ctx) {
  const definition = DEFINITIONS_BY_NAME.get(name);
  if (!definition) return { ok: false, error: `Unknown tool "${name}"` };
  try {
    return { ok: true, ...definition.handler(cleanArguments(args, definition), ctx) };
  } catch (err) {
    if (err instanceof ToolInputError) return { ok: false, error: err.message };
    throw err;
  }
}
