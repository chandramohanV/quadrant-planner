// Checks the shared-password bearer token on API requests.

const BEARER_PREFIX = "Bearer ";

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

// Hashing first gives equal-length inputs, so the loop below takes the same time whatever the guess.
function bytesEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function isAuthorized(request, secret) {
  if (!secret) return false;
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith(BEARER_PREFIX)) return false;
  const [given, expected] = await Promise.all([sha256(header.slice(BEARER_PREFIX.length)), sha256(secret)]);
  return bytesEqual(given, expected);
}
