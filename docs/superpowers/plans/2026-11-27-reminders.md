# Quadrant Reminders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-task phone (web push) and email reminders before a deadline, plus Google Calendar links in MCP output.

**Architecture:**
- Tasks gain `remindBy` and `remindBefore`.
- A 5-minute cron runs the pure `dueReminders()` against the state and the `reminders_sent` table, then calls injected
  senders: web push (hand-written VAPID and RFC 8291 code) and email (Resend).
- Push subscriptions live in D1 outside the revisioned state.

**Tech Stack:** Cloudflare Workers (cron triggers, D1, WebCrypto), plain ES modules, `node --test`, headless Chrome for
the UI check.

**Spec:** `docs/superpowers/specs/2026-11-27-reminders-design.md`

## Global Constraints
- No runtime npm dependencies.
- Allowed `remindBefore` values: `0, 15, 60, 1440`. Default `60`. Allowed channels: `"phone"`, `"email"`. Default `[]`.
- Date-only deadline time: `09:00`. Catch-up window: 24 h after the deadline.
- `due_key` format: `"<date>T<time|09:00>/<remindBefore>"`.
- Cron: `"*/5 * * * *"`.
- Reminder bookkeeping and push subscriptions never touch `meta.rev`.
- Every push must show a notification (iOS revokes permission otherwise).
- Message: `⏰ <title> is due at <HH:MM>` (or `due today` for date-only), then ` (<matrix> · <quadrant name>)`. After
  the deadline it reads `⏰ <title> is now overdue (…)`.
- Secrets: `VAPID_PRIVATE_KEY` (JWK JSON), `RESEND_API_KEY`, `REMINDER_EMAIL`. Var: `VAPID_PUBLIC_KEY` (base64url
  raw P-256). VAPID subject: `https://quadrant-planner.component-marketplace.workers.dev`.

## Review Focus
1. DST transitions (last Sunday of March and of October in Europe/Amsterdam) → the deadline instant is correct.
   (Task 2 `zonedTimeToUtc handles DST`.)
2. A deadline edited after its reminder was sent → it fires again for the new deadline, not twice for the old one.
   (Task 2 `changed deadline re-arms`.)
3. A push endpoint answering 404 or 410 → the subscription is deleted and the other subscriptions still receive it.
   (Task 4 `gone subscription is removed`.)
4. Email secrets missing → email is skipped, push still sends, and nothing is recorded for email. (Task 4
   `email skipped when not configured`.)
5. A whole-state PUT from the app → existing reminder settings are kept (an older client omits them: defaults are
   applied, not an error). (Task 1 `validateState defaults missing reminder fields`.)

---

### Task 1: Reminder fields in data, sync and MCP tools
**Files:**
- Create `migrations/0003_reminders.sql`.
- Modify `src/state.js`, `public/sync.js` and `src/tools.js`.
- Add tests to `test/state.test.js`, `test/sync.test.js` and `test/tools.test.js`.

**Interfaces (produces):**
- Task objects carry `remindBy: string[]` and `remindBefore: number`.
- `loadState` maps `remind_by` (comma-joined) and `remind_before`. `saveState` writes them.
- MCP task view adds `remind_by`, `remind_before` and `calendar_link`.
- `googleCalendarLink(task, timeZone): string` is exported from `src/tools.js`. It returns `""` without a date. It
  uses `dates=YYYYMMDDTHHMMSS/…` local times plus `ctz`, or all-day `YYYYMMDD/YYYYMMDD+1` when there's no time. The
  duration is `dur`.
- `runTool` ctx gains `timeZone`, passed by `src/mcp.js`.

- [ ] Step 1: Failing tests:
  - `validateState defaults missing reminder fields`
  - `validateState rejects bad remindBy/remindBefore` (for example `["sms"]` or `30`)
  - `saveState writes remind columns`
  - `loadState maps remind columns`
  - `normalizeData keeps valid reminder fields and defaults the rest`
  - `add_task stores remind_by and remind_before`
  - `update_task changes reminders`
  - `add_task rejects remind_by sms`
  - `task view includes calendar_link` (exact URL for a timed task and for an all-day task)
- [ ] Step 2: `npm test` → FAIL.
- [ ] Step 3: Implement. The migration adds the columns and the two tables exactly as the spec says.
- [ ] Step 4: `npm test` → PASS.
- [ ] Step 5: Commit `feat: reminder fields on tasks and calendar links in MCP`.

### Task 2: Pure reminder scheduling
**Files:** Create `src/reminders.js` and `test/reminders.test.js`.

**Interfaces (produces):**
- `zonedTimeToUtc(date: "YYYY-MM-DD", time: "HH:MM", timeZone): number` returns epoch ms.
- `dueReminders(state, sentKeys: Set<string>, now: number, timeZone): Array<{taskId, channel, dueKey, title, body}>`.
  The `sentKeys` entries are `"<taskId>|<channel>|<dueKey>"`.

- [ ] Step 1: Failing tests:
  - `zonedTimeToUtc handles DST`: `2026-03-29 03:30` Amsterdam → `01:30Z`, and `2026-10-25 12:00` → `11:00Z`.
  - `fires at deadline minus lead`
  - `not before fireAt`
  - `date-only counts as 09:00`
  - `done tasks never fire`
  - `already-sent channel is skipped`
  - `changed deadline re-arms`
  - `overdue wording within 24h`
  - `nothing after 24h`
  - message text exactly as in Global Constraints
