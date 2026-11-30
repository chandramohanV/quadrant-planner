# Quadrant reminders: design

## Intent
Get reminded before a task's deadline, by **phone notification** and/or **email**, chosen per task, with a one-tap
**Add to Google Calendar** option. Reminders can be set from the app and through the MCP server. The owner uses an
iPhone and Google Calendar and has no domain name.

## Goals
- Per task: remind by Phone and/or Email, and when: at the deadline, 15 minutes before, 1 hour before (default) or
  1 day before.
- A task with a date but no time counts as due at 09:00 local time.
- Each reminder fires once per deadline. Changing the date, time or "when" re-arms it. Done tasks never remind.
- If the reminder moment was missed (outage), it still sends once, worded "is now overdue", up to 24 hours after the
  deadline.
- The Worker checks every 5 minutes, so reminders may arrive up to 5 minutes late.
- Text: "⏰ Send invoice is due at 17:00 (Work · Do first)". Tapping the notification opens the app.
- MCP: `add_task` and `update_task` take `remind_by` (`["phone","email"]`) and `remind_before` (0/15/60/1440 minutes).
  Task output includes `remind_by`, `remind_before` and `calendar_link`.
- An **Add to Google Calendar** link for every task with a deadline, in the app (exists) and in MCP output (new).

## Non-goals
- Automatic Google Calendar sync and subscribed calendar feeds (the owner chose one-tap links).
- Repeating reminders, snooze, several reminders per task.
- SMS, other notification apps, and sending to anyone except the owner.

## Constraints
- iPhone web push needs iOS 16.4+ and the app opened from the **home screen** (Share → Add to Home Screen).
  Permission must be requested from a tap inside that app.
- Without a domain, email goes through Resend's `onboarding@resend.dev` sender. That sender can only deliver to the
  email address of the Resend account itself, which is fine for one owner.
- No runtime npm dependencies (project rule).
- Saves use the revision check. Background reminder bookkeeping must **not** bump the revision, or every reminder
  would make the app refuse the owner's next edit.

## Approaches considered
- **A. Hand-written Web Push (VAPID + RFC 8291 encryption) with WebCrypto (chosen).** No dependencies, no third party
  sees task titles. Tested against the RFC 8291 example vectors.
- B. A Workers web-push library. Rejected: the first dependency, and it would hold the push keys.
- C. ntfy or Pushover. Rejected: notifications wouldn't come from Quadrant, it needs an extra app, and Pushover is
  paid.
- Calendar: **one-tap link (chosen)**. Rejected: Google API sync (Cloud project, OAuth, "unverified app" warning) and
  subscription feeds (Google refreshes every 8–24 h).

## Design

**Data.** Tasks gain `remindBy: string[]` (subset of `["phone","email"]`, default `[]`) and `remindBefore: number`
(one of `0, 15, 60, 1440`, default `60`).
- Both are **optional** in `validateState` and in the client's `normalizeData`, with those defaults. An older cached
  app that doesn't send them keeps working.
- Migration `0003_reminders.sql`:
  - `tasks` gains `remind_by TEXT NOT NULL DEFAULT ''` (comma-joined) and `remind_before INTEGER NOT NULL DEFAULT 60`.
  - New table `push_subscriptions(endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, created INTEGER)`.
  - New table `reminders_sent(task_id TEXT, channel TEXT, due_key TEXT, sent_at INTEGER, PRIMARY KEY(task_id, channel, due_key))`.
- `due_key` = `"<date>T<time or 09:00>/<remindBefore>"`. A new key means the reminder is re-armed. These tables sit
  outside the revisioned state, so writing them doesn't bump `meta.rev`.

**Scheduler.** `wrangler.jsonc` gets `triggers.crons: ["*/5 * * * *"]`, and the Worker exports `scheduled()`. On each
run:
1. Load the state.
2. For every open task with a date and a non-empty `remindBy`, compute the deadline instant from the date, the time
   (or 09:00) and `TIME_ZONE`, with correct DST. Subtract `remindBefore` to get `fireAt`.
3. If `now ≥ fireAt` and `now ≤ deadline + 24h`, then for each channel with no `reminders_sent` row, send and record
   a row on success. Failures are logged and retried on the next run.

The reminder logic is a pure function `dueReminders(state, sentKeys, now, timeZone)`. Senders and storage are injected.

