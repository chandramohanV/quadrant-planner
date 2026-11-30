// One reminder run (every 5 minutes by cron): send what is due on each channel and record what went out.
import { dueReminders } from "./reminders.js";

const KEEP_SENT_MS = 7 * 24 * 3600 * 1000;

async function deliver(reminder, sender) {
  try {
    const result = await sender(reminder);
    return result.ok ? { ok: true } : { ok: false, reason: "not sent" };
  } catch (err) {
    return { ok: false, reason: `not sent: ${err.message}` };
  }
}

// Failed sends are not recorded, so the next run retries them until the reminder's catch-up window closes.
export async function runReminders({ store, senders, now, timeZone, log }) {
  const [state, sentKeys] = await Promise.all([store.loadState(), store.sentKeys()]);
  const summary = { sent: 0, failed: 0, skipped: 0 };
  for (const reminder of dueReminders(state, sentKeys, now, timeZone)) {
    const label = `${reminder.channel} reminder for task ${reminder.taskId} (${reminder.dueKey})`;
    const sender = senders[reminder.channel];
    if (!sender) {
      summary.skipped += 1;
      log(`${label} skipped: ${reminder.channel} is not set up`);
      continue;
    }
    const outcome = await deliver(reminder, sender);
    if (outcome.ok) {
      await store.recordSent(reminder.taskId, reminder.channel, reminder.dueKey, now);
      summary.sent += 1;
      log(`${label} sent`);
    } else {
      summary.failed += 1;
      log(`${label} ${outcome.reason}`);
    }
  }
  await store.pruneSent(now - KEEP_SENT_MS);
  return summary;
}
