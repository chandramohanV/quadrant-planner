# Quadrant — Eisenhower Planner

A fast, installable Eisenhower-matrix planner that works on desktop and mobile. It has no build step and no runtime dependencies. Inspired by eisenapp, dcyde and EisenhowerMatrixPlanner.

## Features
- **Today**, the page the app opens on (`/today`): Overdue, Today, In progress and Make time for, across Work and Personal (or filtered to one). The add box puts a task in Schedule for today. **Do today** moves an undated Schedule task to today. On wide windows the last used matrix sits beside the list as four tiles.
- **4-quadrant matrix**: Do first, Schedule, Delegate, Eliminate, all on one screen. On computers the quadrants fill the window and scroll inside; drag cards between them. On phones they are four tiles; tap one for its full list (`/work/q1` … `/work/q4`). Tasks in progress or blocked are summed up in one **In flight** line (for example *2 in progress · 1 blocked*) that opens into their chips. A card's menu (⋮, or long-press on mobile) moves it in one tap to another quadrant or to the top, up or down within its quadrant, and deletes it (with Undo).
- **Multiple matrices** (Personal, Work, Side project…). You can create, rename, duplicate and delete them.
- **Task form**: title, quadrant, date and time are on show; matrix, goal, stage, minutes, repeat, reminder, progress and notes are under **More options**, whose closed line says what is set. Save and Cancel stay in view.
- **Addresses**: `/today`, `/work` and `/personal` (the matrix), `/work/q1` … `/q4` (one quadrant on a phone), `/work/goals` and `/work/tasks`. Back and Forward work, and an unknown address opens Today.
- **Keyboard and touch**: every task title is a button, the focus returns to where you were after a dialog closes, and on touch screens the small controls have a 44 px tap area.
- **All tasks view**: every task in one list, grouped by quadrant or flat, with filters for matrix and status, search, and per-row quadrant switching.
- **Google Calendar**: one tap opens a prefilled Google Calendar event (timed, or all-day if no time is set). `.ics` export works with Apple Calendar and Outlook.
- **Voice typing**: a mic on the task and notes fields, and on the quick-add boxes (which add the task as soon as you stop speaking), turns speech into text (Chrome, Edge and Safari; hidden where the browser can't do it, and on phone-width screens, whose keyboards have their own mic).
- Tap the active matrix chip (or right-click it) to edit or delete it. **Edit matrix…** renames it, duplicates it, moves it
  to the other persona or clears its completed tasks (with Undo).
- **Goals** for things to learn or achieve: stages, tasks per stage, repeating practice with streaks (see [Goals](#goals)).
- **Reminders** by phone notification and/or email, before the deadline or at an exact time. Defaults follow the quadrant (see [Reminders](#reminders)).
- Due dates, overdue highlighting, notes, undo delete, JSON backup/import.
- Installable PWA with light and dark mode. It follows the device setting; the sun/moon button in the header switches this device, and **⋯ → Settings → Match device theme** goes back to automatic.

## Where your data lives
Matrices and tasks are stored in a **Cloudflare D1 database**, so every device sees the same list. You sign in
with your own email and password (see [Sign-in](#sign-in)); each device stays signed in for a year.
Changes save automatically about half a second after you make them, and the header shows *Saving…*, *Saved* or
*Not saved — retrying*. The app opens offline, but edits need a connection to save.

The first time you log in, any tasks left in that browser from the older local-only version are uploaded
automatically. To move tasks from a different web address (for example `localhost`), use **⋯ → Data & backups → Export backup** there
and **⋯ → Data & backups → Import backup** on the live site.

## Goals
The **Goals** tab plans bigger aims, like learning a language or running a 10K.
- **New goal**: a title, why it matters, a target date, optional stages (one per line), and a matrix: a new matrix for
  the goal, or one you already have. Goal tasks are ordinary tasks of that matrix, so they also show in the matrix
  (tagged with a target) and get reminders.
- **Open a goal** to see its progress (one-off tasks done), its **Practice**, and each stage with its tasks. Add a task
  straight into a stage (it starts in Schedule), add, rename, reorder or delete stages, and edit, finish or delete the
  goal. Deleting a goal keeps its tasks, without the goal.
- **Practice** repeats every day, every weekday or every week. Ticking it logs a session instead of finishing it: the
  session count goes up, the streak (shown with a flame) grows when it's done on or before its date (and restarts at 1 when late), and
  the task moves to its next date, so its reminder comes back too.
- In the task editor, **Goal**, **Stage** and **Repeat** link any task to a goal (it moves to the goal's matrix) or
  make it repeat.
- Through MCP: `list_goals`, `add_goal` (with `stages`, and `matrix` or `new_matrix`), `add_stage`, and `goal`,
  `stage` and `repeat` on `add_task` and `update_task`. Ask Claude for "a 6-week plan to learn SQL" and it can build
  the goal, stages, tasks and practice for you.

## Sign-in
Quadrant has one owner account. The first time, the app shows **Set up your sign-in**: enter the setup key (the
Worker secret `APP_PASSWORD`, the app's old shared password), your email and a password of at least 10 characters.
After that, sign-up is closed and the shared password no longer opens the app or the MCP server. Until you set up the
account, the shared password keeps working as before.

- **⋯ → Account**: change your password (other devices then sign in again), sign out, and create or revoke access
  tokens for AI assistants.
- Five wrong passwords in a row lock sign-in for 15 minutes.
- **Forgot your password?** Clear the account and set it up again with the setup key. Your tasks are not touched:
  ```bash
  npx wrangler d1 execute quadrant-planner --remote --command "DELETE FROM sessions; DELETE FROM account;"
  ```

## Recently deleted
Anything deleted (a task, a stage, a goal, or a whole matrix with its tasks and goals) is kept for 30 days, whichever
device or AI assistant deleted it. **⋯ → Data & backups → Recently deleted** lists it with **Restore**, which brings back just that
one item. A task or goal whose matrix is gone too goes into the first matrix; a restored goal re-links its tasks.

## Backups
Every night at 03:00 UTC the Worker saves all matrices and tasks to the R2 bucket `quadrant-planner-backups` as
`backups/YYYY-MM-DD.json`, and keeps the last 30 days. **⋯ → Data & backups → Backups** lists them with **Download** and
**Restore** (restore replaces everything on every device, after asking). The files have the same format as
**⋯ → Data & backups → Export backup**, so **⋯ → Data & backups → Import backup** reads them too. On top of that, Cloudflare D1 Time Travel can roll the
whole database back to any minute of the last 7 days (`npx wrangler d1 time-travel restore quadrant-planner --timestamp=...`).

Turn backups on once: enable R2 in the Cloudflare dashboard, then `npx wrangler r2 bucket create quadrant-planner-backups`.

## Reminders
Each task can remind you by **Phone** (a notification on every device where you turned them on) and/or **Email**.
In the task editor, under **Remind me**, pick the channels and when:
- **At the deadline**, **15 minutes**, **1 hour** or **1 day before**. These need a date; a date without a time counts as 09:00.
- **At a specific time…**: any date and time, even for a task without a deadline.

New tasks start with reminders based on their quadrant, and moving a task brings them along unless you changed them:

| Quadrant | Reminds by | When |
|---|---|---|
| Do first | phone and email | 1 hour before |
| Schedule | email | 1 day before |
| Delegate | email | at the deadline |
| Eliminate | none | |

The Worker checks every 5 minutes, so a reminder can arrive up to 5 minutes late. A reminder missed during an outage
is still sent up to 24 hours later. Changing the deadline or the reminder time sets it again; done tasks never remind.
Times use the `TIME_ZONE` variable. Reminder emails include an **Add to Google Calendar** link; Google then alerts you
with your calendar's default notification. Through MCP, `add_task` and `update_task` take `remind_by`,
`remind_before` and `remind_at`.

**Turn on phone notifications** on each device: **⋯ → Reminders → Turn on**, then **Send test**.
On iPhone (iOS 16.4 or later), first open the site in Safari, tap **Share → Add to Home Screen**, and open Quadrant
from the home screen; notifications only work there.

**Set up email** (once): create a free [Resend](https://resend.com) account, create an API key, then:
```bash
npx wrangler secret put RESEND_API_KEY      # paste the key
npx wrangler secret put REMINDER_EMAIL      # the email address of your Resend account
```
Without a domain of your own, Resend only delivers to its account's own address, which is fine for one owner. Until
both secrets are set, email reminders are skipped and the app shows *Email isn't set up*.

**Phone notification keys** (already done for this repo): `npm run vapid` prints a key pair. `VAPID_PUBLIC_KEY` goes in
`wrangler.jsonc` and the private key is the secret `VAPID_PRIVATE_KEY` (and a line in `.dev.vars` for local runs).
New keys make every device turn notifications on again.

## Security
- Sign-in: passwords are stored as salted PBKDF2-SHA256 hashes; sign-in and access tokens are stored only as SHA-256
  hashes. Five wrong passwords lock sign-in for 15 minutes; a wrong email takes as long to refuse as a wrong password.
- The app page is served with a strict Content-Security-Policy (scripts only from this site, no framing), plus
  `nosniff`, HSTS and `no-referrer` (`public/_headers`). API responses are never cached.
- Secrets live only in Cloudflare (`APP_PASSWORD`, `VAPID_PRIVATE_KEY`, `RESEND_API_KEY`, `REMINDER_EMAIL`) and in the
  git-ignored `.dev.vars` for local runs. Nothing secret is in this repository.
- Keep two-factor sign-in on for Cloudflare and GitHub: anyone in the Cloudflare account can read the database directly,
  and if the GitHub Actions deploy token is ever added, anyone who can push to `main` can deploy code.

## Use it from Claude Code or Gemini CLI (MCP)
The Worker also serves an MCP server at `/mcp`, opened with an access token from **⋯ → Account** (until you set up
your account, the shared password works too). It gives an AI assistant these tools:
`list_matrices`, `list_tasks` (filter by matrix, persona, quadrant, open or done, progress, overdue/today/week, text), `add_task` (with an
optional deadline `due_date` + `due_time`), `update_task` (both take `progress`: not_tracked, todo, in_progress, blocked or done, plus a `blocked_reason`), `complete_task`, `delete_task`, `add_matrix` (with a `persona`),
`rename_matrix` (also moves a matrix to another persona), `list_goals` filters by persona too, and `list_deleted` and `restore_deleted` for Recently deleted. Changes show up in an open app when you switch back to it, or within 30 seconds. If you edit the
app in the same moment, your app edit is refused and the app asks you to redo it. Nothing is silently overwritten.
"Today" uses the `TIME_ZONE` variable in `wrangler.jsonc`.

**Claude Code** (available in every project):
```bash
claude mcp add --scope user --transport http quadrant https://quadrant-planner.cm-v.workers.dev/mcp --header "Authorization: Bearer YOUR_ACCESS_TOKEN"
claude mcp list        # quadrant: … ✓ Connected
```

**Gemini CLI**: add this to `~/.gemini/settings.json` (on Windows `%USERPROFILE%\.gemini\settings.json`), then run
`/mcp` in Gemini to check it:
```json
{
  "mcpServers": {
    "quadrant": {
      "httpUrl": "https://quadrant-planner.cm-v.workers.dev/mcp",
      "headers": { "Authorization": "Bearer YOUR_ACCESS_TOKEN" }
    }
  }
}
```
Both tools store the token as plain text in their config file (`~/.claude.json` or `settings.json`), so keep those
files private. Create one token per tool, so you can revoke one without the other.

## Project layout
- `public/`: the app (static files). `app.js` is the app, `goals.js` the Goals view, `today.js` the Today page and its grouping rules, `routes.js` the addresses, `icons.js` the line icons, `task-form.js` the task form's rules, `sync.js` talks to the API, `theme.js` applies the saved light or dark mode before the page draws, and `_headers` sets the security headers. `fonts/` holds Atkinson Hyperlegible Next and, for headings, Familjen Grotesk (SIL Open Font License, see `fonts/OFL.txt`), served with the app so it works offline.
- `src/`: the Worker, one folder per feature. `worker.js` is the entry point: routing, sign-in checks and the cron.
  - `shared/`: `http.js` (JSON responses and request bodies), `dates.js` (date arithmetic), `validate.js` (field checks), `columns.js` (field-to-column mapping for D1), `base64.js`.
  - `matrix/`: matrices and their tasks. `quadrants.js` holds the quadrant names and the reminder defaults each quadrant gives, `validate.js` what a valid matrix and task look like, `rows.js` their D1 columns, and `calendar.js` builds Google Calendar links.
  - `goals/`: goals, stages and repeating practice. `validate.js` what a valid goal looks like and how tasks link to it, `rows.js` their D1 columns, and `repeat.js` decides when practice is next due.
  - `state/`: the whole saved state, matrices and goals together as one revision. `validate.js` checks a save with the matrix and goal rules, and `store.js` loads and saves it in D1.
  - `account/`: sign-in. `auth.js` finds the session behind a request, `api.js` holds the account routes, `store.js` keeps the account and sessions in D1, and `passwords.js` hashes passwords and tokens.
  - `reminders/`: `due.js` decides what is due, `scheduler.js` runs it every 5 minutes, `notify.js` sends through `webpush.js` and `email.js`, `push-api.js` handles device subscriptions, and `store.js` keeps their D1 tables.
  - `deleted/`: Recently deleted. `detect.js` finds what a save removed, `restore.js` puts one item back, `store.js` keeps the D1 table, and `api.js` lists and restores over HTTP.
  - `backups/`: `backup.js` writes and reads the nightly R2 backups, and `api.js` lists and downloads them.
  - `mcp/`: `server.js` speaks the MCP protocol, `tools.js` runs a tool by name, `matrix-tools.js`, `goal-tools.js` and `deleted-tools.js` hold the tools, `arguments.js` the shared argument checks, and `views.js` how tasks and goals are shown to the AI.
- `migrations/`: the D1 schema.
- `test/`: mirrors the `src/` folders, with shared fakes in `test/helpers/`. Run with `npm test` (Node's built-in test runner, no install needed).

## Run locally
```bash
echo APP_PASSWORD=dev > .dev.vars
npx wrangler d1 migrations apply quadrant-planner --local
npx wrangler dev --test-scheduled   # http://localhost:8787, setup key "dev"
```
For phone notifications locally, add `VAPID_PRIVATE_KEY=...` (the private key matching `wrangler.jsonc`) to `.dev.vars`.
To run the reminder check once without waiting for the cron:
```bash
curl -X POST -H "Content-Type: application/json" -d '{"cron":"*/5 * * * *"}' "http://127.0.0.1:8787/cdn-cgi/local/explorer/api/local/scheduled?worker=quadrant-planner"
```
Use `"0 3 * * *"` as the cron to run the nightly backup instead (the local R2 bucket is simulated).

## Deploy to Cloudflare
One-time setup (already done for this repo's `wrangler.jsonc`):
```bash
npx wrangler login
npx wrangler d1 create quadrant-planner        # put the printed database_id in wrangler.jsonc
npx wrangler d1 migrations apply quadrant-planner --remote
npx wrangler deploy
npx wrangler r2 bucket create quadrant-planner-backups
npx wrangler secret put APP_PASSWORD           # the setup key for the first sign-in
npx wrangler secret put VAPID_PRIVATE_KEY      # the private key from npm run vapid
```

### Auto-deploy with GitHub Actions
Every push to `main` applies new migrations and then deploys. In GitHub, go to **Settings → Secrets and variables → Actions** and add:
- `CLOUDFLARE_API_TOKEN`: create it in Cloudflare under **My Profile → API Tokens** from the **Edit Cloudflare Workers** template, and add the **D1 · Edit** permission.
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page.
