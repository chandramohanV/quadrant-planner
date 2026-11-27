# Quadrant — Eisenhower Planner

A fast, installable Eisenhower-matrix planner that works on desktop and mobile. It has no build step and no runtime dependencies. Inspired by eisenapp, dcyde and EisenhowerMatrixPlanner.

## Features
- **4-quadrant matrix**: Do first, Schedule, Delegate, Eliminate. Drag cards between quadrants on desktop, or long-press / ⋮ on mobile.
- **Multiple matrices** (Personal, Work, Side project…). You can create, rename, duplicate and delete them.
- **All tasks view**: every task in one list, grouped by quadrant or flat, with filters for matrix and status, search, and per-row quadrant switching.
- **Google Calendar**: one tap opens a prefilled Google Calendar event (timed, or all-day if no time is set). `.ics` export works with Apple Calendar and Outlook.
- Tap the active matrix chip (or right-click it) to rename, duplicate, clear completed tasks or delete it.
- Due dates, overdue highlighting, notes, undo delete, JSON backup/import.
- Installable PWA with dark mode.

## Where your data lives
Matrices and tasks are stored in a **Cloudflare D1 database**, so every device sees the same list. The API asks for one
password, which you set as the Worker secret `APP_PASSWORD`. Each device asks for it once and remembers it.
Changes save automatically about half a second after you make them, and the header shows *Saving…*, *Saved* or
*Not saved — retrying*. The app opens offline, but edits need a connection to save.

The first time you log in, any tasks left in that browser from the older local-only version are uploaded
automatically. To move tasks from a different web address (for example `localhost`), use **⋯ → Export backup** there
and **⋯ → Import backup** on the live site.

## Project layout
- `public/`: the app (static files). `sync.js` talks to the API.
- `src/`: the Worker. `worker.js` handles routing, `auth.js` checks the password, `state.js` handles validation and D1.
- `migrations/`: the D1 schema.
- `test/`: run with `npm test` (Node's built-in test runner, no install needed).

## Run locally
```bash
echo APP_PASSWORD=dev > .dev.vars
npx wrangler d1 migrations apply quadrant-planner --local
npx wrangler dev          # http://localhost:8787, password "dev"
```

## Deploy to Cloudflare
One-time setup (already done for this repo's `wrangler.jsonc`):
```bash
npx wrangler login
npx wrangler d1 create quadrant-planner        # put the printed database_id in wrangler.jsonc
npx wrangler d1 migrations apply quadrant-planner --remote
npx wrangler deploy
npx wrangler secret put APP_PASSWORD           # type your password when asked
```
To change the password later, run `npx wrangler secret put APP_PASSWORD` again. Each device then asks for the new one.

### Auto-deploy with GitHub Actions
Every push to `main` applies new migrations and then deploys. In GitHub, go to **Settings → Secrets and variables → Actions** and add:
- `CLOUDFLARE_API_TOKEN`: create it in Cloudflare under **My Profile → API Tokens** from the **Edit Cloudflare Workers** template, and add the **D1 · Edit** permission.
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page.
