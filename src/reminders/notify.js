// Delivers reminders: web push to every subscribed device and email through Resend, each only when configured.
import { sendPush } from "./webpush.js";
import { sendEmail } from "./email.js";

const APP_PATH = "/";

export function vapidFromEnv(env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  try {
    return { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(env.VAPID_PRIVATE_KEY), subject: env.APP_URL };
  } catch {
    return null;
  }
}

export function emailFromEnv(env) {
  return env.RESEND_API_KEY && env.REMINDER_EMAIL ? { apiKey: env.RESEND_API_KEY, to: env.REMINDER_EMAIL } : null;
}

export const createPusher = (vapid, fetchFn) => (subscription, payload) => sendPush(subscription, payload, vapid, fetchFn);

async function tryPush(push, subscription, payload) {
  try {
    return await push(subscription, payload);
  } catch {
    return { ok: false, gone: false };
  }
}

// Browsers that dropped a subscription for good are forgotten, so they aren't retried every run.
export async function pushToAllDevices(store, push, payload) {
  const subscriptions = await store.subscriptions();
  const results = await Promise.all(subscriptions.map(sub => tryPush(push, sub, payload)));
  const gone = subscriptions.filter((sub, i) => results[i].gone);
  await Promise.all(gone.map(sub => store.deleteSubscription(sub.endpoint)));
  const delivered = results.filter(r => r.ok).length;
  return { ok: delivered > 0, delivered, removed: gone.length, devices: subscriptions.length };
}

export function reminderEmail(reminder, appUrl) {
  const lines = [reminder.text, ""];
  if (reminder.calendarLink) lines.push(`Add to Google Calendar: ${reminder.calendarLink}`);
  lines.push(`Open Quadrant: ${appUrl}`);
  return { subject: `${reminder.title} — ${reminder.body}`, text: lines.join("\n") };
}

// A channel that isn't set up is null, so the scheduler can skip and log it.
export function createSenders({ env, store, fetchFn }) {
  const vapid = vapidFromEnv(env);
  const email = emailFromEnv(env);
  const push = vapid ? createPusher(vapid, fetchFn) : null;
  return {
    phone: push && (reminder => pushToAllDevices(store, push, { title: reminder.title, body: reminder.body, url: APP_PATH })),
    email: email && (reminder => sendEmail(email, reminderEmail(reminder, env.APP_URL), fetchFn)),
  };
}
