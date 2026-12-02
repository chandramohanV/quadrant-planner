// Worker entry point: the account routes, /api/state, /api/push, /api/backups, /api/deleted and the /mcp server behind sign-in,
// everything else from static assets, and the crons for reminders and daily backups.
import { authenticate } from "./account/auth.js";
import { secretsEqual } from "./account/passwords.js";
import { createAccountStore } from "./account/store.js";
import { handleAccountApi } from "./account/api.js";
import { writeDailyBackup } from "./backups/backup.js";
import { handleBackupApi } from "./backups/api.js";
import { validateState } from "./state/validate.js";
import { loadState, saveState } from "./state/store.js";
import { listDeleted, purgeDeleted, KEEP_DELETED_MS } from "./deleted/store.js";
import { handleDeletedApi } from "./deleted/api.js";
import { handleMcp } from "./mcp/server.js";
import { json, error, readJsonBody } from "./shared/http.js";
import { handlePushApi } from "./reminders/push-api.js";
import { createReminderStore } from "./reminders/store.js";
import { createSenders, createPusher, vapidFromEnv, emailFromEnv } from "./reminders/notify.js";
import { runReminders } from "./reminders/scheduler.js";

const STATE_PATH = "/api/state";
const PUSH_PREFIX = "/api/push/";
const ACCOUNT_PATH = "/api/account";
const BACKUPS_PATH = "/api/backups";
const DELETED_PATH = "/api/deleted";
const BACKUP_CRON = "0 3 * * *";
const BEARER_PREFIX = "Bearer ";
const MCP_PATH = "/mcp";
const DEFAULT_TIME_ZONE = "UTC";
const WELL_KNOWN_PREFIX = "/.well-known/";

// Same base-36 shape as the app's uid(), so ids from either side look alike.
const createId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const isProtected = pathname => pathname.startsWith("/api/") || pathname === MCP_PATH;
const timeZoneOf = env => env.TIME_ZONE ?? DEFAULT_TIME_ZONE;
const isUnder = (pathname, base) => pathname === base || pathname.startsWith(`${base}/`);

// Until the owner sets up their account, the old shared password (APP_PASSWORD) still works, so existing devices
// and MCP connections keep running; once the account exists only sessions and access tokens do.
async function isSharedPasswordBeforeSetup(request, env, accounts) {
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith(BEARER_PREFIX) || await accounts.getAccount()) return false;
  return secretsEqual(header.slice(BEARER_PREFIX.length), env.APP_PASSWORD);
}

async function isSignedIn(request, env, accounts) {
  return Boolean(await authenticate(request, accounts, Date.now())) || isSharedPasswordBeforeSetup(request, env, accounts);
}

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
    store: { load: () => loadState(env.DB), save: (state, rev) => saveState(env.DB, state, rev), listDeleted: () => listDeleted(env.DB) },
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
  if (isUnder(pathname, BACKUPS_PATH)) return handleBackupApi(request, pathname, { bucket: env.BACKUPS });
  if (isUnder(pathname, DELETED_PATH)) return handleDeletedApi(request, pathname, { db: env.DB, now: Date.now });
  if (pathname !== STATE_PATH) return error(404, "Not found");
  if (request.method === "GET") return json(await loadState(env.DB));
  if (request.method === "PUT") return putState(request, env.DB);
  return error(405, "Use GET or PUT");
}

async function backUp(env, now) {
  if (!env.BACKUPS) {
    console.log("Daily backup skipped: no BACKUPS bucket is bound in wrangler.jsonc");
    return;
  }
  const { date, deleted } = await writeDailyBackup({ store: { loadState: () => loadState(env.DB) }, bucket: env.BACKUPS, now, timeZone: timeZoneOf(env) });
  console.log(`Daily backup ${date} saved${deleted.length ? `; removed ${deleted.join(", ")}` : ""}`);
}

// The daily job: forget Recently deleted entries past their 30 days, then back up.
async function runDaily(env, now) {
  await purgeDeleted(env.DB, now - KEEP_DELETED_MS);
  await backUp(env, now);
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
    const accounts = createAccountStore(env.DB);
    if (isUnder(pathname, ACCOUNT_PATH)) {
      const session = await authenticate(request, accounts, Date.now());
      return handleAccountApi(request, pathname, { store: accounts, setupKey: env.APP_PASSWORD, now: Date.now, session });
    }
    if (!(await isSignedIn(request, env, accounts))) return error(401, "Sign in first");
    if (pathname === MCP_PATH) return handleMcp(request, mcpDeps(env));
    return handleApi(request, env, pathname);
  },

  async scheduled(controller, env, ctx) {
    const job = controller.cron === BACKUP_CRON ? runDaily : sendDueReminders;
    ctx.waitUntil(job(env, controller.scheduledTime));
  },
};
