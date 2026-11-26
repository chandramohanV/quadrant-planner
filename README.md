# Quadrant — Eisenhower Planner

A fast, installable Eisenhower-matrix planner that works on desktop and mobile. It has no build step and no dependencies. Inspired by eisenapp, dcyde and EisenhowerMatrixPlanner.

## Features
- **4-quadrant matrix**: Do first, Schedule, Delegate, Eliminate. Drag cards between quadrants on desktop, or long-press / ⋮ on mobile.
- **Multiple matrices** (Personal, Work, Side project…). You can create, rename, duplicate and delete them.
- **All tasks view**: every task in one list, grouped by quadrant or flat, with filters for matrix and status, search, and per-row quadrant switching.
- **Google Calendar**: one tap opens a prefilled Google Calendar event (timed, or all-day if no time is set). `.ics` export works with Apple Calendar and Outlook.
- Tap the active matrix chip (or right-click it) to rename, duplicate, clear completed tasks or delete it.
- Due dates, overdue highlighting, notes, undo delete, JSON backup/import.
- Installable PWA that works offline, with dark mode.

Data is stored in the browser's localStorage on each device.

## Run locally
```bash
npx serve public     # or: python3 -m http.server -d public
```

## Deploy to Cloudflare

### Option A: GitHub Actions (auto-deploy on every push)
1. Create an empty GitHub repo and push:
   ```bash
   git remote add origin https://github.com/<you>/quadrant-planner.git
   git push -u origin main
   ```
2. In Cloudflare, go to **My Profile → API Tokens → Create Token** and choose the **Edit Cloudflare Workers** template.
3. In GitHub, go to **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID` (shown on the Workers & Pages overview page)
4. Push to `main`. The workflow deploys to `https://quadrant-planner.<your-subdomain>.workers.dev`.

### Option B: One command from your machine
```bash
npx wrangler login
npx wrangler deploy
```

### Option C: Cloudflare dashboard
Go to **Workers & Pages → Create → Import a repository**, then pick the repo. Leave the build command empty and set the deploy command to `npx wrangler deploy`.
