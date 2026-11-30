// Phone notification routes behind the password: the VAPID public key, device (un)subscribe, and a test push.
import { json, error, readJsonBody } from "./http.js";
import { pushToAllDevices } from "./notify.js";

const MAX_ENDPOINT_LENGTH = 2048;
const MAX_KEY_LENGTH = 256;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const TEST_MESSAGE = { title: "Quadrant notifications are on", body: "Reminders will show up like this.", url: "/" };

function isHttpsUrl(value) {
  if (typeof value !== "string" || value.length > MAX_ENDPOINT_LENGTH) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const isKey = value => typeof value === "string" && value.length <= MAX_KEY_LENGTH && BASE64URL_PATTERN.test(value);

// Accepts the browser's PushSubscription.toJSON() shape and keeps only what sending needs.
function parseSubscription(body) {
  if (!isHttpsUrl(body?.endpoint)) return null;
  if (!isKey(body.keys?.p256dh) || !isKey(body.keys?.auth)) return null;
  return { endpoint: body.endpoint, keys: { p256dh: body.keys.p256dh, auth: body.keys.auth } };
}

async function readBody(request) {
  const { body, status } = await readJsonBody(request);
  if (status === 413) return { response: error(413, "Body is larger than 1 MB") };
  if (status === 400) return { response: error(400, "Body is not valid JSON") };
  return { body };
}

async function subscribe(request, { store, now }) {
  const { body, response } = await readBody(request);
  if (response) return response;
  const subscription = parseSubscription(body);
  if (!subscription) return error(400, "Send {endpoint: https URL, keys: {p256dh, auth}} from PushSubscription.toJSON()");
  await store.saveSubscription(subscription, now());
  return json({ ok: true }, 201);
}

async function unsubscribe(request, { store }) {
  const { body, response } = await readBody(request);
  if (response) return response;
  if (typeof body?.endpoint !== "string") return error(400, "Send {endpoint} of the subscription to remove");
  await store.deleteSubscription(body.endpoint);
  return json({ ok: true });
}

async function sendTest({ store, vapid, push }) {
  if (!vapid) return error(503, "Phone notifications aren't set up on the server: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY");
  const { delivered, removed, devices } = await pushToAllDevices(store, push, TEST_MESSAGE);
  return json({ delivered, removed, devices });
}

const ROUTES = {
  "/api/push/key": { GET: (request, { vapid, emailConfigured }) => json({ publicKey: vapid?.publicKey ?? "", emailConfigured }) },
  "/api/push/subscribe": { POST: subscribe, DELETE: unsubscribe },
  "/api/push/test": { POST: (request, deps) => sendTest(deps) },
};

// deps: {store, vapid (or null), emailConfigured, push(subscription, payload), now()}
export function handlePushApi(request, pathname, deps) {
  const route = ROUTES[pathname];
  if (!route) return error(404, "Not found");
  const handler = route[request.method];
  if (!handler) return error(405, `Use ${Object.keys(route).join(" or ")}`);
  return handler(request, { now: Date.now, ...deps });
}
