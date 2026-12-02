import { test } from "node:test";
import assert from "node:assert/strict";
import { pushToAllDevices, reminderEmail, vapidFromEnv, emailFromEnv, createSenders } from "../../src/reminders/notify.js";
import { sendEmail } from "../../src/reminders/email.js";

const subscription = endpoint => ({ endpoint, keys: { p256dh: "p", auth: "a" } });

function fakeStore(endpoints) {
  const deleted = [];
  return { deleted, subscriptions: async () => endpoints.map(subscription), deleteSubscription: async e => { deleted.push(e); } };
}

const reminder = {
  taskId: "t1", channel: "email", dueKey: "k", title: "⏰ Send invoice", body: "Due at 17:00 · Work · Do first",
  text: "⏰ Send invoice is due at 17:00 (Work · Do first)",
  calendarLink: "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Send+invoice",
};

test("pushToAllDevices sends to every device and is ok if any accepted", async () => {
  const sent = [];
  const push = async (sub, payload) => { sent.push([sub.endpoint, payload]); return { ok: sub.endpoint === "https://a", gone: false }; };
  const result = await pushToAllDevices(fakeStore(["https://a", "https://b"]), push, { title: "T" });
  assert.deepEqual(sent.map(([endpoint]) => endpoint), ["https://a", "https://b"]);
  assert.deepEqual(result, { ok: true, delivered: 1, removed: 0, devices: 2 });
});

test("gone subscription is removed and the others still receive it", async () => {
  const store = fakeStore(["https://gone", "https://ok"]);
  const push = async sub => (sub.endpoint === "https://gone" ? { ok: false, gone: true } : { ok: true, gone: false });
  const result = await pushToAllDevices(store, push, {});
  assert.deepEqual(store.deleted, ["https://gone"]);
  assert.deepEqual(result, { ok: true, delivered: 1, removed: 1, devices: 2 });
});

test("a device that fails to answer counts as not delivered", async () => {
  const push = async () => { throw new Error("timeout"); };
  assert.deepEqual(await pushToAllDevices(fakeStore(["https://a"]), push, {}), { ok: false, delivered: 0, removed: 0, devices: 1 });
});

test("no devices means not delivered", async () => {
  assert.deepEqual(await pushToAllDevices(fakeStore([]), async () => ({ ok: true }), {}), { ok: false, delivered: 0, removed: 0, devices: 0 });
});

test("reminderEmail has the reminder, the Google Calendar link and the app link", () => {
  const { subject, text } = reminderEmail(reminder, "https://quadrant.example");
  assert.equal(subject, "⏰ Send invoice — Due at 17:00 · Work · Do first");
  assert.equal(text, "⏰ Send invoice is due at 17:00 (Work · Do first)\n\n"
    + `Add to Google Calendar: ${reminder.calendarLink}\nOpen Quadrant: https://quadrant.example`);
  assert.doesNotMatch(reminderEmail({ ...reminder, calendarLink: "" }, "https://q").text, /Google/);
});

test("vapidFromEnv needs both keys and a valid private JWK", () => {
  const env = { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: '{"kty":"EC","d":"x"}', APP_URL: "https://q" };
  assert.deepEqual(vapidFromEnv(env), { publicKey: "pub", privateJwk: { kty: "EC", d: "x" }, subject: "https://q" });
  assert.equal(vapidFromEnv({ ...env, VAPID_PRIVATE_KEY: undefined }), null);
  assert.equal(vapidFromEnv({ ...env, VAPID_PUBLIC_KEY: "" }), null);
  assert.equal(vapidFromEnv({ ...env, VAPID_PRIVATE_KEY: "not json" }), null);
});

test("emailFromEnv needs the Resend key and the address", () => {
  assert.deepEqual(emailFromEnv({ RESEND_API_KEY: "re_1", REMINDER_EMAIL: "me@x.com" }), { apiKey: "re_1", to: "me@x.com" });
  assert.equal(emailFromEnv({ RESEND_API_KEY: "re_1" }), null);
});

test("createSenders leaves out channels that are not set up", () => {
  const senders = createSenders({ env: {}, store: fakeStore([]), fetchFn: fetch });
  assert.deepEqual(senders, { phone: null, email: null });
});

test("email sender posts the reminder through Resend", async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push({ url, ...init }); return { ok: true, status: 200 }; };
  const env = { RESEND_API_KEY: "re_1", REMINDER_EMAIL: "me@x.com", APP_URL: "https://q" };
  const { email } = createSenders({ env, store: fakeStore([]), fetchFn });
  assert.deepEqual(await email(reminder), { ok: true, status: 200 });
  assert.equal(JSON.parse(calls[0].body).subject, "⏰ Send invoice — Due at 17:00 · Work · Do first");
});

test("sendEmail posts to Resend with the key and the onboarding sender", async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push({ url, ...init }); return { ok: false, status: 422 }; };
  const result = await sendEmail({ apiKey: "re_1", to: "me@x.com" }, { subject: "S", text: "T" }, fetchFn);
  assert.deepEqual(result, { ok: false, status: 422 });
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.Authorization, "Bearer re_1");
  assert.deepEqual(JSON.parse(calls[0].body), { from: "Quadrant <onboarding@resend.dev>", to: ["me@x.com"], subject: "S", text: "T" });
});