- [ ] Step 2: FAIL. Step 3: Implement (offset via `Intl.DateTimeFormat` parts, iterated twice for DST). Step 4: PASS.
- [ ] Step 5: Commit `feat: reminder scheduling`.

### Task 3: Web Push crypto
**Files:** Create `src/webpush.js`, `scripts/vapid.mjs` and `test/webpush.test.js`. In `package.json`, add the script
`"vapid": "node scripts/vapid.mjs"`.

**Interfaces (produces):**
- `encryptPayload(plaintext: Uint8Array, {p256dh, auth}, {salt?, localKeyPair?}): Promise<Uint8Array>` returns the
  aes128gcm body. The optional parameters exist for tests.
- `vapidAuthorization(endpoint, {publicKey, privateJwk, subject}, nowSeconds): Promise<string>` returns
  `vapid t=<jwt>, k=<publicKey>`. The `aud` is the endpoint's origin, and `exp` is now + 12 h.
- `sendPush(subscription, payloadObject, vapid, fetchFn): Promise<{ok:boolean, gone:boolean, status}>`.

- [ ] Step 1: Failing tests:
  - `encryptPayload matches the RFC 8291 example` (section 5 inputs give the exact body bytes)
  - `vapid JWT verifies with the public key and has aud/exp/sub`
  - `sendPush sends the required headers`
  - `sendPush reports gone on 404 and 410`
- [ ] Step 2: FAIL. Step 3: Implement. Step 4: PASS.
- [ ] Step 5: `scripts/vapid.mjs` prints `VAPID_PUBLIC_KEY=<b64url>` and `VAPID_PRIVATE_KEY=<jwk json>`. Run it once
  as a check.
- [ ] Step 6: Commit `feat: web push encryption and VAPID`.

### Task 4: Scheduler, email, push API, wiring
**Files:**
- Create `src/email.js`, `src/push-api.js` and `src/scheduler.js`.
- Modify `src/worker.js` (routes and `scheduled`) and `wrangler.jsonc` (crons, `VAPID_PUBLIC_KEY` var).
- Tests: `test/scheduler.test.js`, `test/push-api.test.js`, plus additions to `test/worker.test.js`.

**Interfaces:**
- `sendEmail({apiKey, to}, {subject, text}, fetchFn): Promise<{ok}>` posts to the Resend API.
- `runReminders({store, senders:{phone, email}, now, timeZone, log})`:
  - `store` has `loadState()`, `sentKeys()`, `recordSent(taskId, channel, dueKey, now)` and `subscriptions()`
  - `senders.phone(reminder)` returns `{ok}`. It fans out to every subscription and deletes gone ones.
  - `senders.email` is null when email isn't configured
- Push API routes, behind the existing password gate:
  - `GET /api/push/key` → `{publicKey, emailConfigured}`
  - `POST` and `DELETE /api/push/subscribe`
  - `POST /api/push/test`

- [ ] Step 1: Failing tests:
  - `records only successful sends`
  - `email skipped when not configured`
  - `gone subscription is removed`
  - `phone ok if any subscription accepted`
  - `subscribe stores and validates the body`
  - `unsubscribe deletes`
  - `key reports emailConfigured`
  - `test push sends to all`
  - `worker exports scheduled`
- [ ] Step 2: FAIL. Step 3: Implement. Step 4: PASS.
- [ ] Step 5: Commit `feat: reminder scheduler, email and push subscription API`.

### Task 5: App UI and service worker
**Files:** Modify `public/index.html` (editor "Remind me", 🔔 menu) and `public/sw.js` (`push` and
`notificationclick`, cache bump to `quadrant-v3`).

- [ ] Step 1: A browser check script (scratchpad) that is expected to FAIL first:
  - the editor shows Phone/Email toggles and a When select, disabled without a date
  - saving with a date stores `remindBy` and `remindBefore` (checked through `/api/state`)
  - the 🔔 menu item opens the notifications sheet, showing either "Add to Home Screen" guidance or Turn on
  - "Email not set up" shows when email isn't configured
- [ ] Step 2: Implement. Step 3: Rerun → PASS, plus the earlier regression checks (`check.mjs` and `focus.mjs`).
- [ ] Step 4: Commit `feat: reminder controls and notification settings in the app`.

### Task 6: Local end-to-end, docs, deploy
- [ ] Step 1: With `wrangler dev`, set a task due in 2 minutes with `remindBy:["phone","email"]` and `remindBefore:0`.
  Trigger the scheduled handler through the local explorer route. Check the logs show email skipped and phone with 0
  subscriptions, and that a second trigger doesn't log it again once recorded. With email unset, phone with zero
  subscriptions counts as not sent, so it just logs.
- [ ] Step 2: README section "Reminders" (owner setup: Resend secrets, iPhone home screen, 🔔).
- [ ] Step 3: After the final review:
  1. Apply migration 0003 remotely.
  2. Run `npm run vapid` and set the `VAPID_PRIVATE_KEY` secret (piped, never printed in chat).
  3. Put the public key in `wrangler.jsonc`.
  4. Deploy.
  5. Check that `/api/push/key` returns 401 without auth.
