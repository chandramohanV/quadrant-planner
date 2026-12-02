// D1 storage for the owner account and its sessions (app sign-ins and AI-assistant access tokens).
// Only SHA-256 hashes of tokens are stored, so a database copy can't be used to sign in.
import { newToken, sha256Hex } from "./passwords.js";

const ACCOUNT_ID = 1;
const SESSION_ID_LENGTH = 12;

const accountFromRow = row => ({
  email: row.email, hash: row.password_hash, salt: row.password_salt, iterations: row.password_iterations,
  failedLogins: row.failed_logins, lockedUntil: row.locked_until,
});

export function createAccountStore(db) {
  return {
    async getAccount() {
      const { results } = await db.prepare("SELECT * FROM account WHERE id = ?").bind(ACCOUNT_ID).all();
      return results.length ? accountFromRow(results[0]) : null;
    },

    // Returns false when an account already exists: there is only ever one owner.
    async createAccount({ email, hash, salt, iterations }, created) {
      const result = await db.prepare("INSERT OR IGNORE INTO account (id, email, password_hash, password_salt, password_iterations, created) "
        + "VALUES (?, ?, ?, ?, ?, ?)").bind(ACCOUNT_ID, email, hash, salt, iterations, created).run();
      return result.meta.changes === 1;
    },

    setLoginFailures: (failedLogins, lockedUntil) => db
      .prepare("UPDATE account SET failed_logins = ?, locked_until = ? WHERE id = ?").bind(failedLogins, lockedUntil, ACCOUNT_ID).run(),

    setPassword: ({ hash, salt, iterations }) => db
      .prepare("UPDATE account SET password_hash = ?, password_salt = ?, password_iterations = ? WHERE id = ?")
      .bind(hash, salt, iterations, ACCOUNT_ID).run(),

    // kind is "app" (a signed-in device) or "token" (an AI assistant); expires is epoch ms or null for never.
    async createSession({ kind, label, expires }, created) {
      const token = newToken();
      const tokenHash = await sha256Hex(token);
      const id = tokenHash.slice(0, SESSION_ID_LENGTH);
      await db.prepare("INSERT INTO sessions (token_hash, id, kind, label, created, expires) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(tokenHash, id, kind, label, created, expires).run();
      return { token, id, tokenHash };
    },

    async findSession(tokenHash) {
      const { results } = await db.prepare("SELECT * FROM sessions WHERE token_hash = ?").bind(tokenHash).all();
      if (!results.length) return null;
      const { id, kind, label, created, expires } = results[0];
      return { id, kind, label, created, expires, tokenHash };
    },

    deleteSession: tokenHash => db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run(),

    async listTokens() {
      const { results } = await db.prepare("SELECT id, label, created FROM sessions WHERE kind = ?").bind("token").all();
      return results.map(({ id, label, created }) => ({ id, label, created }));
    },

    async deleteToken(id) {
      const result = await db.prepare("DELETE FROM sessions WHERE kind = 'token' AND id = ?").bind(id).run();
      return result.meta.changes > 0;
    },

    deleteOtherAppSessions: keepTokenHash => db
      .prepare("DELETE FROM sessions WHERE kind = 'app' AND token_hash != ?").bind(keepTokenHash).run(),
  };
}
