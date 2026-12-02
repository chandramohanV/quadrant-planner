// Password hashing (PBKDF2-SHA256), random tokens and constant-time secret comparison, via WebCrypto.
import { base64UrlEncode, base64UrlDecode } from "../shared/base64.js";

// Cloudflare Workers refuse PBKDF2 above 100 000 iterations.
const ITERATIONS = 100000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const TOKEN_BYTES = 32;
const encoder = new TextEncoder();

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, HASH_BITS));
}

// Hashing both sides first gives equal-length inputs, so the loop takes the same time whatever the guess.
function bytesEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const sha256 = async text => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

export async function sha256Hex(text) {
  return [...await sha256(text)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function secretsEqual(given, expected) {
  if (!given || !expected) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return bytesEqual(a, b);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return { hash: base64UrlEncode(await pbkdf2(password, salt, ITERATIONS)), salt: base64UrlEncode(salt), iterations: ITERATIONS };
}

export async function verifyPassword(password, { hash, salt, iterations }) {
  const candidate = await pbkdf2(password, base64UrlDecode(salt), iterations);
  return bytesEqual(candidate, base64UrlDecode(hash));
}

export const newToken = () => base64UrlEncode(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