**Phone push.**
- VAPID key pair: a script `npm run vapid` (Node WebCrypto) prints a new pair. The private key is stored as the
  secret `VAPID_PRIVATE_KEY` (JWK). The public key goes in `vars.VAPID_PUBLIC_KEY`. The subject is the app's https
  URL.
- `src/webpush.js`:
  - an ES256 JWT for VAPID
  - RFC 8291 `aes128gcm` encryption (ECDH P-256, HKDF-SHA256, AES-128-GCM)
  - a POST to the subscription endpoint with `TTL: 86400`, `Urgency: high`, `Content-Encoding: aes128gcm` and
    `Authorization: vapid t=…, k=…`
  - a 404 or 410 deletes the subscription
- API, behind the password:
  - `GET /api/push/key`
  - `POST /api/push/subscribe` (`{endpoint, keys:{p256dh, auth}}`)
  - `DELETE /api/push/subscribe` (`{endpoint}`)
  - `POST /api/push/test` sends "Quadrant notifications are on" to every subscription
- Service worker: `push` shows a notification with title, body and `data.url`. `notificationclick` focuses an open
  window or opens the app.
- App menu: **🔔 Notifications on this device**. It shows the state:
  - not supported here: on iPhone, tells you to add Quadrant to the home screen first
  - off: "Turn on"
  - on: "Send test" and "Turn off"

**Email.** Resend REST `POST https://api.resend.com/emails`:
- from `Quadrant <onboarding@resend.dev>`
- to the secret `REMINDER_EMAIL`, with the key in the secret `RESEND_API_KEY`
- plain-text body with the task, deadline, matrix and quadrant, plus the app link

If either secret is missing, email reminders are skipped and logged. The app shows "Email not set up" next to the
Email tick box (`GET /api/push/key` also reports whether email is configured).

**App editor.** Under the date and time fields, "Remind me" shows [Phone] [Email] toggles and a "When" select. Both
are disabled until a date is set. The existing Google Calendar button stays.

**Calendar link.** The Google template URL builder (`action=TEMPLATE`, `text`, `dates` local start/end, `ctz`,
`details`) moves to shared server code for MCP output. It must match the app's existing `gcalUrl` result.

**Files.**
- `src/reminders.js`: pure scheduling plus time-zone conversion.
- `src/webpush.js`: crypto and sending.
- `src/email.js`: Resend.
- `src/push-api.js`: subscription routes.
- `src/worker.js`: gains `scheduled` and the routes.
- `src/state.js`, `src/tools.js`, `public/sync.js`, `public/index.html` and `public/sw.js` change.
- Migration `0003`.
- Tests:
  - RFC 8291 vector
  - VAPID JWT verifies with the public key
  - DST conversion
  - `dueReminders` cases
  - scheduler with fakes
  - API routes
  - MCP reminder fields
  - browser check of the editor and menu

**Deploy and owner setup.**
1. Apply the migration remotely, generate the VAPID keys, set the `VAPID_PRIVATE_KEY` secret, and deploy.
2. The owner, once:
   - creates a free Resend account and runs `wrangler secret put RESEND_API_KEY` and
     `wrangler secret put REMINDER_EMAIL`
   - on the iPhone, adds Quadrant to the home screen, opens it from there, taps 🔔 → Turn on, then Send test

Real delivery to the iPhone and the inbox can only be confirmed by the owner.

## Left to the builder
UI copy and styling, notification icon, log wording, the exact SQL for the scheduler queries.

## Additions decided while building (2026-11-30)
- **Exact reminder time.** Tasks gain `remindAt` (`"YYYY-MM-DDTHH:MM"` local, default `""`, migration `0004`). When
  set it replaces the lead time and works without a deadline (text: "⏰ Reminder: <title> (…)"). Its `due_key` is
  `at:<remindAt>`. The editor's "When" select gains "At a specific time…"; MCP gains `remind_at`.
- **Quadrant defaults.** New tasks get reminders from their quadrant: Do first phone+email 1 h before, Schedule email
  1 day before, Delegate email at the deadline, Eliminate none. Moving a task applies the new quadrant's defaults only
  if its reminders still equal the old quadrant's defaults (`followQuadrant`, in `src/state.js` and mirrored in
  `public/sync.js`). This replaces the earlier default of no reminder.
- **Google.** Still the one-tap link; reminder emails now include it.
