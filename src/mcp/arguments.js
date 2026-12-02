// Shared pieces for MCP tools: input errors the AI can read, argument checks, name lookups and schema helpers.

// Expected input problems; runTool turns them into tool errors the AI can read and correct.
export class ToolInputError extends Error {}
export const fail = message => { throw new ToolInputError(message); };

export function requireText(value, field) {
  if (typeof value !== "string" || !value.trim()) fail(`${field} must be a non-empty string`);
  return value.trim();
}

// Finds an item by id, or by its name compared without case, failing with the choices when it's ambiguous or missing.
function resolveByName(items, ref, nameOf, { one, many, hint }) {
  const byId = items.find(item => item.id === ref);
  if (byId) return byId;
  const wanted = String(ref).trim().toLowerCase();
  const matches = items.filter(item => nameOf(item).trim().toLowerCase() === wanted);
  if (matches.length === 1) return matches[0];
  const listed = list => list.map(item => `${nameOf(item)} (${item.id})`).join(", ");
  if (matches.length > 1) fail(`"${ref}" matches several ${many}; use an id: ${listed(matches)}`);
  return fail(items.length ? `No ${one} "${ref}". Available: ${listed(items)}` : `No ${one} "${ref}". ${hint}`);
}

export const resolveMatrix = (boards, ref) => resolveByName(boards, ref, b => b.name, { one: "matrix", many: "matrices", hint: "Create one with add_matrix." });
export const resolveGoal = (goals, ref) => resolveByName(goals, ref, g => g.title, { one: "goal", many: "goals", hint: "Create one with add_goal." });

export const schema = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
export const matrixRef = { type: "string", description: "Matrix name (case-insensitive) or id" };
export const statusField = { type: "string", enum: ["open", "done", "all"], description: "Default open" };
