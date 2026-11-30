// Worker entry point: /api/state, /api/push and the /mcp server behind the password, everything else from static
// assets, and the cron that sends reminders.
import { isAuthorized } from "./auth.js";
import { validateState, loadState, saveState } from "./state.js";
import { handleMcp } from "./mcp.js";
import { json, error, readJsonBody } from "./http.js";
import { handlePushApi } from "./push-api.js";
import { createReminderStore } from "./reminder-store.js";
import { createSenders, createPusher, vapidFromEnv, emailFromEnv } from "./notify.js";
import { runReminders } from "./scheduler.js";

const STATE_PATH = "/api/state";
const PUSH_PREFIX = "/api/push/";
const MCP_PATH = "/mcp";
const DEFAULT_TIME_ZONE = "UTC";
const WELL_KNOWN_PREFIX = "/.well-known/";

// Same base-36 shape as the app's uid(), so ids from either side look alike.
const createId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const isProtected = pathname => pathname.startsWith("/api/") || pathname === MCP_PATH;
const timeZoneOf = env => env.TIME_ZONE ?? DEFAULT_TIME_ZONE;

// The client sends the revision its edits are based on; anything else means it skipped loading first.
function expectedRevision(request) {
  const header = request.headers.get("If-Match") ?? "";
  return /^\d+$/.test(header) ? Number(header) : null;
}

async function putState(request, db) {
  const expectedRev = expectedRevision(request);
  if (expectedRev === null) return error(428, "Send the If-Match revision you loaded");
  const { body, status } = await readJsonBody(request);
  if (status === 413) return error(413, "Data is larger than 1 MB");
  if (status === 400) return error(400, "Body is not valid JSON");
  const result = validateState(body);
  if (!result.ok) return error(400, result.error);
  const saved = await saveState(db, result.state, expectedRev);
  if (!saved.ok) return json({ error: "Changed on another device; load again", rev: saved.rev }, 409);
  return json({ rev: saved.rev });
}

function mcpDeps(env) {
  return {
    store: { load: () => loadState(env.DB), save: (state, rev) => saveState(env.DB, state, rev) },
    timeZone: timeZoneOf(env),
    now: () => new Date(),
    newId: createId,
  };
}

function pushDeps(env) {
  const vapid = vapidFromEnv(env);
  return {
    store: createReminderStore(env.DB),
    vapid,
    emailConfigured: emailFromEnv(env) !== null,
    push: vapid && createPusher(vapid, fetch),
  };
}

async function handleApi(request, env, pathname) {
  if (pathname.startsWith(PUSH_PREFIX)) return handlePushApi(request, pathname, pushDeps(env));
  if (pathname !== STATE_PATH) return error(404, "Not found");
  if (request.method === "GET") return json(await loadState(env.DB));
  if (request.method === "PUT") return putState(request, env.DB);
  return error(405, "Use GET or PUT");
}

function sendDueReminders(env, now) {
  const store = createReminderStore(env.DB);
  return runReminders({
    store, senders: createSenders({ env, store, fetchFn: fetch }), now, timeZone: timeZoneOf(env), log: console.log,
  });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    // MCP clients probe these for OAuth after a 401; a 404 tells them there is no sign-in flow (the app page would confuse them).
    if (pathname.startsWith(WELL_KNOWN_PREFIX)) return error(404, "Not found");
    if (!isProtected(pathname)) return env.ASSETS.fetch(request);
    if (!(await isAuthorized(request, env.APP_PASSWORD))) return error(401, "Wrong or missing password");
    if (pathname === MCP_PATH) return handleMcp(request, mcpDeps(env));
    return handleApi(request, env, pathname);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(sendDueReminders(env, controller.scheduledTime));
  },
};
