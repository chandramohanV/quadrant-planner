// In-memory account store with the same interface as src/account/store.js, for route tests.
import { newToken, sha256Hex } from "../../src/account/passwords.js";

export function createMemoryAccountStore() {
  let account = null;
  const sessions = new Map();
  return {
    sessions,
    account: () => account,
    getAccount: async () => (account ? { ...account } : null),
    async createAccount(fields) {
      if (account) return false;
      account = { ...fields, failedLogins: 0, lockedUntil: 0 };
      return true;
    },
    async setLoginFailures(failedLogins, lockedUntil) { account = { ...account, failedLogins, lockedUntil }; },
    async setPassword(fields) { account = { ...account, ...fields }; },
    async createSession({ kind, label, expires }, created) {
      const token = newToken();
      const tokenHash = await sha256Hex(token);
      const id = tokenHash.slice(0, 12);
      sessions.set(tokenHash, { id, kind, label, created, expires, tokenHash });
      return { token, id, tokenHash };
    },
    findSession: async tokenHash => sessions.get(tokenHash) ?? null,
    async deleteSession(tokenHash) { sessions.delete(tokenHash); },
    listTokens: async () => [...sessions.values()].filter(s => s.kind === "token").map(({ id, label, created }) => ({ id, label, created })),
    async deleteToken(id) {
      const found = [...sessions.values()].find(s => s.kind === "token" && s.id === id);
      if (found) sessions.delete(found.tokenHash);
      return Boolean(found);
    },
    async deleteOtherAppSessions(keep) {
      for (const [hash, s] of sessions) if (s.kind === "app" && hash !== keep) sessions.delete(hash);
    },
  };
}
