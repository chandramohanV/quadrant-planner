// JSON responses and size-limited JSON request bodies, shared by the API routes.

const MAX_BODY_BYTES = 1024 * 1024;

// API responses are private data: never cached, never sniffed as another type, never framed.
export const API_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY" };
export const json = (data, status = 200) => Response.json(data, { status, headers: API_HEADERS });
export const error = (status, message) => json({ error: message }, status);

// Returns {body} or {status: 413 | 400}.
export async function readJsonBody(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) return { status: 413 };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { status: 413 };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { status: 400 };
  }
}

// Reads a JSON body for a route: {body}, or {response} with the error to send back.
export async function readJsonRequest(request) {
  const { body, status } = await readJsonBody(request);
  if (status === 413) return { response: error(413, "Body is larger than 1 MB") };
  if (status === 400) return { response: error(400, "Body is not valid JSON") };
  return { body };
}
