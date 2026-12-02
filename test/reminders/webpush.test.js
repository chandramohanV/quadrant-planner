import { test } from "node:test";
import assert from "node:assert/strict";
import { encryptPayload, vapidAuthorization, sendPush, base64UrlDecode, base64UrlEncode } from "../../src/reminders/webpush.js";

// Example from RFC 8291 section 5 (and appendix A).
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

// An uncompressed P-256 point is 0x04 || x || y.
function jwkFromRaw(publicRaw, privateD, use) {
  const point = base64UrlDecode(publicRaw);
  return { kty: "EC", crv: "P-256", x: base64UrlEncode(point.slice(1, 33)), y: base64UrlEncode(point.slice(33, 65)),
    ...(privateD ? { d: privateD } : {}), ...(use ? { key_ops: use } : {}), ext: true };
}

async function rfcLocalKeyPair() {
  const privateKey = await crypto.subtle.importKey("jwk", jwkFromRaw(RFC.asPublic, RFC.asPrivate), { name: "ECDH", namedCurve: "P-256" },
    false, ["deriveBits"]);
  return { privateKey, publicKeyRaw: base64UrlDecode(RFC.asPublic) };
}

async function newVapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return {
    publicKey: base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey),
    verifyKey: pair.publicKey,
  };
}

const decodeJson = part => JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));

test("encryptPayload matches the RFC 8291 example", async () => {
  const body = await encryptPayload(new TextEncoder().encode(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.authSecret },
    { salt: base64UrlDecode(RFC.salt), localKeyPair: await rfcLocalKeyPair() });
  assert.equal(base64UrlEncode(body), RFC.body);
});

test("encryptPayload uses a fresh salt and key each time", async () => {
  const keys = { p256dh: RFC.uaPublic, auth: RFC.authSecret };
  const a = await encryptPayload(new TextEncoder().encode("hi"), keys);
  const b = await encryptPayload(new TextEncoder().encode("hi"), keys);
  assert.notEqual(base64UrlEncode(a), base64UrlEncode(b));
  assert.equal(a.length, 16 + 4 + 1 + 65 + 2 + 1 + 16);
});

test("vapid JWT verifies with the public key and has aud, exp and sub", async () => {
  const keys = await newVapidKeys();
  const header = await vapidAuthorization("https://web.push.apple.com/QGuQyavXutnMH...", {
    publicKey: keys.publicKey, privateJwk: keys.privateJwk, subject: "https://example.workers.dev",
  }, 1_800_000_000);
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.ok(match, header);
  assert.equal(match[2], keys.publicKey);
  const [h, p, s] = match[1].split(".");
  assert.deepEqual(decodeJson(h), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(decodeJson(p), { aud: "https://web.push.apple.com", exp: 1_800_000_000 + 12 * 3600, sub: "https://example.workers.dev" });
  const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, keys.verifyKey, base64UrlDecode(s),
    new TextEncoder().encode(`${h}.${p}`));
  assert.equal(valid, true);
});

test("sendPush posts an encrypted body with the required headers", async () => {
  const keys = await newVapidKeys();
  const calls = [];
  const result = await sendPush({ endpoint: "https://push.example/abc", keys: { p256dh: RFC.uaPublic, auth: RFC.authSecret } },
    { title: "⏰ Test", body: "Due at 17:00", url: "/" },
    { publicKey: keys.publicKey, privateJwk: keys.privateJwk, subject: "https://example.workers.dev" },
    async (url, init) => { calls.push({ url, init }); return { status: 201, ok: true }; });
  assert.deepEqual(result, { ok: true, gone: false, status: 201 });
  const { url, init } = calls[0];
  assert.equal(url, "https://push.example/abc");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["Content-Encoding"], "aes128gcm");
  assert.equal(init.headers.TTL, "86400");
  assert.equal(init.headers.Urgency, "high");
  assert.match(init.headers.Authorization, /^vapid t=.+, k=.+$/);
  assert.ok(init.body instanceof Uint8Array && init.body.length > 86);
});

test("sendPush reports gone on 404 and 410", async () => {
  const keys = await newVapidKeys();
  const vapid = { publicKey: keys.publicKey, privateJwk: keys.privateJwk, subject: "https://example.workers.dev" };
  const sub = { endpoint: "https://push.example/abc", keys: { p256dh: RFC.uaPublic, auth: RFC.authSecret } };
  for (const status of [404, 410]) {
    assert.deepEqual(await sendPush(sub, { title: "x" }, vapid, async () => ({ status, ok: false })), { ok: false, gone: true, status });
  }
  assert.deepEqual(await sendPush(sub, { title: "x" }, vapid, async () => ({ status: 500, ok: false })), { ok: false, gone: false, status: 500 });
});
