// JSON responses and size-limited JSON request bodies, shared by the API routes.

const MAX_BODY_BYTES = 1024 * 1024;

export const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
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
