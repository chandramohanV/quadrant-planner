# Cloudflare D1 storage — design

## Intent
Tasks and matrices should live permanently on Cloudflare, not in the browser. Each browser should not keep its own
separate copy of the data.

## Goals
- The server (Cloudflare D1) is the only permanent store for matrices and tasks.
- Every device that opens the app sees the same data.
- Only the owner can read or change the data.

## Non-goals
- Multiple user accounts. This is a single-owner app with one password. *(My assumption, since it wasn't stated.)*
- Editing offline. The app still opens offline from the cache, but changes need a connection to save.
- Live push between open devices. Another device sees changes when it reloads or regains focus.

## Approaches considered
- **A. D1 + Worker API + password — chosen.** A real database with point-in-time restore, simple auth, and it all
  deploys with Wrangler.
- B. KV, storing one JSON document. Less code, but no SQL, and with eventual consistency a slow write can overwrite a
  newer one.
- C. D1 + Cloudflare Access login. The strongest auth, but it needs manual Zero Trust setup and adds a login screen on
  every device.

## Design
**Worker** (`src/worker.js`). `wrangler.jsonc` gains `main`, a D1 binding `DB`, and `assets.run_worker_first:
["/api/*"]`. Static files are still served as assets.
- `GET /api/state` → `{ boards, tasks }`
- `PUT /api/state` with `{ boards, tasks }` → replaces all rows in one D1 batch (a transaction)
- Every `/api/*` request must send `Authorization: Bearer <password>`. The Worker compares it in constant time
  against the secret `APP_PASSWORD`. A wrong or missing password gets 401.
- It validates the payload's shape and rejects bodies that are too large.

**Schema** (`migrations/0001_init.sql`)
- `boards(id TEXT PK, name TEXT, position INTEGER)`
- `tasks(id TEXT PK, board_id TEXT, q INTEGER, title TEXT, notes TEXT, date TEXT, time TEXT, dur INTEGER,
  done INTEGER, created INTEGER, position INTEGER)`

**App** (`public/index.html`)
- On load, the app shows a password screen if this device has no saved password. Otherwise it fetches
  `/api/state`. The password is kept on the device so the owner logs in once per device.
- UI preferences (current view, active matrix, filters) stay in the browser. They are settings, not data.
- `save()` runs on every render. It pushes to the server only when boards or tasks actually changed (compared to the
  last synced snapshot), debounced by about 600 ms. A small status shows Saving… / Saved / Not saved, with retry.
- The app re-fetches when the tab regains focus, so other devices' changes show up.
- One-time migration: if the server is empty and the old localStorage blob has tasks, the app uploads them. After
  that the local task copy is deleted.
- JSON export and import keep working, going through the server.

**Service worker.** It never caches `/api/*` and bumps its cache version.

**Deploy.** `wrangler d1 create quadrant-planner` creates the database, `wrangler d1 migrations apply --remote` sets up
the tables, `wrangler secret put APP_PASSWORD` sets the password (the owner types it), and `wrangler deploy` publishes.
The GitHub workflow applies migrations before deploying. The README is updated.

## Left to the builder
Exact UI wording and styling of the password screen and save status. Error-message copy.
