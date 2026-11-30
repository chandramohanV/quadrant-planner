// Web Push without libraries: RFC 8291 message encryption (aes128gcm) and RFC 8292 VAPID authorization, via WebCrypto.

const RECORD_SIZE = 4096;
const LAST_RECORD_DELIMITER = 0x02;
const VAPID_LIFETIME_SECONDS = 12 * 3600;
const PUSH_TTL_SECONDS = "86400";
const encoder = new TextEncoder();

export function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(text) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

async function hkdf(salt, inputKeyMaterial, info, lengthBytes) {
  const key = await crypto.subtle.importKey("raw", inputKeyMaterial, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, lengthBytes * 8));
}

async function newLocalKeyPair() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { privateKey: pair.privateKey, publicKeyRaw: new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)) };
}

// `salt` and `localKeyPair` are only passed by tests that check against the RFC example.
export async function encryptPayload(plaintext, { p256dh, auth }, { salt = crypto.getRandomValues(new Uint8Array(16)), localKeyPair } = {}) {
  const local = localKeyPair ?? await newLocalKeyPair();
  const receiverPublicRaw = base64UrlDecode(p256dh);
  const receiverKey = await crypto.subtle.importKey("raw", receiverPublicRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: receiverKey }, local.privateKey, 256));

  const keyInfo = concat(encoder.encode("WebPush: info\0"), receiverPublicRaw, local.publicKeyRaw);
  const inputKey = await hkdf(base64UrlDecode(auth), sharedSecret, keyInfo, 32);
  const contentKey = await hkdf(salt, inputKey, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, inputKey, encoder.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const padded = concat(plaintext, new Uint8Array([LAST_RECORD_DELIMITER]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded));

  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = local.publicKeyRaw.length;
  return concat(header, local.publicKeyRaw, ciphertext);
}

export async function vapidAuthorization(endpoint, { publicKey, privateJwk, subject }, nowSeconds) {
  const segment = value => base64UrlEncode(encoder.encode(JSON.stringify(value)));
  const unsigned = `${segment({ typ: "JWT", alg: "ES256" })}.${segment({
    aud: new URL(endpoint).origin, exp: nowSeconds + VAPID_LIFETIME_SECONDS, sub: subject,
  })}`;
  const key = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  // WebCrypto returns the raw r||s signature, which is exactly the JWS ES256 format.
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned)));
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${publicKey}`;
}

export async function sendPush(subscription, payload, vapid, fetchFn, nowSeconds = Math.floor(Date.now() / 1000)) {
  const body = await encryptPayload(encoder.encode(JSON.stringify(payload)), subscription.keys);
  const res = await fetchFn(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, vapid, nowSeconds),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: PUSH_TTL_SECONDS,
      Urgency: "high",
    },
    body,
  });
  // 404/410 mean the browser dropped this subscription for good.
  return { ok: res.ok, gone: res.status === 404 || res.status === 410, status: res.status };
}
