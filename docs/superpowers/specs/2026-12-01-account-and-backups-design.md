# Owner account and daily backups: design

## Intent
Replace the shared password with the owner's own sign-in (email and password), and keep a daily copy of all matrices
and tasks outside the live database. Quadrant stays a single-owner app: there is no open sign-up.

## Owner account
- **First-run setup.** While no account exists, the app shows a setup form: setup key, email, password (twice). The
  setup key is the existing `APP_PASSWORD` secret, so only the owner can claim the account on the public site. After
  setup, sign-up is closed.
- **Recovery.** Forgotten password: delete the account row with `wrangler d1 execute` and run setup again with the
  setup key. Sessions and tokens are deleted with it.
- **Passwords.** PBKDF2-SHA256 with a random 16-byte salt and 100 000 iterations (the Workers limit), stored with
  salt and iteration count. At least 10 characters. Five failed sign-ins in a row lock sign-in for 15 minutes.
- **Sessions.** Signing in returns a random 32-byte token; only its SHA-256 hash is stored. App sessions expire after
  365 days. The client keeps the token in `localStorage` instead of the password.
- **Access tokens for AI assistants (MCP).** Created in ⋯ → Account with a label, shown once, revocable, no expiry.
  They authorize `/mcp` and the API like a session. `APP_PASSWORD` no longer authorizes anything once an account
  exists.
- **Change password** revokes every other app session, keeps the current one and keeps access tokens.

Routes: `GET /api/account/status` (public), `POST /api/account/setup` (public), `POST /api/account/login` (public),
`POST /api/account/logout`, `GET /api/account`, `POST /api/account/password`, `POST /api/account/tokens`,
`DELETE /api/account/tokens/<id>`.

Tables (migration `0005`): `account` (single row) and `sessions` (`token_hash`, `id`, `kind` app or token, `label`,
`created`, `expires`).

## Daily backups
- An R2 bucket bound as `BACKUPS`. A second cron `0 3 * * *` (UTC) writes `backups/YYYY-MM-DD.json` in the
  `TIME_ZONE` date, the same `{boards, tasks}` shape as ⋯ → Export backup plus `exportedAt`, then deletes backups
  older than 30 days.
- ⋯ → Backups lists them (newest first) with Download and Restore. Restore replaces the matrices and tasks after a
  confirmation, through the normal save path.
- Routes: `GET /api/backups`, `GET /api/backups/<date>`.
- If the bucket isn't bound, the backup run logs that and does nothing; the sheet says backups aren't set up.

## Files
`src/passwords.js` (hashing and tokens), `src/account-store.js` (D1), `src/account-api.js` (routes), `src/auth.js`
(session lookup), `src/backup.js` (create, prune, list, read) and `src/backup-api.js` (routes); `src/worker.js` wires
them and dispatches the two crons. Client: sign-in and setup forms, Account and Backups sheets, token storage in
`public/sync.js`.
