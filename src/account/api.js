// Owner account routes: first-run setup, sign-in and sign-out, password change, and access tokens for AI assistants.
import { json, error, readJsonRequest } from "../shared/http.js";
import { hashPassword, verifyPassword, secretsEqual } from "./passwords.js";

const MIN_PASSWORD_LENGTH = 10;
// Long enough for any passphrase; stops huge bodies from making every sign-in attempt expensive.
const MAX_PASSWORD_LENGTH = 1024;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const MINUTE_MS = 60 * 1000;
const APP_SESSION_MS = 365 * 24 * 60 * MINUTE_MS;
const MAX_LABEL_LENGTH = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_PATH = /^\/api\/account\/tokens\/([A-Za-z0-9]+)$/;
const WRONG_CREDENTIALS = "Wrong email or password";

export const PUBLIC_ACCOUNT_PATHS = new Set(["/api/account/status", "/api/account/setup", "/api/account/login"]);

const normalizeEmail = value => (typeof value === "string" ? value.trim().toLowerCase() : "");
function passwordProblem(value) {
  if (typeof value !== "string" || value.length < MIN_PASSWORD_LENGTH) return `Use a password of at least ${MIN_PASSWORD_LENGTH} characters`;
  if (value.length > MAX_PASSWORD_LENGTH) return `Use a password of at most ${MAX_PASSWORD_LENGTH} characters`;
  return null;
}
const isCheckablePassword = value => typeof value === "string" && value.length <= MAX_PASSWORD_LENGTH;

// Checked when the email is wrong, so a wrong email takes as long as a wrong password and can't be told apart.
let decoyRecord = null;
async function decoy() {
  decoyRecord ??= await hashPassword("decoy password, never matches a real sign-in");
  return decoyRecord;
}

async function signInDevice(store, now) {
  const { token } = await store.createSession({ kind: "app", label: "Signed-in device", expires: now + APP_SESSION_MS }, now);
  return token;
}

async function status(request, { store }) {
  return json({ setupNeeded: !(await store.getAccount()) });
}

async function setup(request, { store, setupKey, now }) {
  if (!setupKey) return error(503, "Set the APP_PASSWORD secret on the Worker; it is the setup key for the first sign-in");
  const { body, response } = await readJsonRequest(request);
  if (response) return response;
  if (await store.getAccount()) return error(409, "The account is already set up. Sign in instead.");
  if (!(await secretsEqual(body?.setupKey, setupKey))) return error(403, "Wrong setup key. It is the app's old shared password (APP_PASSWORD).");
  const email = normalizeEmail(body.email);
  if (!EMAIL_PATTERN.test(email)) return error(400, "Enter a valid email address");
  const problem = passwordProblem(body.password);
  if (problem) return error(400, problem);
  const created = await store.createAccount({ email, ...await hashPassword(body.password) }, now());
  if (!created) return error(409, "The account is already set up. Sign in instead.");
  return json({ token: await signInDevice(store, now()) }, 201);
}

async function login(request, { store, now }) {
  const { body, response } = await readJsonRequest(request);
  if (response) return response;
  const account = await store.getAccount();
  if (!account) return error(409, "Set up your account first");
  if (account.lockedUntil > now()) {
    const minutes = Math.ceil((account.lockedUntil - now()) / MINUTE_MS);
    return error(429, `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
  const isRightEmail = normalizeEmail(body?.email) === account.email;
  const isRightPassword = isCheckablePassword(body?.password)
    && await verifyPassword(body.password, isRightEmail ? account : await decoy());
  const matches = isRightEmail && isRightPassword;
  if (!matches) {
    const failures = account.failedLogins + 1;
    const isLocked = failures >= MAX_FAILED_LOGINS;
    await store.setLoginFailures(isLocked ? 0 : failures, isLocked ? now() + LOCK_MINUTES * MINUTE_MS : 0);
    return error(isLocked ? 429 : 401, isLocked ? `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.` : WRONG_CREDENTIALS);
  }
  if (account.failedLogins) await store.setLoginFailures(0, 0);
  return json({ token: await signInDevice(store, now()) });
}

async function logout(request, { store, session }) {
  await store.deleteSession(session.tokenHash);
  return json({ ok: true });
}

async function accountInfo(request, { store }) {
  const [account, tokens] = await Promise.all([store.getAccount(), store.listTokens()]);
  return json({ email: account.email, tokens });
}

async function changePassword(request, { store, session }) {
  const { body, response } = await readJsonRequest(request);
  if (response) return response;
  const account = await store.getAccount();
  if (!isCheckablePassword(body?.current) || !(await verifyPassword(body.current, account))) return error(403, "Your current password is wrong");
  const problem = passwordProblem(body.next);
  if (problem) return error(400, problem);
  await store.setPassword(await hashPassword(body.next));
  await store.deleteOtherAppSessions(session.tokenHash);
  return json({ ok: true });
}

async function createToken(request, { store, now }) {
  const { body, response } = await readJsonRequest(request);
  if (response) return response;
  const label = typeof body?.label === "string" ? body.label.trim().slice(0, MAX_LABEL_LENGTH) : "";
  if (!label) return error(400, "Name the token after where you'll use it, for example Claude Code");
  const { token, id } = await store.createSession({ kind: "token", label, expires: null }, now());
  return json({ token, id, label }, 201);
}

async function revokeToken(id, { store }) {
  return (await store.deleteToken(id)) ? json({ ok: true }) : error(404, "No access token with that id");
}

const ROUTES = {
  "/api/account/status": { GET: status },
  "/api/account/setup": { POST: setup },
  "/api/account/login": { POST: login },
  "/api/account/logout": { POST: logout },
  "/api/account": { GET: accountInfo },
  "/api/account/password": { POST: changePassword },
  "/api/account/tokens": { POST: createToken },
};

function routeFor(pathname) {
  const tokenMatch = TOKEN_PATH.exec(pathname);
  if (tokenMatch) return { DELETE: (request, deps) => revokeToken(tokenMatch[1], deps) };
  return ROUTES[pathname];
}

// deps: {store, setupKey, now(), session (null when signed out)}.
export function handleAccountApi(request, pathname, deps) {
  const route = routeFor(pathname);
  if (!route) return error(404, "Not found");
  const handler = route[request.method];
  if (!handler) return error(405, `Use ${Object.keys(route).join(" or ")}`);
  if (!PUBLIC_ACCOUNT_PATHS.has(pathname) && !deps.session) return error(401, "Sign in first");
  return handler(request, deps);
}
