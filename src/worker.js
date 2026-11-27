// Worker entry point: serves /api/state from D1 behind the password, and everything else from static assets.
import { isAuthorized } from "./auth.js";
import { validateState, loadState, saveState } from "./state.js";

const MAX_BODY_BYTES = 1024 * 1024;
const STATE_PATH = "/api/state";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (status, message) => json({ error: message }, status);

async function readJsonBody(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) return { status: 413 };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { status: 413 };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { status: 400 };
  }
}

async function putState(request, db) {
  const { body, status } = await readJsonBody(request);
  if (status === 413) return error(413, "Data is larger than 1 MB");
  if (status === 400) return error(400, "Body is not valid JSON");
  const result = validateState(body);
  if (!result.ok) return error(400, result.error);
  await saveState(db, result.state);
  return new Response(null, { status: 204 });
}

async function handleApi(request, env) {
  if (!(await isAuthorized(request, env.APP_PASSWORD))) return error(401, "Wrong or missing password");
  const { pathname } = new URL(request.url);
  if (pathname !== STATE_PATH) return error(404, "Not found");
  if (request.method === "GET") return json(await loadState(env.DB));
  if (request.method === "PUT") return putState(request, env.DB);
  return error(405, "Use GET or PUT");
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  },
};
