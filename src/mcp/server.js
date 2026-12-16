// MCP over stateless Streamable HTTP: JSON-RPC in, one JSON response out. Writes save with the loaded revision.
import { TOOLS, runTool } from "./tools.js";
import { todayIn } from "../shared/dates.js";
import { validateState } from "../state/validate.js";

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "quadrant", version: "1.0.0" };
const MAX_SAVE_ATTEMPTS = 3;
const ERR = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602 };
const PUBLIC_TOOLS = TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
const WRITE_TOOLS = new Set(TOOLS.filter(t => t.write).map(t => t.name));
const DELETED_TOOLS = new Set(TOOLS.filter(t => t.usesDeleted).map(t => t.name));

const reply = body => Response.json(body, { headers: { "Cache-Control": "no-store" } });
const rpcResult = (id, result) => reply({ jsonrpc: "2.0", id, result });
const rpcError = (id, code, message) => reply({ jsonrpc: "2.0", id, error: { code, message } });

const toolSuccess = payload => ({ content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], isError: false });
const toolFailure = message => ({ content: [{ type: "text", text: message }], isError: true });

function initialize(params) {
  const requested = params?.protocolVersion;
  return {
    protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
    capabilities: { tools: {} },
    serverInfo: SERVER_INFO,
    instructions: "Quadrant is an Eisenhower-matrix planner. Use list_tasks (it returns today's date) before working out deadlines.",
  };
}

const toolContext = (state, deps, deleted) => ({
  state: { boards: state.boards, tasks: state.tasks, goals: state.goals, personas: state.personas },
  deleted,
  today: todayIn(deps.timeZone, deps.now()),
  newId: deps.newId,
  now: deps.now().getTime(),
  timeZone: deps.timeZone,
});

// Only the Recently deleted tools need its entries, so other calls skip that read.
const loadDeleted = (name, deps) => (DELETED_TOOLS.has(name) ? deps.store.listDeleted() : []);

async function readTool(name, args, deps) {
  const [loaded, deleted] = await Promise.all([deps.store.load(), loadDeleted(name, deps)]);
  const outcome = runTool(name, args, toolContext(loaded, deps, deleted));
  return outcome.ok ? toolSuccess(outcome.result) : toolFailure(outcome.error);
}

// Re-applies the change on fresh data after a conflict, so edits made elsewhere in between are kept.
async function writeTool(name, args, deps) {
  for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt++) {
    const [loaded, deleted] = await Promise.all([deps.store.load(), loadDeleted(name, deps)]);
    const outcome = runTool(name, args, toolContext(loaded, deps, deleted));
    if (!outcome.ok) return toolFailure(outcome.error);
    const valid = validateState(outcome.state);
    if (!valid.ok) return toolFailure(`That change would leave invalid data: ${valid.error}`);
    const saved = await deps.store.save(valid.state, loaded.rev);
    if (saved.ok) return toolSuccess(outcome.result);
  }
  return toolFailure("Quadrant changed several times while saving; try again");
}

async function callTool(id, params, deps) {
  if (typeof params?.name !== "string") return rpcError(id, ERR.invalidParams, "tools/call needs a tool name");
  const run = WRITE_TOOLS.has(params.name) ? writeTool : readTool;
  return rpcResult(id, await run(params.name, params.arguments ?? {}, deps));
}

async function dispatch(message, deps) {
  const { id, method, params } = message;
  if (method === "initialize") return rpcResult(id, initialize(params));
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") return rpcResult(id, { tools: PUBLIC_TOOLS });
  if (method === "tools/call") return callTool(id, params, deps);
  return rpcError(id, ERR.methodNotFound, `Method "${method}" is not supported`);
}

export async function handleMcp(request, deps) {
  if (request.method !== "POST") return new Response("Use POST", { status: 405, headers: { Allow: "POST" } });
  let message;
  try {
    message = JSON.parse(await request.text());
  } catch {
    return rpcError(null, ERR.parse, "Body is not valid JSON");
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return rpcError(null, ERR.invalidRequest, "Send one JSON-RPC message per request");
  }
  // Notifications and client responses carry no id and need no answer.
  if (message.id === undefined) return new Response(null, { status: 202 });
  return dispatch(message, deps);
}
