// Finds the session (signed-in device or AI-assistant token) behind a request's bearer token.
import { sha256Hex } from "./passwords.js";

const BEARER_PREFIX = "Bearer ";

export async function authenticate(request, store, now) {
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith(BEARER_PREFIX)) return null;
  const token = header.slice(BEARER_PREFIX.length).trim();
  if (!token) return null;
  const session = await store.findSession(await sha256Hex(token));
  if (!session) return null;
  return session.expires === null || session.expires > now ? session : null;
}
